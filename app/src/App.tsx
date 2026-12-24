import { useCallback, useEffect, useRef, useState } from 'react';
import { DailyHud } from './components/DailyHud';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { createMockBriefing, createMockHealth } from './mock/demoData';
import {
  fetchSystemHealth,
  fetchTodayBriefing,
  fetchVoiceStatus,
  isDemoMode
} from './services/api';
import { DongchenEventSocket } from './services/ws';
import type {
  AssistantState,
  DailyBriefingResponse,
  ReminderEvent,
  SystemHealthResponse,
  TaskProgressEvent,
  VoiceStatusResponse,
  WsConnectionStatus
} from './types/dongchen';
import styles from './App.module.css';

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

  const hasBriefingRef = useRef(Boolean(briefing));
  const isLoadingBootRef = useRef(false);
  useEffect(() => {
    hasBriefingRef.current = Boolean(briefing);
  }, [briefing]);

  const loadBootData = useCallback(async () => {
    if (isLoadingBootRef.current) return;
    isLoadingBootRef.current = true;
    setBootLoading(true);
    setBootError(null);
    try {
      const [h, b, v] = await Promise.all([
        fetchSystemHealth(),
        fetchTodayBriefing(),
        fetchVoiceStatus()
      ]);
      setHealth(h);
      setBriefing(b);
      setVoiceStatus(v);
      setBootError(null);
    } catch (err: unknown) {
      setBootError(
        err instanceof Error ? err.message : '无法连接本地后端服务'
      );
    } finally {
      isLoadingBootRef.current = false;
      setBootLoading(false);
    }
  }, []);

  // 打开直达深色主界面，后台并发拉取真实自检、今日简报与语音状态
  useEffect(() => {
    void loadBootData();
  }, [bootRunId, loadBootData]);

  // WebSocket 实时事件同步（自动指数退避重连）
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
      }
    });

    socket.connect();
    return () => {
      socket.disconnect();
    };
  }, [demoMode, loadBootData]);

  const replayBriefing = useCallback(() => {
    audioPlayer.stop();
    setBootRunId((id) => id + 1);
  }, [audioPlayer]);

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
        onRetryBootLoad={() => void loadBootData()}
        onDismissReminder={() => setActiveReminder(null)}
        onTriggerDemoReminder={(rem) => setActiveReminder(rem)}
        onResolveSilentReminder={(id) =>
          setSilentReminders((prev) => prev.filter((item) => item.id !== id))
        }
        onBriefingUpdate={setBriefing}
        onHealthUpdate={setHealth}
        onToggleMute={() => setIsMuted((m) => !m)}
        onReplayBriefing={replayBriefing}
      />
    </div>
  );
}

export default App;
