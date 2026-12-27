import { applyMobileHotUpdate, checkMobileRemoteUpdate, isAndroidApk, mobileCloudBase, newerMobileVersion, registerPwaServiceWorker, subscribeMobilePushStream } from './lib/pwaUpdater';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DailyHud } from './components/DailyHud';
import { UpdateBanner } from './components/UpdateBanner';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { soundEngine } from './lib/soundEngine';
import { createMockBriefing, createMockHealth } from './mock/demoData';
import {
  checkCloudUpdate, getWsEventsUrl,
  fetchMemoryForest,
  fetchSettings,
  fetchSystemHealth,
  fetchTodayBriefing,
  fetchVoiceStatus,
  isDemoMode,
  setVoiceMuted
} from './services/api';
import {
  installDesktopUpdate,
  isDesktopApp,
  listenDesktopEvents
} from './services/desktopBridge';
import { DongchenEventSocket } from './services/ws';
import type {
  AssistantState,
  CloudPushEvent,
  CloudUpdateEvent,
  DailyBriefingResponse,
  DesktopUpdateProgress,
  ReminderEvent,
  SystemHealthResponse,
  TaskProgressEvent,
  VoiceStatusResponse,
  WsConnectionStatus
} from './types/dongchen';
import styles from './App.module.css';

const DESKTOP_STARTUP_GRACE_MS = 12000;

export function App() {
  const demoMode = isDemoMode();
  const audioPlayer = useAudioPlayer();

  const [bootRunId, setBootRunId] = useState(0);
  const [isMuted, setIsMuted] = useState(false);

  const [health, setHealth] = useState<SystemHealthResponse | null>(() =>
    demoMode ? createMockHealth() : null
  );
  const [briefing, setBriefing] = useState<DailyBriefingResponse | null>(() =>
    demoMode ? createMockBriefing() : null
  );
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusResponse | null>(null);
  const [memoryDiagnostic, setMemoryDiagnostic] = useState<{
    activeNeurons: number;
    fibers: number;
    primedCapsules: number;
    pendingTriggers: number;
  } | null>(null);
  const [externalMemoryRefreshKey, setExternalMemoryRefreshKey] = useState(0);
  const [bootLoading, setBootLoading] = useState(!demoMode);
  const [bootError, setBootError] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>(() =>
    demoMode ? 'demo' : 'connecting'
  );

  const [activeReminder, setActiveReminder] = useState<ReminderEvent | null>(null);
  const [silentReminders, setSilentReminders] = useState<ReminderEvent[]>([]);
  const [externalState, setExternalState] = useState<AssistantState | null>(null);
  const [externalSubtitle, setExternalSubtitle] = useState<string | null>(null);
  const [latestTaskProgress, setLatestTaskProgress] =
    useState<TaskProgressEvent | null>(null);

  // 云端推送与 OTA 自动更新状态
  const [cloudUpdate, setCloudUpdate] = useState<CloudUpdateEvent | null>(null);
  const [cloudPush, setCloudPush] = useState<CloudPushEvent | null>(null);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] =
    useState<DesktopUpdateProgress | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);

  const hasBriefingRef = useRef(Boolean(briefing));
  const isLoadingBootRef = useRef(false);
  const mountedAtRef = useRef<number>(Date.now());
  const retryTimerRef = useRef<number | null>(null);
  const autoCheckedUpdateRef = useRef(false);

  // 稳定回调引用，避免 useEffect 因 audioPlayer 状态变化而反复断开重连 WebSocket / 重复注册桌面监听
  const handleDispatcherEventRef = useRef(audioPlayer.handleDispatcherEvent);
  const stopAudioRef = useRef(audioPlayer.stop);
  useEffect(() => {
    handleDispatcherEventRef.current = audioPlayer.handleDispatcherEvent;
    stopAudioRef.current = audioPlayer.stop;
  }, [audioPlayer.handleDispatcherEvent, audioPlayer.stop]);

  useEffect(() => {
    hasBriefingRef.current = Boolean(briefing);
  }, [briefing]);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const [cloudBase, setCloudBase] = useState(() => isDesktopApp() ? '' : mobileCloudBase());
  const cloudToken = cloudBase && sessionStorage.getItem('dongchen_token_base') === cloudBase
    ? sessionStorage.getItem('dongchen_cloud_token') : null;
  const backendConnected = wsStatus === 'connected';
  const [pushEnabled, setPushEnabled] = useState(true);
  const runSilentUpdateCheck = useCallback(async (manual = false) => {
    if (demoMode && !manual) return;
    try {
      const mobile = () => checkMobileRemoteUpdate(cloudBase, cloudToken || undefined);
      const res = isDesktopApp() ? await checkCloudUpdate()
        : cloudBase || manual ? await mobile() : await checkCloudUpdate().catch(mobile);
      if (res.ok && res.has_update && res.latest_version) {
        setUpdateError(null);
        setCloudUpdate({
          artifact_url: 'artifact_url' in res ? res.artifact_url : undefined,
          apk_url: 'apk_url' in res ? res.apk_url : undefined,
          version: res.latest_version,
          current_version: res.current_version,
          has_update: true,
          notes: res.notes,
          pub_date: res.pub_date,
          manifest_url: 'manifest_url' in res ? res.manifest_url : res.web_url
        });
      } else if (manual) {
        setCloudPush({
          id: `check-${Date.now()}`,
          title: res.ok ? '已是最新版本' : '检查更新提示',
          message: res.ok
            ? `先生，当前版本 v${res.current_version} 已是最新，无需升级。`
            : res.error || '暂未配置云端推送服务或更新清单地址，可在「设置」中填入。',
          created_at: new Date().toISOString()
        });
      }
    } catch (err: unknown) {
      if (manual) {
        setCloudPush({
          id: `check-err-${Date.now()}`,
          title: '检查更新失败',
          message:
            err instanceof Error ? err.message : '无法连接更新服务，请稍后重试。',
          created_at: new Date().toISOString()
        });
      }
    }
  }, [demoMode, cloudBase, cloudToken]);

  useEffect(() => {
    if (isDesktopApp()) return;
    let active = true;
    let cleanup: (() => void) | undefined;
    void registerPwaServiceWorker(() => {
      if (active) setCloudUpdate(old => old ?? {version:'新版本', notes:'界面资源已更新，刷新即可使用。', manifest_url:''});
    }).then(fn => { if (active) cleanup = fn; else fn?.(); }).catch(() => {});
    return () => { active = false; cleanup?.(); };
  }, []);

  useEffect(() => {
    if (isDesktopApp()) return;
    const check = () => void runSilentUpdateCheck(true);
    window.addEventListener('dongchen-check-mobile', check);
    void runSilentUpdateCheck();
    return () => window.removeEventListener('dongchen-check-mobile', check);
  }, [runSilentUpdateCheck]);

  useEffect(() => {
    if (isDesktopApp() || demoMode || !pushEnabled || !cloudBase || backendConnected) return;
    return subscribeMobilePushStream(cloudBase, cloudToken, {
      onRelease: event => {
        if (isAndroidApk()) return void runSilentUpdateCheck();
        if (newerMobileVersion(event.version)) { setUpdateError(null); setCloudUpdate(event); }
      },
      onPush: event => { setCloudPush(event); setExternalSubtitle(event.message); }
    });
  }, [cloudBase, cloudToken, demoMode, pushEnabled, backendConnected, runSilentUpdateCheck]);

  const loadBootData = useCallback(async () => {
    if (isLoadingBootRef.current) return;
    clearRetryTimer();
    isLoadingBootRef.current = true;
    setBootLoading(true);
    try {
      const [h, b, v, forest, savedSettings] = await Promise.all([
        fetchSystemHealth(),
        fetchTodayBriefing(),
        fetchVoiceStatus(),
        fetchMemoryForest().catch(() => null),
        fetchSettings().catch(() => null)
      ]);
      if (savedSettings) {
        if (!isDesktopApp()) {
          setCloudBase(savedSettings.cloud_push_url || mobileCloudBase());
          setPushEnabled(savedSettings.cloud_push_enabled ?? true);
        }
        soundEngine.setPreferences({
          enabled: savedSettings.sfx_enabled,
          volume: savedSettings.sfx_volume,
          theme: savedSettings.sfx_theme
        });
      }
      setHealth(h);
      setBriefing(b);
      setVoiceStatus(v);
      if (forest?.summary) {
        setMemoryDiagnostic({
          activeNeurons: forest.summary.active_neurons,
          fibers: forest.summary.total_fibers,
          primedCapsules: forest.summary.primed_capsules,
          pendingTriggers: forest.summary.pending_triggers
        });
      }
      setBootError(null);
      setBootLoading(false);

      // 首次启动加载完成后延迟 4 秒静默检查一次云端更新（不打扰开机播报）
      if (isDesktopApp() && !demoMode && !autoCheckedUpdateRef.current) {
        autoCheckedUpdateRef.current = true;
        window.setTimeout(() => {
          void runSilentUpdateCheck(false);
        }, 4000);
      }
    } catch (err: unknown) {
      const elapsed = Date.now() - mountedAtRef.current;
      // 桌面端冷启动时，内置 Python sidecar 需要约 1–2 秒解压拉起；宽限期内静默自动重试，不误报断连
      if (
        !demoMode &&
        (isDesktopApp() || !hasBriefingRef.current) &&
        elapsed < DESKTOP_STARTUP_GRACE_MS
      ) {
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          void loadBootData();
        }, elapsed < 3000 ? 400 : 800);
      } else {
        setBootError(
          err instanceof Error ? err.message : '无法连接本地后端服务'
        );
        setBootLoading(false);
      }
    } finally {
      isLoadingBootRef.current = false;
    }
  }, [clearRetryTimer, demoMode, runSilentUpdateCheck]);

  useEffect(() => {
    return () => {
      clearRetryTimer();
    };
  }, [clearRetryTimer]);

  // 打开直达深色主界面，后台并发拉取真实自检、今日简报与语音状态
  useEffect(() => {
    void loadBootData();
  }, [bootRunId, loadBootData]);

  // WebSocket 实时事件同步（单次建立、自动指数退避重连，绝不随渲染反复重连）
  useEffect(() => {
    if (demoMode) {
      setWsStatus('demo');
      return;
    }

    const socket = new DongchenEventSocket({
      onStatusChange: (status) => {
        setWsStatus(status);
        if (
          status === 'connected' &&
          !hasBriefingRef.current &&
          !isLoadingBootRef.current
        ) {
          void loadBootData();
        }
      },
      onTelemetry: (nextHealth) => {
        setHealth(nextHealth);
      },
      onReminder: (reminder) => {
        if (reminder.silent) {
          setSilentReminders((prev) => {
            if (prev.some((item) => item.id === reminder.id)) return prev;
            return [reminder, ...prev].slice(0, 12);
          });
        } else {
          setActiveReminder(reminder);
        }
      },
      onAssistantState: (nextState) => {
        setExternalState(nextState);
      },
      onSubtitle: (text) => {
        setExternalSubtitle(text);
      },
      onTaskProgress: (event) => {
        setLatestTaskProgress(event);
      },
      onVoiceDispatch: (event) => {
        handleDispatcherEventRef.current(event);
        if (event.event === 'mute_changed' && typeof event.muted === 'boolean') {
          setIsMuted(event.muted);
        }
      },
      onCloudUpdate: (event) => {
        if (isAndroidApk()) return void runSilentUpdateCheck();
        setUpdateError(null);
        if (!isDesktopApp() && !newerMobileVersion(event.version)) return;
        setCloudUpdate(event);
        setExternalSubtitle(
          `先生，云端推送了新版本 v${event.version}，点击右上角即可一键升级重启。`
        );
      },
      onCloudPush: (event) => {
        setCloudPush(event);
        setExternalSubtitle(event.message);
      },
      onMemoryUpdated: () => {
        setExternalMemoryRefreshKey((k) => k + 1);
        void fetchMemoryForest()
          .then((forest) => {
            if (forest?.summary) {
              setMemoryDiagnostic({
                activeNeurons: forest.summary.active_neurons,
                fibers: forest.summary.total_fibers,
                primedCapsules: forest.summary.primed_capsules,
                pendingTriggers: forest.summary.pending_triggers
              });
            }
          })
          .catch(() => {});
      },
      onMemoryTrainingUpdated: (evt) => {
        setExternalMemoryRefreshKey((k) => k + 1);
        if (evt.promoted) {
          soundEngine.play('training_done');
        }
      }
    }, getWsEventsUrl());

    socket.connect();
    return () => {
      socket.disconnect();
    };
  }, [demoMode, loadBootData]);

  const replayBriefing = useCallback(() => {
    stopAudioRef.current(true);
    setBootRunId((id) => id + 1);
  }, []);

  // 桌面端托盘菜单、更新进度与后端就绪事件桥接（单次订阅，浏览器模式下自动无操作）
  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | null = null;
    void listenDesktopEvents({
      onReplayBriefing: () => {
        replayBriefing();
      },
      onToggleMute: (muted) => {
        setIsMuted(muted);
        if (muted) stopAudioRef.current(false);
      },
      onBackendReady: () => {
        if (!hasBriefingRef.current && !isLoadingBootRef.current) {
          void loadBootData();
        }
      },
      onCheckUpdate: () => {
        void runSilentUpdateCheck(true);
      },
      onUpdateProgress: (progress) => {
        setUpdateProgress(progress);
      }
    }).then((unlisten) => {
      if (active) {
        cleanup = unlisten;
      } else {
        unlisten();
      }
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, [loadBootData, replayBriefing, runSilentUpdateCheck]);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (next) {
        stopAudioRef.current(true);
      }
      void setVoiceMuted(next).catch(() => {});
      return next;
    });
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    if (updateInstalling) return;
    setUpdateInstalling(true);
    setUpdateError(null);
    setUpdateProgress({ stage: 'downloading', percent: 5 });
    try {
      if (!isDesktopApp()) {
        if (!isAndroidApk()) {
          await new Promise(resolve => setTimeout(resolve, 250));
          setUpdateProgress({stage:'installing', percent:60});
          await new Promise(resolve => setTimeout(resolve, 250));
        }
        const artifactUrl = cloudUpdate?.artifact_url;
        const sameOrigin = artifactUrl && cloudBase && new URL(artifactUrl).origin === new URL(cloudBase).origin;
        await applyMobileHotUpdate({
          artifactUrl, version: cloudUpdate?.version,
          token: sameOrigin ? cloudToken || undefined : undefined,
          onProgress: setUpdateProgress
        });
        return;
      }
      const res = await installDesktopUpdate(cloudUpdate?.manifest_url);
      if (!res.installed) {
        setUpdateInstalling(false);
        setUpdateError(res.reason || '当前已是最新版本或未检测到可安装更新。');
      }
    } catch (err: unknown) {
      setUpdateInstalling(false);
      setUpdateProgress(null);
      setUpdateError(
        err instanceof Error
          ? `自动更新失败：${err.message}`
          : '自动更新失败，请检查云端更新地址与签名配置。'
      );
    }
  }, [cloudUpdate, cloudBase, cloudToken, updateInstalling]);

  return (
    <div className={styles.shell} data-stage="hud">
      <DailyHud
        health={health}
        briefing={briefing}
        voiceStatus={voiceStatus}
        wsStatus={wsStatus}
        bootLoading={bootLoading}
        bootError={bootError}
        bootRunId={bootRunId}
        demoMode={demoMode}
        isMuted={isMuted}
        audioPlayer={audioPlayer}
        activeReminder={activeReminder}
        silentReminders={silentReminders}
        externalState={externalState}
        externalSubtitle={externalSubtitle}
        latestTaskProgress={latestTaskProgress}
        memoryDiagnostic={memoryDiagnostic}
        externalMemoryRefreshKey={externalMemoryRefreshKey}
        onRetryBootLoad={() => void loadBootData()}
        onDismissReminder={() => setActiveReminder(null)}
        onTriggerDemoReminder={(rem) => setActiveReminder(rem)}
        onResolveSilentReminder={(id) =>
          setSilentReminders((prev) => prev.filter((item) => item.id !== id))
        }
        onBriefingUpdate={setBriefing}
        onHealthUpdate={setHealth}
        onToggleMute={handleToggleMute}
        onReplayBriefing={replayBriefing}
      />

      <UpdateBanner
        cloudUpdate={cloudUpdate}
        cloudPush={cloudPush}
        installing={updateInstalling}
        progress={updateProgress}
        updateError={updateError}
        onInstallUpdate={() => void handleInstallUpdate()}
        onDismissUpdate={() => {
          setCloudUpdate(null);
          setUpdateError(null);
          setUpdateProgress(null);
        }}
        onDismissPush={() => setCloudPush(null)}
      />
    </div>
  );
}

export default App;
