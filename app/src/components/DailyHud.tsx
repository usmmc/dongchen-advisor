import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { MOTION_DURATIONS, prefersReducedMotion } from '../assets/motion/curves';
import type { AudioPlayerState } from '../hooks/useAudioPlayer';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import {
  type ArcLayoutMetrics,
  computeArcLayout,
  describePolarArc,
  distributeLowerArc,
  distributeUpperArc
} from '../lib/arcGeometry';
import {
  formatClock,
  formatShortTime,
  MOCK_REMINDERS,
  QUICK_PROMPTS
} from '../mock/demoData';
import { sendChatMessage, sendReminderAction } from '../services/api';
import type {
  AssistantState,
  ChatMessage,
  DailyBriefingResponse,
  DrawerModuleTab,
  ReminderActionType,
  ReminderEvent,
  SystemHealthResponse,
  TaskProgressEvent,
  TaskRecord,
  VoiceStatusResponse,
  WsConnectionStatus
} from '../types/dongchen';
import { ChatPanel } from './ChatPanel';
import { DrawerPanel } from './DrawerPanel';
import { GlobeCore } from './GlobeCore';
import {
  AlertIcon,
  BellIcon,
  BookmarkIcon,
  CloseIcon,
  GridIcon,
  MicIcon,
  RefreshIcon,
  SendIcon,
  SlidersIcon,
  VolumeIcon,
  VolumeMuteIcon
} from './Icons';
import { MockDebugBar } from './MockDebugBar';
import { ReminderToast } from './ReminderToast';
import styles from './DailyHud.module.css';

interface DailyHudProps {
  health: SystemHealthResponse | null;
  briefing: DailyBriefingResponse | null;
  voiceStatus: VoiceStatusResponse | null;
  wsStatus: WsConnectionStatus;
  bootLoading: boolean;
  bootError: string | null;
  bootRunId: number;
  demoMode: boolean;
  isMuted: boolean;
  audioPlayer: AudioPlayerState;
  activeReminder: ReminderEvent | null;
  silentReminders: ReminderEvent[];
  externalState: AssistantState | null;
  externalSubtitle: string | null;
  latestTaskProgress: TaskProgressEvent | null;
  onRetryBootLoad: () => void;
  onDismissReminder: () => void;
  onTriggerDemoReminder: (reminder: ReminderEvent) => void;
  onResolveSilentReminder: (id: string) => void;
  onBriefingUpdate: (briefing: DailyBriefingResponse) => void;
  onHealthUpdate: (health: SystemHealthResponse) => void;
  onToggleMute: () => void;
  onReplayBriefing: () => void;
}

const STATE_LABELS: Record<AssistantState, string> = {
  idle: '待机',
  listening: '聆听微聚',
  thinking: '思考流动',
  speaking: '播报浮动'
};

const WS_STATUS_LABELS: Record<WsConnectionStatus, string> = {
  connected: '后端在线',
  connecting: '连接后端…',
  reconnecting: '后端重连中…',
  demo: '演示模式'
};

const REAL_QUICK_PROMPTS = [
  { id: 'briefing', label: '今日简报', prompt: '汇报今日简报' },
  { id: 'food', label: '今晚吃什么', prompt: '今晚吃什么，预算60' },
  { id: 'shopping', label: '消费比价', prompt: '预算 300 买无线静音鼠标' },
  { id: 'health', label: '喝水打卡', prompt: '我刚喝了一杯水' }
] as const;

type ActivePanelKind = 'drawer' | 'settings' | 'silent' | null;

function buildFusedInitialMessages(
  briefing: DailyBriefingResponse | null,
  health: SystemHealthResponse | null,
  voiceStatus: VoiceStatusResponse | null,
  demoMode: boolean
): ChatMessage[] {
  const now = formatShortTime();
  if (!briefing) {
    return [
      {
        id: 'msg-init-loading',
        role: 'assistant',
        text: '先生，东辰已就位，正在同步今日天气、日程与本机自检信息…',
        timestamp: now,
        routeLabel: demoMode ? '演示模式' : '实时联调'
      }
    ];
  }

  const tempStr =
    briefing.temperatureC !== null ? `${briefing.temperatureC}°C` : '';
  const weatherLine = `${briefing.city} ${briefing.weatherCondition}${tempStr ? ` ${tempStr}` : ''}（${briefing.tempRange}），${briefing.clothingTip}`;

  const cleanGreeting = briefing.greetingTitle.replace(/[。！!]+$/, '');
  const entries: ChatMessage[] = [
    {
      id: 'msg-boot-greeting',
      role: 'assistant',
      text: `${cleanGreeting}。${weatherLine}`,
      voiceText: briefing.spokenLines[0] ?? briefing.greetingTitle,
      timestamp: now,
      routeLabel: `${briefing.dateText} · ${briefing.weekdayText}`
    }
  ];

  if (briefing.todos.length > 0) {
    const todoPreview = briefing.todos
      .slice(0, 3)
      .map((t) => `${t.time} ${t.title}`)
      .join('\n');
    entries.push({
      id: 'msg-boot-todos',
      role: 'assistant',
      text: `今日待办 ${briefing.todoCount} 项：\n${todoPreview}`,
      timestamp: now,
      routeLabel: '今日简报'
    });
  } else if (briefing.highlights.length > 0) {
    entries.push({
      id: 'msg-boot-highlights',
      role: 'assistant',
      text: briefing.highlights.slice(0, 2).join('\n'),
      timestamp: now,
      routeLabel: '简报要点'
    });
  }

  const checks = health?.checks ?? [];
  const warnCount = checks.filter((c) => c.status !== 'ok').length;
  const voiceLabel =
    voiceStatus?.ttsLabel ?? health?.voiceEngineLabel ?? '语音通道检测中';
  const checkSummary =
    checks.length > 0
      ? warnCount === 0
        ? `本机自检 ${checks.length} 项全部正常，语音通道：${voiceLabel}。`
        : `本机自检 ${checks.length - warnCount}/${checks.length} 项正常，${warnCount} 项异常已在右上悬浮提示；语音通道：${voiceLabel}。`
      : `当前默认定位「${briefing.city}」，语音通道：${voiceLabel}。`;

  entries.push({
    id: 'msg-boot-health',
    role: 'assistant',
    text: checkSummary,
    timestamp: now,
    routeLabel: demoMode ? '系统自检 · 演示' : '系统自检'
  });

  return entries;
}

export function DailyHud({
  health,
  briefing,
  voiceStatus,
  wsStatus,
  bootLoading,
  bootError,
  bootRunId,
  demoMode,
  isMuted,
  audioPlayer,
  activeReminder,
  silentReminders,
  externalState,
  externalSubtitle,
  latestTaskProgress,
  onRetryBootLoad,
  onDismissReminder,
  onTriggerDemoReminder,
  onResolveSilentReminder,
  onBriefingUpdate,
  onHealthUpdate,
  onToggleMute,
  onReplayBriefing
}: DailyHudProps) {
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900
  }));

  useEffect(() => {
    const onResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const layout: ArcLayoutMetrics = useMemo(
    () => computeArcLayout(viewport.width, viewport.height),
    [viewport.height, viewport.width]
  );

  const [clock, setClock] = useState(() => formatClock());
  const [assistantState, setAssistantState] = useState<AssistantState>('idle');
  const [hasUserChatted, setHasUserChatted] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    buildFusedInitialMessages(briefing, health, voiceStatus, demoMode)
  );
  const [inputText, setInputText] = useState('');
  const [subtitle, setSubtitle] = useState<string>(() => {
    if (briefing?.spokenLines?.[0]) return briefing.spokenLines[0];
    return '先生，东辰已上线，正在同步今日简报与本机状态…';
  });
  const [reminderCursor, setReminderCursor] = useState(0);

  // 右半弧对话记录展开/收起
  const [chatOpen, setChatOpen] = useState(true);

  // 统一抽屉（阶段 3 功能抽屉 / 设置说明 / 静默提醒）
  const [renderedPanel, setRenderedPanel] = useState<ActivePanelKind>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerModuleTab>('news');
  const [panelExiting, setPanelExiting] = useState(false);
  const panelCloseTimerRef = useRef<number | null>(null);
  const [memoryRefreshKey, setMemoryRefreshKey] = useState(0);
  const [healthRefreshKey, setHealthRefreshKey] = useState(0);

  // 自检异常项悬浮提示已关闭记录
  const [dismissedCheckIds, setDismissedCheckIds] = useState<string[]>([]);
  const [bootErrorDismissed, setBootErrorDismissed] = useState(false);

  // 地球仪上一次性「唤醒东辰」音频解锁悬浮提示状态
  const [wakePromptDismissed, setWakePromptDismissed] = useState(false);
  const [wakeSignal, setWakeSignal] = useState(0);
  const [isHoldingDemoVoice, setIsHoldingDemoVoice] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  // 开机简报主界面自动语音 + 字幕顺序播报控制
  const briefingSessionRef = useRef(0);
  const blockedBriefingLineRef = useRef<{
    lines: string[];
    nextIndex: number;
    session: number;
  } | null>(null);
  const lastBroadcastKeyRef = useRef<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const globeActionsRef = useRef<{
    resetView: () => void;
    triggerWake: () => void;
  } | null>(null);
  const lastSpokenReminderIdRef = useRef<string | null>(null);
  const playTextRef = useRef(audioPlayer.playText);
  const stopAudioRef = useRef(audioPlayer.stop);
  const isMutedRef = useRef(isMuted);

  // 动态测量上半弧与下半弧元素宽度，保证绝对无碰撞
  const telItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const navItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const quickItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const voiceBtnRef = useRef<HTMLButtonElement | null>(null);
  const sendBtnRef = useRef<HTMLButtonElement | null>(null);

  const [telWidths, setTelWidths] = useState<number[]>([132, 70, 126, 206, 86]);
  const [navWidths, setNavWidths] = useState<number[]>([64, 74, 48, 56, 56, 56]);
  const [quickWidths, setQuickWidths] = useState<number[]>([82, 82, 134, 96]);
  const [inputSideWidths, setInputSideWidths] = useState<[number, number]>([148, 80]);

  useEffect(() => {
    playTextRef.current = audioPlayer.playText;
    stopAudioRef.current = audioPlayer.stop;
  }, [audioPlayer.playText, audioPlayer.stop]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    setBootErrorDismissed(false);
  }, [bootError]);

  // 真实后端简报/自检到达后，在用户尚未发消息前，将问候/天气/待办/自检融入右半弧初始记录
  useEffect(() => {
    if (hasUserChatted) return;
    if (!briefing && !health) return;
    setMessages(buildFusedInitialMessages(briefing, health, voiceStatus, demoMode));
  }, [briefing, demoMode, hasUserChatted, health, voiceStatus]);

  // 开机直达主界面后，东辰直接按顺序语音 + 字幕播报问候与简报要点
  const runBriefingSequence = useCallback(
    async (lines: string[], startIndex: number, session: number) => {
      for (let i = startIndex; i < lines.length; i++) {
        if (briefingSessionRef.current !== session) return;
        const line = lines[i]?.trim();
        if (!line) continue;

        setSubtitle(line);
        const outcome = await playTextRef.current(line, {
          scene: i === 0 ? 'greeting' : 'briefing',
          isMuted: isMutedRef.current,
          onStart: () => {
            if (briefingSessionRef.current === session) {
              setAssistantState('speaking');
            }
          },
          onEnd: () => {
            if (briefingSessionRef.current === session && i === lines.length - 1) {
              setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
            }
          },
          onBlocked: () => {
            if (briefingSessionRef.current === session) {
              setAssistantState('idle');
            }
          }
        });

        if (briefingSessionRef.current !== session) return;
        if (outcome === 'blocked') {
          blockedBriefingLineRef.current = {
            lines,
            nextIndex: i + 1,
            session
          };
          setWakePromptDismissed(false);
          return;
        }
        if (outcome === 'cancelled') {
          return;
        }
      }

      if (briefingSessionRef.current === session) {
        blockedBriefingLineRef.current = null;
        setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
      }
    },
    []
  );

  useEffect(() => {
    if (bootLoading || !briefing || briefing.spokenLines.length === 0) return;
    const key = `${bootRunId}:${briefing.greetingTitle}:${briefing.spokenLines.length}`;
    if (lastBroadcastKeyRef.current === key) return;
    lastBroadcastKeyRef.current = key;

    briefingSessionRef.current += 1;
    const session = briefingSessionRef.current;
    blockedBriefingLineRef.current = null;

    void runBriefingSequence(briefing.spokenLines, 0, session);
  }, [bootLoading, bootRunId, briefing, runBriefingSequence]);

  useEffect(() => {
    return () => {
      briefingSessionRef.current += 1;
      stopAudioRef.current();
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
      }
    };
  }, []);

  const closePanelSmoothly = useCallback(() => {
    if (!renderedPanel) return;
    if (panelCloseTimerRef.current !== null) {
      window.clearTimeout(panelCloseTimerRef.current);
      panelCloseTimerRef.current = null;
    }
    if (prefersReducedMotion()) {
      setRenderedPanel(null);
      setPanelExiting(false);
      return;
    }
    setPanelExiting(true);
    panelCloseTimerRef.current = window.setTimeout(() => {
      setRenderedPanel(null);
      setPanelExiting(false);
      panelCloseTimerRef.current = null;
    }, MOTION_DURATIONS.panelExitMs);
  }, [renderedPanel]);

  const openDrawerTab = useCallback(
    (tab: DrawerModuleTab) => {
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
        panelCloseTimerRef.current = null;
      }
      setDrawerTab(tab);
      setPanelExiting(false);
      setRenderedPanel('drawer');
    },
    []
  );

  const toggleModuleDrawer = useCallback(
    (entry: 'modules' | 'memory') => {
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
        panelCloseTimerRef.current = null;
      }
      if (entry === 'memory') {
        if (renderedPanel === 'drawer' && !panelExiting && drawerTab === 'memory') {
          closePanelSmoothly();
          return;
        }
        setDrawerTab('memory');
        setPanelExiting(false);
        setRenderedPanel('drawer');
        return;
      }
      // entry === 'modules'
      if (renderedPanel === 'drawer' && !panelExiting && drawerTab !== 'memory') {
        closePanelSmoothly();
        return;
      }
      if (drawerTab === 'memory') {
        setDrawerTab('news');
      }
      setPanelExiting(false);
      setRenderedPanel('drawer');
    },
    [closePanelSmoothly, drawerTab, panelExiting, renderedPanel]
  );

  const togglePanel = useCallback(
    (target: Exclude<ActivePanelKind, null>) => {
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
        panelCloseTimerRef.current = null;
      }
      if (renderedPanel === target && !panelExiting) {
        closePanelSmoothly();
        return;
      }
      setPanelExiting(false);
      setRenderedPanel(target);
    },
    [closePanelSmoothly, panelExiting, renderedPanel]
  );

  // 实时时钟
  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // 外部 WebSocket 推送的助手状态与字幕联动
  useEffect(() => {
    if (externalState) {
      setAssistantState(externalState);
    }
  }, [externalState]);

  useEffect(() => {
    if (externalSubtitle) {
      setSubtitle(externalSubtitle);
    }
  }, [externalSubtitle]);

  // 静音时立即停止正在播放的音频
  useEffect(() => {
    if (isMuted) {
      stopAudioRef.current();
      setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
    }
  }, [isMuted]);

  // 收到新的非静默提醒时，播放提醒短语音并同步字幕
  useEffect(() => {
    if (!activeReminder || activeReminder.silent) return;
    if (lastSpokenReminderIdRef.current === activeReminder.id) return;
    lastSpokenReminderIdRef.current = activeReminder.id;

    briefingSessionRef.current += 1;
    blockedBriefingLineRef.current = null;
    setSubtitle(activeReminder.message);
    if (isMuted) return;

    void playTextRef.current(activeReminder.message, {
      scene: 'reminder',
      isMuted,
      onStart: () => setAssistantState('speaking'),
      onEnd: () => setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur))
    });
  }, [activeReminder, isMuted]);

  const handleWakeDongchen = useCallback(async () => {
    setWakeSignal((n) => n + 1);
    globeActionsRef.current?.triggerWake();
    const pendingBriefing = blockedBriefingLineRef.current;
    blockedBriefingLineRef.current = null;

    const ok = await audioPlayer.wake();
    if (ok) {
      setWakePromptDismissed(true);
      if (
        pendingBriefing &&
        briefingSessionRef.current === pendingBriefing.session
      ) {
        if (pendingBriefing.nextIndex < pendingBriefing.lines.length) {
          void runBriefingSequence(
            pendingBriefing.lines,
            pendingBriefing.nextIndex,
            pendingBriefing.session
          );
        } else {
          setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
        }
      } else if (!audioPlayer.isPlaying) {
        setSubtitle('先生，我在。音频与感知核心已就绪，请吩咐。');
      }
    }
  }, [audioPlayer, runBriefingSequence]);

  const handleGlobeReady = useCallback(
    (controls: { resetView: () => void; triggerWake: () => void }) => {
      globeActionsRef.current = controls;
    },
    []
  );

  const handleVoiceTranscript = useCallback((transcript: string) => {
    setInputText(transcript);
    setSubtitle(`语音识别完成：“${transcript}” — 已填入输入框，回车即可发送。`);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 0);
  }, []);

  const handleRecorderStateChange = useCallback(
    (recState: 'recording' | 'uploading' | 'idle') => {
      if (recState === 'recording') {
        briefingSessionRef.current += 1;
        blockedBriefingLineRef.current = null;
        setAssistantState('listening');
        setSubtitle('我在听，先生请讲…（松手即上传识别）');
      } else if (recState === 'uploading') {
        setAssistantState('thinking');
        setSubtitle('正在转写您的语音，请稍候…');
      } else {
        setAssistantState((cur) =>
          cur === 'listening' || cur === 'thinking' ? 'idle' : cur
        );
      }
    },
    []
  );

  const voiceRecorder = useVoiceRecorder({
    onTranscript: handleVoiceTranscript,
    onStateChange: handleRecorderStateChange
  });

  const isHoldingVoice = demoMode ? isHoldingDemoVoice : voiceRecorder.isRecording;

  const submitPrompt = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || assistantState === 'thinking' || voiceRecorder.isUploading) return;

      briefingSessionRef.current += 1;
      blockedBriefingLineRef.current = null;
      stopAudioRef.current();
      setInlineError(null);
      setHasUserChatted(true);
      if (!chatOpen) {
        setChatOpen(true);
      }

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text,
        timestamp: formatShortTime()
      };
      setMessages((prev) => [...prev, userMsg]);
      setInputText('');
      setAssistantState('thinking');
      setSubtitle('正在向本地服务请求数据与结论，请稍等片刻…');

      try {
        const res = await sendChatMessage(text, 'default', !isMutedRef.current);
        if (res.briefingUpdate) onBriefingUpdate(res.briefingUpdate);
        if (res.healthUpdate) onHealthUpdate(res.healthUpdate);

        const assistantMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.replyText,
          voiceText: res.voiceText,
          timestamp: formatShortTime(),
          routeLabel: res.routeLabel,
          intent: res.intent,
          cards: res.cards,
          richCards: res.richCards,
          newMemories: res.newMemories,
          pendingConfirmation: res.pendingConfirmation
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (res.newMemories && res.newMemories.length > 0) {
          setMemoryRefreshKey((k) => k + 1);
        }
        if (res.intent === 'health') {
          setHealthRefreshKey((k) => k + 1);
        }
        setSubtitle(res.voiceText);
        // 回复已生成即切入 speaking 触发地球仪方块起浮，不再滞留“思考中”提示
        setAssistantState('speaking');

        const outcome = await playTextRef.current(res.voiceText, {
          scene: 'chat',
          isMuted: isMutedRef.current,
          directAudioUrl: res.audioUrl,
          onStart: () => setAssistantState('speaking'),
          onEnd: () => setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur)),
          onBlocked: () => {
            setAssistantState('idle');
            setWakePromptDismissed(false);
          }
        });
        if (outcome === 'cancelled') {
          setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
        }
      } catch (err: unknown) {
        setAssistantState('idle');
        const reason = err instanceof Error ? err.message : '请求失败';
        setInlineError(`无法完成本次请求（${reason}），请确认后端服务正在运行。`);
        setSubtitle('刚刚连接本地后端遇到波动，先生可以确认后端状态后再试一次。');
      }
    },
    [
      assistantState,
      chatOpen,
      onBriefingUpdate,
      onHealthUpdate,
      voiceRecorder.isUploading
    ]
  );

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitPrompt(inputText);
  };

  // 按住说话（按钮 + Alt+Space 快捷键）
  const startVoiceHold = useCallback(() => {
    if (assistantState === 'thinking' || voiceRecorder.isUploading) return;
    briefingSessionRef.current += 1;
    blockedBriefingLineRef.current = null;
    stopAudioRef.current();
    setInlineError(null);

    if (demoMode) {
      setIsHoldingDemoVoice(true);
      setAssistantState('listening');
      setSubtitle('我在听，先生请讲…（松手即完成语音输入演示）');
      return;
    }

    void voiceRecorder.startRecording();
  }, [assistantState, demoMode, voiceRecorder]);

  const finishVoiceHold = useCallback(() => {
    if (demoMode) {
      if (!isHoldingDemoVoice) return;
      setIsHoldingDemoVoice(false);
      const simulatedTranscript = '汇报今日简报';
      setInputText(simulatedTranscript);
      setSubtitle(
        `语音识别演示结果：“${simulatedTranscript}” — 已填入输入框，可直接回车发送。`
      );
      setAssistantState('idle');
      inputRef.current?.focus();
      return;
    }

    if (voiceRecorder.isRecording) {
      voiceRecorder.stopRecording();
    }
  }, [demoMode, isHoldingDemoVoice, voiceRecorder]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (renderedPanel) closePanelSmoothly();
        return;
      }
      if (e.altKey && e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        startVoiceHold();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isHoldingVoice && (e.code === 'Space' || e.key === 'Alt')) {
        finishVoiceHold();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    closePanelSmoothly,
    finishVoiceHold,
    isHoldingVoice,
    renderedPanel,
    startVoiceHold
  ]);

  const handleManualStateChange = (next: AssistantState) => {
    briefingSessionRef.current += 1;
    blockedBriefingLineRef.current = null;
    stopAudioRef.current();
    setIsHoldingDemoVoice(false);
    setAssistantState(next);
    if (next === 'idle') setSubtitle('先生，东辰处于待机状态，随时待命。');
    if (next === 'listening') setSubtitle('我在听，先生请讲…');
    if (next === 'thinking') setSubtitle('正在整理思路与检索上下文…');
    if (next === 'speaking')
      setSubtitle('先生，当前为地球仪播报方块浮动演示，字幕与语音保持同步。');
  };

  const handleTriggerDemoReminderClick = () => {
    const base = MOCK_REMINDERS[reminderCursor % MOCK_REMINDERS.length];
    setReminderCursor((c) => c + 1);
    onTriggerDemoReminder({
      ...base,
      id: `${base.id}-${Date.now()}`,
      createdAt: formatShortTime()
    });
  };

  const handleReminderAction = async (id: string, action: ReminderActionType) => {
    await sendReminderAction(id, action);
  };

  const handleSilentReminderAction = async (
    id: string,
    action: ReminderActionType
  ) => {
    try {
      await sendReminderAction(id, action);
      onResolveSilentReminder(id);
    } catch (err: unknown) {
      setInlineError(
        err instanceof Error
          ? `提醒操作提交失败：${err.message}`
          : '无法提交提醒反馈，请检查后端连接。'
      );
    }
  };

  const settingsCopy = useMemo(() => {
    const activeCity = briefing?.city ?? '昆明';
    const ttsLabel = voiceStatus?.ttsLabel ?? health?.voiceEngineLabel ?? '检测中';
    const asrLabel = voiceStatus
      ? voiceStatus.asrReady
        ? `已就绪（${voiceStatus.asrModel}）`
        : `未安装 faster-whisper（模型 ${voiceStatus.asrModel}）`
      : '检测中';

    return {
      title: '偏好与配置说明（阶段 4 开放完整设置页）',
      items: [
        `天气默认城市：当前生效「${activeCity}」（可在“记忆”抽屉的用户画像中直接修改常驻城市，或在 .env 调整 CITY）`,
        `语音输出（TTS）：固定男声 male-qn-jingying，当前状态「${ttsLabel}」。在 .env 配置 MINIMAX_API_KEY 并重启后端即开启真实语音`,
        `语音输入（ASR）：当前状态「${asrLabel}」，按住说话按钮或 Alt+Space 录音上传`,
        '防打扰与额度参数：DND_START / DND_END / SEDENTARY_MINUTES / TTS_DAILY_LIMIT 均可在 .env 调整'
      ]
    };
  }, [briefing?.city, health?.voiceEngineLabel, voiceStatus]);

  const weatherBadgeText = briefing
    ? briefing.temperatureC !== null
      ? `${briefing.city} · ${briefing.weatherCondition} ${briefing.temperatureC}°C`
      : `${briefing.city} · ${briefing.weatherCondition}`
    : '天气同步中…';

  const telemetryText = `CPU ${health ? `${health.cpuPercent}%` : '--'} · 内存 ${
    health ? `${health.memoryPercent}%` : '--'
  } · 网络 ${
    health ? (health.networkOnline ? `${health.networkLatencyMs}ms` : '离线') : '--'
  }`;

  // 自检异常项（warn / error）提炼为右上悬浮提示
  const anomalyChecks = useMemo(
    () =>
      (health?.checks ?? []).filter(
        (item) =>
          (item.status === 'warn' || item.status === 'error') &&
          !dismissedCheckIds.includes(item.id)
      ),
    [dismissedCheckIds, health?.checks]
  );

  const quickPrompts = demoMode ? QUICK_PROMPTS : REAL_QUICK_PROMPTS;
  const activeNotice = voiceRecorder.notice
    ? voiceRecorder.notice
    : inlineError
      ? { level: 'error' as const, message: inlineError, hint: null }
      : null;

  const isModulesDrawerActive =
    renderedPanel === 'drawer' && !panelExiting && drawerTab !== 'memory';
  const isMemoryDrawerActive =
    renderedPanel === 'drawer' && !panelExiting && drawerTab === 'memory';
  const isSettingsDrawerActive = renderedPanel === 'settings' && !panelExiting;

  const handleChatTaskUpdated = useCallback(
    (msgId: string, updated: TaskRecord) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, pendingConfirmation: updated } : m
        )
      );
    },
    []
  );

  // 组装上半弧内圈交互入口项
  const navEntries = useMemo(() => {
    const list: Array<{ id: string }> = [];
    if (silentReminders.length > 0) {
      list.push({ id: 'silent' });
    }
    list.push({ id: 'mute' });
    list.push({ id: 'replay' });
    list.push({ id: 'chat' });
    list.push({ id: 'modules' });
    list.push({ id: 'memory' });
    list.push({ id: 'settings' });
    if (demoMode) {
      list.push({ id: 'demo' });
    }
    return list;
  }, [demoMode, silentReminders.length]);

  // 测量上半弧与下半弧真实元素宽度，按弧长精确排布避免重叠
  useLayoutEffect(() => {
    const nextTel = [0, 1, 2, 3, 4].map(
      (idx) => telItemRefs.current[idx]?.offsetWidth || telWidths[idx] || 90
    );
    if (nextTel.some((w, i) => Math.abs(w - (telWidths[i] ?? 0)) > 2)) {
      setTelWidths(nextTel);
    }

    const nextNav = navEntries.map(
      (_, idx) => navItemRefs.current[idx]?.offsetWidth || 58
    );
    if (
      nextNav.length !== navWidths.length ||
      nextNav.some((w, i) => Math.abs(w - (navWidths[i] ?? 0)) > 2)
    ) {
      setNavWidths(nextNav);
    }

    const nextQuick = quickPrompts.map(
      (_, idx) => quickItemRefs.current[idx]?.offsetWidth || 88
    );
    if (
      nextQuick.length !== quickWidths.length ||
      nextQuick.some((w, i) => Math.abs(w - (quickWidths[i] ?? 0)) > 2)
    ) {
      setQuickWidths(nextQuick);
    }

    const vW = voiceBtnRef.current?.offsetWidth || 140;
    const sW = sendBtnRef.current?.offsetWidth || 78;
    if (
      Math.abs(vW - inputSideWidths[0]) > 2 ||
      Math.abs(sW - inputSideWidths[1]) > 2
    ) {
      setInputSideWidths([vW, sW]);
    }
  }, [
    clock,
    weatherBadgeText,
    telemetryText,
    wsStatus,
    isMuted,
    silentReminders.length,
    demoMode,
    viewport.width,
    viewport.height,
    navEntries,
    quickPrompts,
    telWidths,
    navWidths,
    quickWidths,
    inputSideWidths
  ]);

  // 计算上半弧外圈（遥测）、上半弧内圈（导航）、下半弧快捷胶囊、下半弧输入组精确弧线坐标
  const telGap = layout.compact ? 16 : 26;
  const navGap = layout.compact ? 10 : 18;
  const quickGap = layout.compact ? 14 : 24;
  const inputGap = layout.compact ? 18 : 22;

  const telPlacements = useMemo(
    () =>
      distributeUpperArc(
        layout.cx,
        layout.topTelCenterY,
        layout.topTelRadius,
        telWidths,
        telGap,
        28
      ),
    [layout.cx, layout.topTelCenterY, layout.topTelRadius, telWidths, telGap]
  );

  const navPlacements = useMemo(
    () =>
      distributeUpperArc(
        layout.cx,
        layout.topNavCenterY,
        layout.topNavRadius,
        navWidths.slice(0, navEntries.length),
        navGap,
        24
      ),
    [
      layout.cx,
      layout.topNavCenterY,
      layout.topNavRadius,
      navWidths,
      navEntries.length,
      navGap
    ]
  );

  const quickPlacements = useMemo(
    () =>
      distributeLowerArc(
        layout.cx,
        layout.quickArcBottomY,
        layout.quickArcRadius,
        quickWidths.slice(0, quickPrompts.length),
        quickGap,
        13
      ),
    [
      layout.cx,
      layout.quickArcBottomY,
      layout.quickArcRadius,
      quickWidths,
      quickPrompts.length,
      quickGap
    ]
  );

  const inputPlacements = useMemo(
    () =>
      distributeLowerArc(
        layout.cx,
        layout.inputArcBottomY,
        layout.inputArcRadius,
        [inputSideWidths[0], layout.inputWidth, inputSideWidths[1]],
        inputGap,
        9
      ),
    [
      layout.cx,
      layout.inputArcBottomY,
      layout.inputArcRadius,
      inputSideWidths,
      layout.inputWidth,
      inputGap
    ]
  );

  // SVG 发光银线与星标隔离装饰路径
  const upperDividerPath = useMemo(
    () =>
      describePolarArc(
        layout.cx,
        layout.cy,
        layout.dividerRadius,
        -layout.dividerSpanDeg,
        layout.dividerSpanDeg
      ),
    [layout.cx, layout.cy, layout.dividerRadius, layout.dividerSpanDeg]
  );

  const rightGuidePath = useMemo(
    () =>
      describePolarArc(
        layout.cx,
        layout.cy,
        layout.rightOrbitRadius - 10,
        36,
        144
      ),
    [layout.cx, layout.cy, layout.rightOrbitRadius]
  );

  const lowerStateArcPath = useMemo(
    () =>
      describePolarArc(
        layout.cx,
        layout.cy,
        layout.bottomDividerRadius,
        152,
        208
      ),
    [layout.cx, layout.cy, layout.bottomDividerRadius]
  );

  const inputUnderlinePath = useMemo(() => {
    const r = layout.inputArcRadius + 14;
    const cyArc = layout.inputArcBottomY + 14 - r;
    const halfAngle = Math.min(
      14,
      ((layout.inputWidth * 0.56) / r) * (180 / Math.PI)
    );
    return describePolarArc(
      layout.cx,
      cyArc,
      r,
      180 - halfAngle,
      180 + halfAngle
    );
  }, [layout.cx, layout.inputArcBottomY, layout.inputArcRadius, layout.inputWidth]);

  const dividerZenithX = layout.cx;
  const dividerZenithY = layout.cy - layout.dividerRadius;

  const showGlobeWakePrompt =
    !isMuted &&
    (audioPlayer.needsWake || (!audioPlayer.audioUnlocked && !wakePromptDismissed));

  return (
    <div className={styles.hud} data-stage="hud" data-state={assistantState}>
      {/* 全画幅居中视觉主体：2.5D 灰度方块悬浮地球仪 + 球面一次性「唤醒东辰」悬浮提示 */}
      <GlobeCore
        state={assistantState}
        cx={layout.cx}
        cy={layout.cy}
        stageSize={layout.stageSize}
        globeRadius={layout.globeRadius}
        wakeSignal={wakeSignal}
        showWakePrompt={showGlobeWakePrompt}
        wakeBlocked={audioPlayer.needsWake}
        onWakeClick={() => void handleWakeDongchen()}
        onReady={handleGlobeReady}
      />

      {/* 同心圆弧银线与星标隔离装饰层（零交互拦截；左半边完全留空） */}
      <svg
        className={styles.arcDecoSvg}
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="dcSilverTopArc" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#dce6f5" stopOpacity="0" />
            <stop offset="24%" stopColor="#dce6f5" stopOpacity="0.42" />
            <stop offset="50%" stopColor="#f4f8ff" stopOpacity="0.88" />
            <stop offset="76%" stopColor="#dce6f5" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#dce6f5" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="dcSilverRightArc" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#dce6f5" stopOpacity="0" />
            <stop offset="22%" stopColor="#dce6f5" stopOpacity="0.24" />
            <stop offset="50%" stopColor="#dce6f5" stopOpacity="0.42" />
            <stop offset="78%" stopColor="#dce6f5" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#dce6f5" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="dcLowerStateArc" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="50%" stopColor="currentColor" stopOpacity="0.72" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>

          <linearGradient id="dcInputArcLine" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#dce6f5" stopOpacity="0" />
            <stop offset="25%" stopColor="#dce6f5" stopOpacity="0.34" />
            <stop offset="50%" stopColor="#eef4ff" stopOpacity="0.68" />
            <stop offset="75%" stopColor="#dce6f5" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#dce6f5" stopOpacity="0" />
          </linearGradient>

          <filter id="dcSilverGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* 上半弧发光银线（隔离球体与上方圆弧文字） */}
        <path
          d={upperDividerPath}
          fill="none"
          stroke="url(#dcSilverTopArc)"
          strokeWidth="1.4"
          strokeLinecap="round"
          filter="url(#dcSilverGlow)"
        />

        {/* 上半弧顶心星形银标（12 点钟发光标志） */}
        <g
          transform={`translate(${dividerZenithX.toFixed(1)}, ${dividerZenithY.toFixed(1)})`}
          filter="url(#dcSilverGlow)"
        >
          <path
            d="M 0 -6 L 1.7 -1.7 L 6 0 L 1.7 1.7 L 0 6 L -1.7 1.7 L -6 0 L -1.7 -1.7 Z"
            fill="#f2f7ff"
          />
          <circle cx="0" cy="0" r="1.4" fill="#ffffff" />
        </g>

        {/* 右半弧微细银丝导引线（仅在对话流展开时呈现） */}
        {chatOpen && (
          <path
            d={rightGuidePath}
            fill="none"
            stroke="url(#dcSilverRightArc)"
            strokeWidth="1"
            strokeLinecap="round"
          />
        )}

        {/* 下半弧状态感应银微弧 */}
        <path
          className={styles.lowerStateArcStroke}
          data-state={assistantState}
          d={lowerStateArcPath}
          fill="none"
          stroke="url(#dcLowerStateArc)"
          strokeWidth="1.35"
          strokeLinecap="round"
          filter="url(#dcSilverGlow)"
        />

        {/* 下半弧输入区弧形发光银底丝（替代矩形输入框边框） */}
        <path
          d={inputUnderlinePath}
          fill="none"
          stroke="url(#dcInputArcLine)"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </svg>

      {/* ===== 上半弧：外圈抬头与遥测信息（沿弧线真实弯曲排布） ===== */}
      <header className={styles.topArcLayer} data-arc="top" aria-label="顶部圆弧状态与入口">
        <div className={styles.arcTrack} aria-label="核心身份与本机遥测">
          {/* 0: 品牌标识 */}
          <div
            ref={(el) => {
              telItemRefs.current[0] = el;
            }}
            className={styles.arcItem}
            style={{
              left: `${(telPlacements[0]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[0]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[0]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={styles.brandTitle}>DONGCHEN // CORE</span>
          </div>

          {/* 1: 实时时钟 */}
          <div
            ref={(el) => {
              telItemRefs.current[1] = el;
            }}
            className={styles.arcItem}
            style={{
              left: `${(telPlacements[1]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[1]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[1]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={styles.clock} aria-label="当前时间">
              {clock}
            </span>
          </div>

          {/* 2: 实时天气 */}
          <div
            ref={(el) => {
              telItemRefs.current[2] = el;
            }}
            className={styles.arcItem}
            style={{
              left: `${(telPlacements[2]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[2]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[2]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={styles.weatherText}>{weatherBadgeText}</span>
          </div>

          {/* 3: CPU / 内存 / 网络 */}
          <div
            ref={(el) => {
              telItemRefs.current[3] = el;
            }}
            className={styles.arcItem}
            style={{
              left: `${(telPlacements[3]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[3]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[3]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={styles.metric} aria-label="本机硬件状态摘要">
              {telemetryText}
            </span>
          </div>

          {/* 4: 后端连接状态 */}
          <div
            ref={(el) => {
              telItemRefs.current[4] = el;
            }}
            className={styles.arcItem}
            style={{
              left: `${(telPlacements[4]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[4]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[4]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={styles.connStatus} data-conn={wsStatus} role="status">
              <span className={styles.statusDot} aria-hidden="true" />
              <span>{WS_STATUS_LABELS[wsStatus]}</span>
            </span>
          </div>
        </div>

        {/* ===== 上半弧：内圈功能入口（紧贴发光银线外侧沿弧线弯曲排布） ===== */}
        <nav className={styles.arcTrack} aria-label="主界面功能入口">
          {navEntries.map((entry, idx) => {
            const p = navPlacements[idx];
            const style = {
              left: `${(p?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(p?.y ?? layout.topNavZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                p?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            };

            return (
              <div
                key={entry.id}
                ref={(el) => {
                  navItemRefs.current[idx] = el;
                }}
                className={styles.arcItem}
                style={style}
              >
                {entry.id === 'silent' && (
                  <button
                    type="button"
                    className={styles.silentNavBtn}
                    data-active={renderedPanel === 'silent' && !panelExiting}
                    onClick={() => togglePanel('silent')}
                    aria-label={`查看 ${silentReminders.length} 条静默提醒`}
                  >
                    <BellIcon size={13} />
                    <span>静默 {silentReminders.length}</span>
                  </button>
                )}

                {entry.id === 'mute' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    onClick={onToggleMute}
                    aria-pressed={isMuted}
                    aria-label={isMuted ? '取消静音' : '静音语音播报'}
                  >
                    {isMuted ? (
                      <VolumeMuteIcon size={14} />
                    ) : (
                      <VolumeIcon size={14} />
                    )}
                    <span>{isMuted ? '已静音' : '语音开'}</span>
                  </button>
                )}

                {entry.id === 'replay' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    onClick={() => {
                      briefingSessionRef.current += 1;
                      blockedBriefingLineRef.current = null;
                      stopAudioRef.current();
                      lastBroadcastKeyRef.current = null;
                      onReplayBriefing();
                    }}
                  >
                    <RefreshIcon size={13} />
                    <span>重播简报</span>
                  </button>
                )}

                {entry.id === 'chat' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={chatOpen}
                    aria-pressed={chatOpen}
                    onClick={() => setChatOpen((v) => !v)}
                  >
                    <span>对话</span>
                  </button>
                )}

                {entry.id === 'modules' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={isModulesDrawerActive}
                    aria-pressed={isModulesDrawerActive}
                    onClick={() => toggleModuleDrawer('modules')}
                  >
                    <GridIcon size={13} />
                    <span>功能</span>
                  </button>
                )}

                {entry.id === 'memory' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={isMemoryDrawerActive}
                    aria-pressed={isMemoryDrawerActive}
                    onClick={() => toggleModuleDrawer('memory')}
                  >
                    <BookmarkIcon size={13} />
                    <span>记忆</span>
                  </button>
                )}

                {entry.id === 'settings' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={isSettingsDrawerActive}
                    aria-pressed={isSettingsDrawerActive}
                    onClick={() => togglePanel('settings')}
                  >
                    <SlidersIcon size={13} />
                    <span>设置</span>
                  </button>
                )}

                {entry.id === 'demo' && (
                  <MockDebugBar
                    assistantState={assistantState}
                    onChangeState={handleManualStateChange}
                    onReplayBoot={onReplayBriefing}
                    onTriggerReminder={handleTriggerDemoReminderClick}
                    onTriggerWake={() => void handleWakeDongchen()}
                  />
                )}
              </div>
            );
          })}
        </nav>
      </header>

      {/* ===== 自检异常项悬浮提示（位于右上角，绝不占用左半留空区；抽屉打开时自动让位避免遮叠） ===== */}
      {!renderedPanel &&
        (anomalyChecks.length > 0 || (bootError && !bootErrorDismissed)) && (
        <aside
          className={styles.anomalyFloat}
          aria-label="本机自检异常提示"
          role="status"
        >
          {bootError && !bootErrorDismissed && (
            <div className={styles.anomalyRow} data-level="error">
              <span className={styles.anomalyIcon}>
                <AlertIcon size={14} />
              </span>
              <div className={styles.anomalyText}>
                <strong>本地后端连接异常</strong>
                <span>{bootError}</span>
              </div>
              <button
                type="button"
                className={styles.anomalyActionBtn}
                onClick={onRetryBootLoad}
              >
                重连
              </button>
              <button
                type="button"
                className={styles.anomalyCloseBtn}
                onClick={() => setBootErrorDismissed(true)}
                aria-label="关闭后端连接异常提示"
              >
                <CloseIcon size={12} />
              </button>
            </div>
          )}

          {anomalyChecks.map((item) => (
            <div
              key={item.id}
              className={styles.anomalyRow}
              data-level={item.status}
            >
              <span className={styles.anomalyIcon}>
                <AlertIcon size={14} />
              </span>
              <div className={styles.anomalyText}>
                <strong>
                  {item.label} · {item.value}
                </strong>
                <span>{item.detail}</span>
              </div>
              <button
                type="button"
                className={styles.anomalyCloseBtn}
                onClick={() =>
                  setDismissedCheckIds((prev) => [...prev, item.id])
                }
                aria-label={`忽略 ${item.label} 提示`}
              >
                <CloseIcon size={12} />
              </button>
            </div>
          ))}
        </aside>
      )}

      {/* ===== 右半弧：漂浮错落对话与行动记录（可滚动 / 可收起） ===== */}
      {chatOpen && (
        <ChatPanel
          messages={messages}
          isThinking={assistantState === 'thinking'}
          layout={layout}
          latestTaskProgress={latestTaskProgress}
          onCollapse={() => setChatOpen(false)}
          onOpenHealthPanel={() => openDrawerTab('health')}
          onMemoryChanged={() => setMemoryRefreshKey((k) => k + 1)}
          onHealthMutated={() => setHealthRefreshKey((k) => k + 1)}
          onTaskUpdated={handleChatTaskUpdated}
        />
      )}

      {/* 主动提醒浮层卡片（非静默，无边框，按需悬浮） */}
      {activeReminder && !activeReminder.silent && (
        <ReminderToast
          reminder={activeReminder}
          onAction={handleReminderAction}
          onDismiss={onDismissReminder}
        />
      )}

      {/* 静默提醒抽屉（无边框毛玻璃，按需从右侧浮现） */}
      {renderedPanel === 'silent' && silentReminders.length > 0 && (
        <aside
          className={styles.drawer}
          data-exiting={panelExiting}
          role="dialog"
          aria-modal="false"
          aria-label="静默提醒记录"
        >
          <div className={styles.drawerHeader}>
            <h2 className={styles.drawerTitle}>
              静默提醒（免打扰或全屏时段记录）
            </h2>
            <button
              type="button"
              className={styles.drawerClose}
              onClick={closePanelSmoothly}
              aria-label="关闭静默提醒列表"
            >
              <CloseIcon size={15} />
            </button>
          </div>
          <ul className={styles.silentList}>
            {silentReminders.map((item) => (
              <li key={item.id} className={styles.silentItem}>
                <div className={styles.silentMeta}>
                  <strong>{item.title}</strong>
                  <span>{item.message}</span>
                </div>
                <div className={styles.silentActions}>
                  <button
                    type="button"
                    className={styles.silentBtnPrimary}
                    onClick={() => void handleSilentReminderAction(item.id, 'ack')}
                  >
                    知道了
                  </button>
                  <button
                    type="button"
                    className={styles.silentBtn}
                    onClick={() =>
                      void handleSilentReminderAction(item.id, 'snooze')
                    }
                  >
                    推迟 30 分钟
                  </button>
                  <button
                    type="button"
                    className={styles.silentBtn}
                    onClick={() =>
                      void handleSilentReminderAction(item.id, 'mute_today')
                    }
                  >
                    今日不再提醒
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      )}

      {/* 阶段 3 无边框功能抽屉（记忆 / 资讯 / 健康 / 系统管家，右侧渐进披露，绝不占左半边） */}
      {renderedPanel === 'drawer' && (
        <DrawerPanel
          activeTab={drawerTab}
          exiting={panelExiting}
          health={health}
          latestTaskProgress={latestTaskProgress}
          memoryRefreshKey={memoryRefreshKey}
          healthRefreshKey={healthRefreshKey}
          onSelectTab={setDrawerTab}
          onClose={closePanelSmoothly}
          onReplayBriefing={() => {
            briefingSessionRef.current += 1;
            blockedBriefingLineRef.current = null;
            stopAudioRef.current();
            lastBroadcastKeyRef.current = null;
            onReplayBriefing();
          }}
        />
      )}

      {/* 设置说明浮层抽屉（无边框毛玻璃，按需从右侧浮现） */}
      {renderedPanel === 'settings' && (
        <aside
          className={styles.drawer}
          data-exiting={panelExiting}
          role="dialog"
          aria-modal="false"
          aria-label={settingsCopy.title}
        >
          <div className={styles.drawerHeader}>
            <h2 className={styles.drawerTitle}>{settingsCopy.title}</h2>
            <button
              type="button"
              className={styles.drawerClose}
              onClick={closePanelSmoothly}
              aria-label="关闭设置面板"
            >
              <CloseIcon size={15} />
            </button>
          </div>
          <p className={styles.drawerIntro}>
            {demoMode
              ? '当前处于演示模式（?demo=1），去掉地址栏参数即可连接真实本地后端：'
              : '阶段 3 实时业务模块已全部接通，以下是当前偏好配置说明：'}
          </p>
          <ul className={styles.drawerList}>
            {settingsCopy.items.map((item, idx) => (
              <li key={idx}>{item}</li>
            ))}
          </ul>
        </aside>
      )}

      {/* ===== 下半弧：东辰状态、漂浮字幕、圆弧快捷胶囊与输入弧组 ===== */}
      <footer className={styles.bottomArcLayer} data-arc="bottom" aria-label="底部圆弧对话交互区">
        {/* 1. 球底东辰状态标识（无框无底，紧随球体下沿微弧） */}
        <div
          className={styles.bottomStateRow}
          style={{
            left: `${layout.cx}px`,
            top: `${layout.bottomStateY}px`
          }}
        >
          <span className={styles.stateBadge} data-state={assistantState}>
            <span className={styles.statusDot} aria-hidden="true" />
            <span>东辰 · {isMuted ? '静音字幕' : STATE_LABELS[assistantState]}</span>
          </span>
          <span className={styles.stateDivider} aria-hidden="true">
            ·
          </span>
          <span className={styles.voiceChannelMeta}>
            {demoMode
              ? '演示语音通道'
              : voiceStatus?.ttsReady
                ? 'MiniMax 语音就绪'
                : '字幕降级模式'}
          </span>
        </div>

        {/* 2. 漂浮实时字幕（保持水平易读，无框无底） */}
        <section
          className={styles.subtitleFloat}
          aria-live="polite"
          aria-label="东辰实时字幕"
          style={{
            left: `${layout.cx}px`,
            top: `${layout.subtitleTop}px`,
            width: `${layout.subtitleMaxWidth}px`
          }}
        >
          <p key={subtitle} className={styles.subtitleBody}>
            {subtitle}
          </p>
        </section>

        {/* 按需内联错误或录音提示（位于字幕与输入弧之间，无边框） */}
        {activeNotice && (
          <div
            className={styles.inlineNotice}
            data-level={activeNotice.level}
            role={activeNotice.level === 'error' ? 'alert' : 'status'}
            style={{
              left: `${layout.cx}px`,
              top: `${Math.max(layout.subtitleTop + 42, layout.quickArcBottomY - 34)}px`
            }}
          >
            <span className={styles.inlineNoticeText}>
              <strong>{activeNotice.message}</strong>
              {activeNotice.hint ? ` · ${activeNotice.hint}` : ''}
            </span>
            <button
              type="button"
              className={styles.inlineNoticeClose}
              onClick={() => {
                voiceRecorder.clearNotice();
                setInlineError(null);
              }}
              aria-label="关闭提示"
            >
              <CloseIcon size={12} />
            </button>
          </div>
        )}

        {/* 3. 沿下半弧向上承托弯曲排布的快捷胶囊（∪ 形弧线，无边框） */}
        <div className={styles.arcTrack} aria-label="快捷建议">
          {quickPrompts.map((item, idx) => {
            const p = quickPlacements[idx];
            return (
              <button
                key={item.id}
                ref={(el) => {
                  quickItemRefs.current[idx] = el;
                }}
                type="button"
                className={styles.quickArcBtn}
                disabled={assistantState === 'thinking' || voiceRecorder.isUploading}
                onClick={() => void submitPrompt(item.prompt)}
                style={{
                  left: `${(p?.x ?? layout.cx).toFixed(1)}px`,
                  top: `${(p?.y ?? layout.quickArcBottomY).toFixed(1)}px`,
                  transform: `translate(-50%, -50%) rotate(${(
                    p?.angleDeg ?? 0
                  ).toFixed(2)}deg)`
                }}
              >
                <span className={styles.quickDot} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* 4. 沿最底弧承托排布的输入弧组（左肩按住说话 + 居中水平无框输入框 + 右肩发送） */}
        <form className={styles.arcTrack} onSubmit={handleFormSubmit}>
          <button
            ref={voiceBtnRef}
            type="button"
            className={styles.voiceArcBtn}
            data-holding={isHoldingVoice}
            disabled={voiceRecorder.isUploading}
            onPointerDown={startVoiceHold}
            onPointerUp={finishVoiceHold}
            onPointerLeave={finishVoiceHold}
            onPointerCancel={finishVoiceHold}
            aria-label="按住说话，快捷键 Alt 加空格"
            style={{
              left: `${(inputPlacements[0]?.x ?? layout.cx - 220).toFixed(1)}px`,
              top: `${(inputPlacements[0]?.y ?? layout.inputArcBottomY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                inputPlacements[0]?.angleDeg ?? 5
              ).toFixed(2)}deg)`
            }}
          >
            <MicIcon size={14} />
            <span>
              {voiceRecorder.isUploading
                ? '识别中…'
                : isHoldingVoice
                  ? '松手识别…'
                  : '按住说话'}
            </span>
            {!layout.compact && <kbd className={styles.kbd}>Alt+Space</kbd>}
          </button>

          <div
            className={styles.inputArcWrap}
            style={{
              left: `${(inputPlacements[1]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(inputPlacements[1]?.y ?? layout.inputArcBottomY).toFixed(1)}px`,
              width: `${layout.inputWidth}px`
            }}
          >
            <label htmlFor="dongchen-chat-input" className="sr-only">
              向东辰输入任务或聊天内容
            </label>
            <input
              ref={inputRef}
              id="dongchen-chat-input"
              type="text"
              className={styles.textInput}
              placeholder="向东辰输入指令、查询简报，或随便聊聊…"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              autoComplete="off"
            />
          </div>

          <button
            ref={sendBtnRef}
            type="submit"
            className={styles.sendArcBtn}
            disabled={
              !inputText.trim() ||
              assistantState === 'thinking' ||
              voiceRecorder.isUploading
            }
            style={{
              left: `${(inputPlacements[2]?.x ?? layout.cx + 220).toFixed(1)}px`,
              top: `${(inputPlacements[2]?.y ?? layout.inputArcBottomY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                inputPlacements[2]?.angleDeg ?? -5
              ).toFixed(2)}deg)`
            }}
          >
            <SendIcon size={14} />
            <span>发送</span>
          </button>
        </form>
      </footer>
    </div>
  );
}
