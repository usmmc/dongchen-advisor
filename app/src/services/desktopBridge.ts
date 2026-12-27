import type {
  DesktopUpdateCheckResult,
  DesktopUpdateProgress
} from '../types/dongchen';

export interface DesktopAppInfo {
  platform: string;
  arch?: string;
  updater_target?: string;
  version: string;
  data_dir: string;
  log_file: string;
  backend_port: number;
}

interface TauriEventPayload<T = unknown> {
  payload: T;
}

interface GlobalTauriApi {
  core?: {
    invoke: <T = unknown>(
      cmd: string,
      args?: Record<string, unknown>
    ) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: TauriEventPayload<T>) => void
    ) => Promise<() => void>;
  };
}

function getTauri(): GlobalTauriApi | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as { __TAURI__?: GlobalTauriApi };
  return win.__TAURI__ ?? null;
}

export function isDesktopApp(): boolean {
  return Boolean(getTauri()?.core?.invoke);
}

export async function getDesktopInfo(): Promise<DesktopAppInfo | null> {
  const api = getTauri();
  if (!api?.core?.invoke) return null;
  try {
    return await api.core.invoke<DesktopAppInfo>('get_desktop_info');
  } catch {
    return null;
  }
}

export async function openDesktopDataDir(): Promise<boolean> {
  const api = getTauri();
  if (!api?.core?.invoke) return false;
  try {
    await api.core.invoke('open_data_dir');
    return true;
  } catch {
    return false;
  }
}

export async function checkDesktopBackendReady(): Promise<boolean> {
  const api = getTauri();
  if (!api?.core?.invoke) return false;
  try {
    return Boolean(await api.core.invoke<boolean>('is_backend_ready'));
  } catch {
    return false;
  }
}

export async function checkDesktopUpdate(
  manifestUrl?: string
): Promise<DesktopUpdateCheckResult> {
  const api = getTauri();
  if (!api?.core?.invoke) {
    throw new Error('仅在桌面程序（macOS / Windows）中支持一键检查原生签名更新。');
  }
  return api.core.invoke<DesktopUpdateCheckResult>('check_app_update', {
    manifestUrl: manifestUrl || null,
    token: null
  });
}

export async function installDesktopUpdate(
  manifestUrl?: string
): Promise<{ installed: boolean; version?: string; reason?: string }> {
  const api = getTauri();
  if (!api?.core?.invoke) {
    throw new Error('仅在桌面程序（macOS / Windows）中支持一键自动替换并重启更新。');
  }
  return api.core.invoke<{
    installed: boolean;
    version?: string;
    reason?: string;
  }>('install_app_update', {
    manifestUrl: manifestUrl || null,
    token: null
  });
}

export interface DesktopEventHandlers {
  onReplayBriefing?: () => void;
  onToggleMute?: (muted: boolean) => void;
  onBackendReady?: () => void;
  onCheckUpdate?: () => void;
  onUpdateProgress?: (progress: DesktopUpdateProgress) => void;
}

export async function listenDesktopEvents(
  handlers: DesktopEventHandlers
): Promise<() => void> {
  const api = getTauri();
  if (!api?.event?.listen) {
    return () => {};
  }

  const unlisteners: Array<() => void> = [];
  try {
    if (handlers.onReplayBriefing) {
      unlisteners.push(
        await api.event.listen('tray://replay-briefing', () => {
          handlers.onReplayBriefing?.();
        })
      );
    }
    if (handlers.onToggleMute) {
      unlisteners.push(
        await api.event.listen<boolean>('tray://toggle-mute', (ev) => {
          handlers.onToggleMute?.(Boolean(ev.payload));
        })
      );
    }
    if (handlers.onBackendReady) {
      unlisteners.push(
        await api.event.listen('desktop://backend-ready', () => {
          handlers.onBackendReady?.();
        })
      );
    }
    if (handlers.onCheckUpdate) {
      unlisteners.push(
        await api.event.listen('tray://check-update', () => {
          handlers.onCheckUpdate?.();
        })
      );
    }
    if (handlers.onUpdateProgress) {
      unlisteners.push(
        await api.event.listen<DesktopUpdateProgress>(
          'desktop://update-progress',
          (ev) => {
            if (ev.payload && typeof ev.payload === 'object') {
              handlers.onUpdateProgress?.(ev.payload);
            }
          }
        )
      );
    }
  } catch {
    // gracefully ignore outside Tauri webview
  }

  return () => {
    for (const unlisten of unlisteners) {
      try {
        unlisten();
      } catch {
        // ignore cleanup failure
      }
    }
  };
}
