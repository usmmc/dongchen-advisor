import ast
import asyncio
import json
import sys
import types
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi.testclient import TestClient

from cloud_push import server
from core import config, settings
from modules import cloud_push, sysadmin


@pytest.mark.parametrize(
    ("system", "machine", "expected"),
    [
        ("win32", "AMD64", "windows-x86_64"),
        ("win32", "arm64", "windows-aarch64"),
        ("win32", "aarch64", "windows-aarch64"),
        ("darwin", "x86_64", "darwin-x86_64"),
        ("darwin", "arm64", "darwin-aarch64"),
        ("darwin", "aarch64", "darwin-aarch64"),
        ("linux", "AMD64", "linux-x86_64"),
        ("linux", "x86_64", "linux-x86_64"),
        ("linux", "arm64", "linux-aarch64"),
    ],
)
def test_current_updater_platform(monkeypatch, system, machine, expected):
    monkeypatch.delenv("DONGCHEN_UPDATER_PLATFORM", raising=False)
    monkeypatch.setattr(cloud_push.sys, "platform", system)
    monkeypatch.setattr(cloud_push.platform, "machine", lambda: machine)
    assert cloud_push.current_updater_platform() == expected


def test_current_updater_platform_environment_override(monkeypatch):
    monkeypatch.setenv("DONGCHEN_UPDATER_PLATFORM", "windows-aarch64")
    assert cloud_push.current_updater_platform() == "windows-aarch64"


@pytest.mark.parametrize(
    ("target", "platforms", "expected_url"),
    [
        (
            "windows-x86_64",
            {"windows-aarch64": {"url": "https://example.com/arm"}},
            "https://example.com/arm",
        ),
        (
            "windows-x86_64",
            {
                "windows-aarch64": {"url": "https://example.com/arm"},
                "windows-x86_64": {"url": "https://example.com/x64"},
            },
            "https://example.com/x64",
        ),
    ],
)
def test_update_check_prefers_exact_platform_then_os_fallback(
    monkeypatch, target, platforms, expected_url
):
    monkeypatch.setattr(cloud_push, "current_updater_platform", lambda: target)
    response = Mock()
    response.raise_for_status = Mock()
    response.json.return_value = {"version": "0.6.0", "platforms": platforms}
    client = Mock()
    client.get = AsyncMock(return_value=response)

    result = asyncio.run(
        cloud_push.CloudPushClient().check_update(
            "https://example.com/latest.json", client
        )
    )

    assert result["platform"] == target
    assert result["platform_url"] == expected_url


def _publish(client, filename, version, platform, payload=b"artifact"):
    return client.post(
        "/api/admin/releases",
        headers={"Authorization": "Bearer publish"},
        files={"file": (filename, payload)},
        data={
            "version": version,
            "signature": "signed-" + platform,
            "platform": platform,
        },
    )


def test_release_platforms_coexist_and_new_version_resets(
    monkeypatch, tmp_path
):
    monkeypatch.setenv("CLOUD_ADMIN_TOKEN", "publish")
    monkeypatch.setenv("CLOUD_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    monkeypatch.setattr(server, "broker", server.Broker())
    with TestClient(server.app) as client:
        mac = _publish(
            client, "Dongchen.app.tar.gz", "0.5.1", "darwin-aarch64"
        )
        windows = _publish(
            client, "Dongchen.exe", "0.5.1", "windows-x86_64"
        )
        assert mac.is_success and windows.is_success
        manifest = client.get("/updates/latest.json").json()
        assert set(manifest["platforms"]) == {"darwin-aarch64", "windows-x86_64"}
        assert manifest["platforms"]["darwin-aarch64"]["artifact"].endswith(
            ".app.tar.gz"
        )
        assert manifest["platforms"]["windows-x86_64"]["artifact"].endswith(".exe")

        newer = _publish(
            client, "Dongchen-new.exe", "0.5.2", "windows-x86_64"
        )
        assert newer.is_success
        latest = json.loads((tmp_path / "latest.json").read_text(encoding="utf8"))
        assert latest["version"] == "0.5.2"
        assert set(latest["platforms"]) == {"windows-x86_64"}


class _RegistryKey:
    def __init__(self):
        self.deleted = []
        self.values = []

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def test_windows_autostart_prefers_desktop_executable(monkeypatch, tmp_path):
    key = _RegistryKey()
    winreg = types.SimpleNamespace(
        HKEY_CURRENT_USER=object(),
        REG_SZ=1,
        CreateKey=Mock(return_value=key),
        SetValueEx=Mock(),
        DeleteValue=Mock(),
    )
    monkeypatch.setitem(sys.modules, "winreg", winreg)
    monkeypatch.setattr(settings.sys, "platform", "win32")
    monkeypatch.setenv("DONGCHEN_APP_EXEC", r"C:\Program Files\Dongchen\Dongchen.exe")

    settings._set_autostart(True)

    winreg.SetValueEx.assert_called_once_with(
        key,
        "DongchenAdvisor",
        0,
        winreg.REG_SZ,
        r'"C:\Program Files\Dongchen\Dongchen.exe"',
    )


def test_windows_autostart_falls_back_and_disables(monkeypatch, tmp_path):
    key = _RegistryKey()
    winreg = types.SimpleNamespace(
        HKEY_CURRENT_USER=object(),
        REG_SZ=1,
        CreateKey=Mock(return_value=key),
        SetValueEx=Mock(),
        DeleteValue=Mock(),
    )
    monkeypatch.setitem(sys.modules, "winreg", winreg)
    monkeypatch.setattr(settings.sys, "platform", "win32")
    monkeypatch.delenv("DONGCHEN_APP_EXEC", raising=False)
    monkeypatch.setattr(config, "ROOT", tmp_path)
    pythonw = tmp_path / ".venv" / "Scripts" / "pythonw.exe"
    pythonw.parent.mkdir(parents=True)
    pythonw.touch()

    settings._set_autostart(True)
    command = winreg.SetValueEx.call_args.args[-1]
    assert command == f'"{tmp_path / ".venv" / "Scripts" / "pythonw.exe"}" -m core.main'

    settings._set_autostart(False)
    winreg.DeleteValue.assert_called_once_with(key, "DongchenAdvisor")


def test_windows_app_resolver_uses_allowlisted_standard_paths(
    monkeypatch, tmp_path
):
    program_files_x86 = tmp_path / "Program Files (x86)"
    edge = (
        program_files_x86
        / "Microsoft"
        / "Edge"
        / "Application"
        / "msedge.exe"
    )
    edge.parent.mkdir(parents=True)
    edge.touch()
    monkeypatch.setattr(sysadmin.sys, "platform", "win32")
    monkeypatch.setenv("ProgramFiles(x86)", str(program_files_x86))

    assert sysadmin._resolve_windows_app("edge") == str(edge)
    assert sysadmin._resolve_windows_app("unknown") is None


def test_windows_icon_has_valid_ico_header():
    icon = Path(__file__).parents[1] / "desktop" / "src-tauri" / "icons" / "icon.ico"
    data = icon.read_bytes()
    assert data[:4] == b"\x00\x00\x01\x00"
    assert int.from_bytes(data[4:6], "little") >= 5


def test_pyinstaller_spec_parses_as_python():
    spec = Path(__file__).parents[1] / "scripts" / "dongchen_backend.spec"
    ast.parse(spec.read_text(encoding="utf8"), filename=str(spec))
