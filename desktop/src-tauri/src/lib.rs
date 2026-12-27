use std::{
    env,
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    net::{SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering::SeqCst},
        Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, State, WindowEvent,
};
use tauri_plugin_updater::{Updater, UpdaterExt};
use url::Url;

struct BackendGuard {
    child: Mutex<Option<Child>>,
    data_dir: PathBuf,
    log_file: PathBuf,
}

#[derive(Default)]
struct AppFlags {
    muted: AtomicBool,
    quitting: AtomicBool,
}

#[cfg(any(target_os = "macos", test))]
fn fallback_dir(home: &Path) -> PathBuf {
    home.join("Library/Application Support/com.dongchen.advisor")
}

fn current_platform_name() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

fn updater_target_key() -> String {
    let arch = match env::consts::ARCH {
        "aarch64" => "aarch64",
        "x86_64" => "x86_64",
        other => other,
    };
    let os = if cfg!(target_os = "macos") {
        "darwin"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    };
    format!("{os}-{arch}")
}

#[cfg(any(target_os = "windows", test))]
fn fallback_dir_for_windows(appdata: &Path) -> PathBuf {
    appdata.join("com.dongchen.advisor")
}

fn resolve_data_dir(app: &AppHandle) -> PathBuf {
    let dir = app.path().app_data_dir().unwrap_or_else(|_| {
        #[cfg(target_os = "windows")]
        {
            let appdata = env::var_os("APPDATA")
                .filter(|value| !value.is_empty())
                .or_else(|| env::var_os("LOCALAPPDATA").filter(|value| !value.is_empty()))
                .or_else(|| {
                    env::var_os("USERPROFILE")
                        .filter(|value| !value.is_empty())
                        .map(|profile| {
                            PathBuf::from(profile)
                                .join("AppData")
                                .join("Roaming")
                                .into_os_string()
                        })
                })
                .map(PathBuf::from)
                .unwrap_or_else(|| env::temp_dir().join("Dongchen Advisor"));
            fallback_dir_for_windows(&appdata)
        }
        #[cfg(not(target_os = "windows"))]
        {
            match env::var_os("HOME")
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
            {
                Some(home) => {
                    #[cfg(target_os = "macos")]
                    {
                        fallback_dir(&home)
                    }
                    #[cfg(all(unix, not(target_os = "macos")))]
                    {
                        home.join(".local")
                            .join("share")
                            .join("com.dongchen.advisor")
                    }
                }
                None => env::temp_dir().join("com.dongchen.advisor"),
            }
        }
    });
    fs::create_dir_all(dir.join("logs")).expect("cannot create application logs directory");
    dir
}

fn connect(addr: SocketAddr) -> io::Result<TcpStream> {
    let timeout = Duration::from_millis(400);
    let stream = TcpStream::connect_timeout(&addr, timeout)?;
    stream.set_read_timeout(Some(timeout))?;
    stream.set_write_timeout(Some(timeout))?;
    Ok(stream)
}

fn probe(connection: io::Result<impl Read + Write>) -> io::Result<bool> {
    let mut stream = connection?;
    stream.write_all(
        b"GET /api/system/health HTTP/1.1\r\nHost: 127.0.0.1:18765\r\nConnection: close\r\n\r\n",
    )?;
    let mut status = [0; 12];
    stream.read_exact(&mut status)?;
    Ok(&status == b"HTTP/1.1 200" || &status == b"HTTP/1.0 200")
}

const BACKEND: SocketAddr =
    SocketAddr::new(std::net::IpAddr::V4(std::net::Ipv4Addr::LOCALHOST), 18765);
#[tauri::command]
fn is_backend_ready() -> bool {
    probe(connect(BACKEND)).unwrap_or(false)
}

fn post_backend_mute(muted: bool) {
    thread::spawn(move || -> io::Result<()> {
        let mut stream = connect(BACKEND)?;
        let body = serde_json::json!({"muted": muted}).to_string();
        write!(stream, "POST /api/voice/mute HTTP/1.1\r\nHost: 127.0.0.1:18765\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body)?;
        io::copy(&mut stream, &mut io::sink())?;
        Ok(())
    });
}

fn spawn_backend(data_dir: &Path, log_file: &Path) -> Option<Child> {
    if is_backend_ready() {
        return None;
    }
    let exe = env::current_exe().ok()?;
    let bin = exe.parent()?;
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(2)?;
    let mut log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(log_file)
        .ok()?;
    #[cfg(target_os = "windows")]
    let mut commands = {
        use std::os::windows::process::CommandExt;
        let mut python = Command::new(repo.join(".venv").join("Scripts").join("python.exe"));
        python.current_dir(repo).args(["-m", "core.backend_entry"]);
        let mut commands = vec![
            Command::new(bin.join("dongchen-backend.exe")),
            Command::new(bin.join(format!(
                "dongchen-backend-{}-pc-windows-msvc.exe",
                env::consts::ARCH
            ))),
            python,
        ];
        for cmd in &mut commands {
            cmd.creation_flags(0x0800_0000 | 0x0000_0200);
        }
        commands
    };
    #[cfg(unix)]
    let commands = {
        let mut python = Command::new(repo.join(".venv").join("bin").join("python"));
        python.current_dir(repo).args(["-m", "core.backend_entry"]);
        vec![
            Command::new(bin.join("dongchen-backend")),
            Command::new(bin.join(format!(
                "dongchen-backend-{}-{}",
                env::consts::ARCH,
                if cfg!(target_os = "macos") {
                    "apple-darwin"
                } else {
                    "unknown-linux-gnu"
                }
            ))),
            python,
        ]
    };
    for mut cmd in commands {
        if !Path::new(cmd.get_program()).is_file() {
            continue;
        }
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000 | 0x0000_0200);
        }
        match cmd
            .env("DONGCHEN_DATA_DIR", data_dir)
            .env("DONGCHEN_HOST", "127.0.0.1")
            .env("DONGCHEN_PORT", "18765")
            .env("DONGCHEN_APP_EXEC", &exe)
            .env("DONGCHEN_APP_VERSION", env!("CARGO_PKG_VERSION"))
            .env("PYTHONUTF8", "1")
            .env("PYTHONIOENCODING", "utf-8")
            .stdout(log.try_clone().ok()?)
            .stderr(log.try_clone().ok()?)
            .spawn()
        {
            Ok(child) => return Some(child),
            Err(err) => {
                let _ = writeln!(log, "Failed to start {:?}: {err}", cmd.get_program());
            }
        }
    }
    let _ = writeln!(log, "No backend executable could be started");
    None
}

fn read_env_value(data_dir: &Path, key: &str) -> Option<String> {
    let contents = fs::read_to_string(data_dir.join(".env")).ok()?;
    for line in contents.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((name, raw_value)) = line.split_once('=') else {
            continue;
        };
        if name.trim() != key {
            continue;
        }

        let raw_value = raw_value.trim();
        let value = if raw_value.len() >= 2
            && ((raw_value.starts_with('"') && raw_value.ends_with('"'))
                || (raw_value.starts_with('\'') && raw_value.ends_with('\'')))
        {
            &raw_value[1..raw_value.len() - 1]
        } else {
            raw_value
        }
        .trim();
        return (!value.is_empty()).then(|| value.to_owned());
    }
    None
}

fn build_updater(
    app: &AppHandle,
    guard: &BackendGuard,
    manifest_url: &str,
    token: Option<&str>,
) -> Result<Updater, String> {
    let manifest_url = if manifest_url.trim().is_empty() {
        if let Some(url) = read_env_value(&guard.data_dir, "UPDATE_MANIFEST_URL") {
            url
        } else if let Some(url) = read_env_value(&guard.data_dir, "CLOUD_PUSH_URL") {
            format!("{}/updates/latest.json", url.trim_end_matches('/'))
        } else {
            return Err(
                "未配置更新清单地址，请在 .env 中设置 UPDATE_MANIFEST_URL 或 CLOUD_PUSH_URL"
                    .to_owned(),
            );
        }
    } else {
        manifest_url.trim().to_owned()
    };

    let parsed_url = Url::parse(&manifest_url).map_err(|err| format!("更新清单地址无效：{err}"))?;
    if !matches!(parsed_url.scheme(), "http" | "https") {
        return Err("更新清单地址仅支持 HTTP 或 HTTPS".to_owned());
    }

    let cloud_push_url = read_env_value(&guard.data_dir, "CLOUD_PUSH_URL");
    let auth_token = token
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
        .or_else(|| {
            let env_token = read_env_value(&guard.data_dir, "CLOUD_PUSH_TOKEN")?;
            let shares_host = match cloud_push_url.as_deref() {
                Some(value) => Url::parse(value)
                    .ok()
                    .and_then(|cloud_url| Some(cloud_url.host_str()? == parsed_url.host_str()?))
                    .unwrap_or(false),
                None => true,
            };
            shares_host.then_some(env_token)
        });

    let builder = app
        .updater_builder()
        .endpoints(vec![parsed_url])
        .map_err(|err| format!("无法配置更新清单：{err}"))?;
    let builder = if let Some(token) = auth_token {
        builder
            .header("Authorization", format!("Bearer {token}"))
            .map_err(|err| format!("无法配置更新授权：{err}"))?
    } else {
        builder
    };
    builder
        .build()
        .map_err(|err| format!("无法初始化更新服务：{err}"))
}

#[tauri::command]
async fn check_app_update(
    app: AppHandle,
    guard: State<'_, BackendGuard>,
    manifest_url: Option<String>,
    token: Option<String>,
) -> Result<serde_json::Value, String> {
    let updater = build_updater(
        &app,
        &guard,
        manifest_url.as_deref().unwrap_or(""),
        token.as_deref(),
    )?;
    let update = updater
        .check()
        .await
        .map_err(|err| format!("检查更新失败：{err}"))?;
    Ok(match update {
        Some(update) => serde_json::json!({
            "available": true,
            "current_version": env!("CARGO_PKG_VERSION"),
            "version": update.version,
            "notes": update.body.unwrap_or_default(),
            "date": update.date.map(|date| date.to_string())
        }),
        None => serde_json::json!({
            "available": false,
            "current_version": env!("CARGO_PKG_VERSION"),
            "version": null,
            "notes": "",
            "date": null
        }),
    })
}

#[tauri::command]
async fn install_app_update(
    app: AppHandle,
    guard: State<'_, BackendGuard>,
    manifest_url: Option<String>,
    token: Option<String>,
) -> Result<serde_json::Value, String> {
    let updater = build_updater(
        &app,
        &guard,
        manifest_url.as_deref().unwrap_or(""),
        token.as_deref(),
    )?;
    let Some(update) = updater
        .check()
        .await
        .map_err(|err| format!("检查更新失败：{err}"))?
    else {
        return Ok(serde_json::json!({
            "installed": false,
            "reason": "当前已是最新版本"
        }));
    };

    let version = update.version.clone();
    let downloaded = Arc::new(AtomicU64::new(0));
    let total = Arc::new(AtomicU64::new(u64::MAX));
    let chunk_downloaded = Arc::clone(&downloaded);
    let chunk_total = Arc::clone(&total);
    let progress_app = app.clone();
    let finish_downloaded = Arc::clone(&downloaded);
    let finish_total = Arc::clone(&total);
    let finish_app = app.clone();
    update
        .download_and_install(
            move |chunk_length, content_length| {
                let downloaded =
                    chunk_downloaded.fetch_add(chunk_length as u64, SeqCst) + chunk_length as u64;
                let total = content_length.unwrap_or(u64::MAX);
                chunk_total.store(total, SeqCst);
                let percent = if total == 0 || total == u64::MAX {
                    0.0
                } else {
                    (downloaded as f64 / total as f64 * 100.0).min(100.0)
                };
                let _ = progress_app.emit(
                    "desktop://update-progress",
                    serde_json::json!({
                        "stage": "downloading",
                        "downloaded": downloaded,
                        "total": (total != u64::MAX).then_some(total),
                        "percent": percent
                    }),
                );
            },
            move || {
                let downloaded = finish_downloaded.load(SeqCst);
                let total = finish_total.load(SeqCst);
                let _ = finish_app.emit(
                    "desktop://update-progress",
                    serde_json::json!({
                        "stage": "installing",
                        "downloaded": downloaded,
                        "total": (total != u64::MAX).then_some(total),
                        "percent": 100
                    }),
                );
            },
        )
        .await
        .map_err(|err| format!("安装更新失败：{err}"))?;

    let _ = app.emit(
        "desktop://update-progress",
        serde_json::json!({"stage": "restarting", "percent": 100}),
    );
    quit(&app);
    let restart_app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(300));
        restart_app.restart();
    });
    Ok(serde_json::json!({"installed": true, "version": version}))
}

fn shutdown_backend(guard: &BackendGuard) {
    let Some(mut child) = guard.child.lock().unwrap().take() else {
        return;
    };
    #[cfg(unix)]
    {
        let group = format!("-{}", child.id());
        let signal = |sig: &str| {
            Command::new("/bin/kill")
                .args([sig, "--", &group])
                .stderr(std::process::Stdio::null())
                .status()
                .is_ok_and(|status| status.success())
        };
        signal("-TERM");
        // The bootloader can exit while its Python child is still running.
        for _ in 0..40 {
            if matches!(child.try_wait(), Ok(Some(_))) && !signal("-0") {
                return;
            }
            thread::sleep(Duration::from_millis(50));
        }
        signal("-KILL");
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(0x0800_0000)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn quit(app: &AppHandle) {
    app.state::<AppFlags>().quitting.store(true, SeqCst);
    shutdown_backend(&app.state::<BackendGuard>());
}

#[tauri::command]
fn get_desktop_info(guard: State<'_, BackendGuard>) -> serde_json::Value {
    serde_json::json!({
        "platform": current_platform_name(),
        "arch": env::consts::ARCH,
        "updater_target": updater_target_key(),
        "version": env!("CARGO_PKG_VERSION"),
        "data_dir": guard.data_dir,
        "log_file": guard.log_file,
        "backend_port": 18765
    })
}

#[tauri::command]
fn open_data_dir(guard: State<'_, BackendGuard>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = Command::new("/usr/bin/open");
    #[cfg(target_os = "windows")]
    let mut command = {
        use std::os::windows::process::CommandExt;
        let mut command = Command::new("explorer");
        command.creation_flags(0x0800_0000);
        command
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = Command::new("xdg-open");
    let mut child = command
        .arg(&guard.data_dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    thread::spawn(move || child.wait());
    Ok(())
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, title: &str| MenuItem::with_id(app, id, title, true, None::<&str>);
    let menu = Menu::with_items(
        app,
        &[
            &item("show", "打开东辰")?,
            &item("briefing", "播报今日简报")?,
            &item("mute", "静音 / 取消静音")?,
            &item("open_data", "打开数据与配置目录")?,
            &item("check_update", "检查更新")?,
            &PredefinedMenuItem::separator(app)?,
            &item("quit", "退出东辰")?,
        ],
    )?;
    let tray = TrayIconBuilder::with_id("dongchen-tray");
    #[cfg(target_os = "macos")]
    let tray = tray.icon_templated(Image::from_bytes(include_bytes!("../icons/tray-icon.png"))?);
    #[cfg(not(target_os = "macos"))]
    let tray = tray.icon(Image::from_bytes(include_bytes!("../icons/32x32.png"))?);
    tray.tooltip("东辰 · 私人生活顾问")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main(app),
            "briefing" => {
                show_main(app);
                let _ = app.emit("tray://replay-briefing", ());
            }
            "mute" => {
                let muted = !app.state::<AppFlags>().muted.fetch_xor(true, SeqCst);
                let _ = app.emit("tray://toggle-mute", muted);
                post_backend_mute(muted);
            }
            "open_data" => {
                let _ = open_data_dir(app.state::<BackendGuard>());
            }
            "check_update" => {
                show_main(app);
                let _ = app.emit("tray://check-update", ());
            }
            "quit" => {
                quit(app);
                app.exit(0);
            }
            _ => (),
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AppFlags::default())
        .invoke_handler(tauri::generate_handler![
            get_desktop_info,
            open_data_dir,
            is_backend_ready,
            check_app_update,
            install_app_update
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            setup_tray(&handle)?;
            let data_dir = resolve_data_dir(&handle);
            let log_file = data_dir.join("logs/backend.log");
            let child = spawn_backend(&data_dir, &log_file);
            app.manage(BackendGuard {
                child: Mutex::new(child),
                data_dir,
                log_file,
            });
            thread::spawn(move || {
                let start = Instant::now();
                while start.elapsed() < Duration::from_secs(25)
                    && !handle.state::<AppFlags>().quitting.load(SeqCst)
                {
                    if is_backend_ready() {
                        let _ = handle.emit("desktop://backend-ready", ());
                        break;
                    }
                    thread::sleep(Duration::from_millis(150));
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && !window.state::<AppFlags>().quitting.load(SeqCst) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to build Dongchen Advisor");
    app.run(|app_handle, event| match event {
        RunEvent::ExitRequested { .. } | RunEvent::Exit => quit(app_handle),
        #[cfg(target_os = "macos")]
        RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } => show_main(app_handle),
        _ => (),
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_quoted_unquoted_and_missing_env_values() {
        static NEXT_ID: AtomicU64 = AtomicU64::new(0);
        let data_dir = env::temp_dir().join(format!(
            "dongchen-env-test-{}-{}",
            std::process::id(),
            NEXT_ID.fetch_add(1, SeqCst)
        ));
        fs::create_dir_all(&data_dir).unwrap();
        fs::write(
            data_dir.join(".env"),
            "QUOTED_SINGLE=' single value '\nQUOTED_DOUBLE=\"double value\"\nPLAIN=plain-value\n",
        )
        .unwrap();

        assert_eq!(
            read_env_value(&data_dir, "QUOTED_SINGLE").as_deref(),
            Some("single value")
        );
        assert_eq!(
            read_env_value(&data_dir, "QUOTED_DOUBLE").as_deref(),
            Some("double value")
        );
        assert_eq!(
            read_env_value(&data_dir, "PLAIN").as_deref(),
            Some("plain-value")
        );
        assert_eq!(read_env_value(&data_dir, "MISSING"), None);
        fs::remove_dir_all(data_dir).unwrap();
    }

    #[test]
    fn closed_port_is_unhealthy() {
        let connection = match std::net::TcpListener::bind("127.0.0.1:0") {
            Ok(socket) => {
                let addr = socket.local_addr().unwrap();
                drop(socket);
                connect(addr)
            }
            // Sandboxed runners may forbid even loopback listeners.
            Err(e) if e.kind() == io::ErrorKind::PermissionDenied => {
                Err(io::ErrorKind::ConnectionRefused.into())
            }
            Err(e) => panic!("cannot bind test listener: {e}"),
        };
        assert!(!probe(connection).unwrap_or(false));
    }

    #[cfg(unix)]
    #[test]
    fn backend_ready_command_checks_http_status() {
        let _: fn() -> bool = is_backend_ready;
        for (status, expected) in [("200 OK", true), ("503 Unavailable", false)] {
            let (client, mut server) = std::os::unix::net::UnixStream::pair().unwrap();
            write!(server, "HTTP/1.1 {status}\r\n\r\n").unwrap();
            assert_eq!(probe(Ok(client)).unwrap(), expected);
            let mut request = String::new();
            server.read_to_string(&mut request).unwrap();
            assert!(request.starts_with("GET /api/system/health "));
        }
    }
    #[test]
    fn resolves_application_support() {
        let _: fn(&AppHandle) -> PathBuf = resolve_data_dir;
        assert_eq!(
            fallback_dir(Path::new("/Users/test")),
            Path::new("/Users/test/Library/Application Support/com.dongchen.advisor")
        );
    }

    #[test]
    fn reports_platform_and_target() {
        let (platform_name, target_os) = match env::consts::OS {
            "macos" => ("macos", "darwin"),
            "windows" => ("windows", "windows"),
            _ => ("linux", "linux"),
        };
        assert_eq!(current_platform_name(), platform_name);
        assert_eq!(
            updater_target_key(),
            format!("{target_os}-{}", env::consts::ARCH)
        );
    }

    #[test]
    fn resolves_windows_fallback() {
        assert_eq!(
            fallback_dir_for_windows(Path::new("/tmp/appdata")),
            Path::new("/tmp/appdata/com.dongchen.advisor")
        );
    }
}
