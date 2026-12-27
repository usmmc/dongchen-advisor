import { MobileHud } from './MobileHud';
import {
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { TASSEL_SILVER_ART } from '../assets/art';
import { MOTION_DURATIONS, prefersReducedMotion } from '../assets/motion/curves';
import type { AudioPlayerState } from '../hooks/useAudioPlayer';
import { useVoiceRecorder } from '../hooks/useVoiceRecorder';
import {
  type ArcLayoutMetrics,
  computeArcLayout,
  computeCommandDockGeometry,
  computeLeftSubtitleGeometry,
  computeZoomCoupledOrbit,
  distributeHalfGlobeOptions,
  distributeLeftArc,
  distributeLowerArc,
  distributeUpperArc,
  type DockSide,
  getDockPose,
  getStageLocalDockedRimRect,
  getStageLocalHaloRect,
  getStageLocalLowerArcSpec
} from '../lib/arcGeometry';
import type { DiagnosticStation } from '../lib/bootChoreography';
import { soundEngine } from '../lib/soundEngine';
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
import { BootRitualOverlay } from './BootRitualOverlay';
import { ChatPanel } from './ChatPanel';
import { CircuitSubtitle } from './CircuitSubtitle';
import { CommandDock } from './CommandDock';
import { DrawerPanel, type ExpandedPanelTab } from './DrawerPanel';
import { GlobeCore } from './GlobeCore';
import {
  AlertIcon,
  BellIcon,
  BookmarkIcon,
  CloseIcon,
  HeartIcon,
  NewspaperIcon,
  RefreshIcon,
  ShieldIcon,
  SlidersIcon,
  VolumeIcon,
  VolumeMuteIcon
} from './Icons';
import { MockDebugBar } from './MockDebugBar';
import { ReminderToast } from './ReminderToast';
import { SilkDustCanvas } from './SilkDustCanvas';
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
  memoryDiagnostic?: {
    activeNeurons: number;
    fibers: number;
    primedCapsules: number;
    pendingTriggers: number;
  } | null;
  externalMemoryRefreshKey?: number;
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
  const weatherMotif = /雨/.test(briefing.weatherCondition)
    ? 'rain'
    : /风/.test(briefing.weatherCondition)
      ? 'wind'
      : /云|阴|雾/.test(briefing.weatherCondition)
        ? 'cloud'
        : 'sun';
  const entries: ChatMessage[] = [
    {
      id: 'msg-boot-greeting',
      role: 'assistant',
      text: `${cleanGreeting}。${weatherLine}`,
      voiceText: briefing.spokenLines[0] ?? briefing.greetingTitle,
      timestamp: now,
      routeLabel: `${briefing.dateText} · ${briefing.weekdayText}`,
      visualScene: {
        kind: 'weather_scene',
        theme: 'weather',
        centralLabel: `${briefing.city} · ${briefing.weatherCondition}`,
        city: briefing.city,
        condition: briefing.weatherCondition,
        tempRange: briefing.tempRange,
        motif: weatherMotif,
        tip: briefing.clothingTip
      }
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
      routeLabel: '今日简报',
      visualScene: {
        kind: 'timeline',
        theme: 'timeline',
        centralLabel: `今日日程 · ${briefing.todoCount} 项`,
        items: briefing.todos.slice(0, 4).map((t) => ({
          time: t.time,
          label: t.title,
          detail: '已同步至今日日程队列'
        }))
      }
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
  memoryDiagnostic = null,
  externalMemoryRefreshKey = 0,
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

  const isMobileView = viewport.width < 768 || new URLSearchParams(window.location.search).get('view') === 'mobile';
  const [mobileChat, setMobileChat] = useState(false);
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
  const [commandBarOpen, setCommandBarOpen] = useState(false);
  const [bootRitualActive, setBootRitualActive] = useState(() => !prefersReducedMotion());
  const [bootSingularityPending, setBootSingularityPending] = useState(
    () => !prefersReducedMotion()
  );
  useEffect(() => {
    if (isMobileView && bootRitualActive) {
      setBootRitualActive(false);
      setBootSingularityPending(false);
    }
  }, [isMobileView, bootRitualActive]);
  const [bootReplayNonce, setBootReplayNonce] = useState(0);
  const [subtitleBusy, setSubtitleBusy] = useState(false);
  const [subtitle, setSubtitle] = useState<string>(() => {
    if (briefing?.spokenLines?.[0]) return briefing.spokenLines[0];
    return '先生，东辰已上线，正在同步今日简报与本机状态…';
  });
  const [reminderCursor, setReminderCursor] = useState(0);

  // 右半弧对话记录展开/收起
  const [chatOpen, setChatOpen] = useState(true);

  // 统一无框神经分支工作区与四向对侧贴边状态 + 无卡顿 GPU 飞行调度
  const [renderedPanel, setRenderedPanel] = useState<ActivePanelKind>(null);
  const [drawerTab, setDrawerTab] = useState<DrawerModuleTab>('news');
  const [dockSide, setDockSide] = useState<DockSide | null>(null);
  const [panelExiting, setPanelExiting] = useState(false);
  const [isDockFlying, setIsDockFlying] = useState(false);
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const panelCloseTimerRef = useRef<number | null>(null);
  const flightTimerRef = useRef<number | null>(null);
  const revealTimerRef = useRef<number | null>(null);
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
  const commandDockRef = useRef<HTMLDivElement | null>(null);
  const hudRootRef = useRef<HTMLDivElement | null>(null);
  const globeCoupledZoomRef = useRef<HTMLDivElement | null>(null);
  const hdOrbitalHaloRef = useRef<HTMLImageElement | null>(null);
  const leftSubtitleRef = useRef<HTMLElement | null>(null);
  const topArcLayerRef = useRef<HTMLElement | null>(null);
  const leftArcLayerRef = useRef<HTMLElement | null>(null);
  const bottomArcLayerRef = useRef<HTMLElement | null>(null);
  const chatZoomUpdaterRef = useRef<((liveZoom: number) => void) | null>(null);
  const liveZoomRef = useRef<number>(1.0);
  const activeDockSideRef = useRef<DockSide | null>(null);
  const globeActionsRef = useRef<{
    resetView: () => void;
    triggerWake: () => void;
    playCinematicBoot: (durationMs?: number) => void;
    setDiagnosticScan: (active: boolean, sweepAngleRad?: number) => void;
    getZoom: () => number;
  } | null>(null);
  const lastSpokenReminderIdRef = useRef<string | null>(null);
  const playTextRef = useRef(audioPlayer.playText);
  const playBatchRef = useRef(audioPlayer.playBatch);
  const stopAudioRef = useRef(audioPlayer.stop);
  const isMutedRef = useRef(isMuted);

  // 动态测量上半弧与下半弧元素宽度，保证绝对无碰撞
  const telItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const navItemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const quickItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [telWidths, setTelWidths] = useState<number[]>([132, 70, 126, 206, 86]);
  const [navWidths, setNavWidths] = useState<number[]>([64, 74, 48, 56, 56, 56]);
  const [quickWidths, setQuickWidths] = useState<number[]>([82, 82, 134, 96]);

  useEffect(() => {
    playTextRef.current = audioPlayer.playText;
    playBatchRef.current = audioPlayer.playBatch;
    stopAudioRef.current = audioPlayer.stop;
  }, [audioPlayer.playBatch, audioPlayer.playText, audioPlayer.stop]);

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

  // 开机直达主界面后，通过 MiniMax 语音调度中心批量预合成并顺畅连播今日简报
  const runBriefingSequence = useCallback(
    async (lines: string[], startIndex: number, session: number) => {
      const slice = lines
        .slice(startIndex)
        .map((line) => line.trim())
        .filter(Boolean);
      if (slice.length === 0) return;

      const outcome = await playBatchRef.current(slice, {
        scene: 'briefing',
        isMuted: isMutedRef.current,
        interrupt: true,
        respectDnd: false,
        onLineStart: (line) => {
          if (briefingSessionRef.current === session) {
            setSubtitle(line);
          }
        },
        onStart: () => {
          if (briefingSessionRef.current === session) {
            setAssistantState('speaking');
          }
        },
        onEnd: () => {
          if (briefingSessionRef.current === session) {
            setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
          }
        },
        onBlocked: () => {
          if (briefingSessionRef.current === session) {
            setAssistantState('idle');
            setWakePromptDismissed(false);
          }
        }
      });

      if (briefingSessionRef.current !== session) return;
      if (outcome !== 'blocked') {
        blockedBriefingLineRef.current = null;
        setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
      }
    },
    []
  );

  useEffect(() => {
    if (bootRitualActive || bootLoading || !briefing || briefing.spokenLines.length === 0) return;
    const key = `${bootRunId}:${briefing.greetingTitle}:${briefing.spokenLines.length}`;
    if (lastBroadcastKeyRef.current === key) return;
    lastBroadcastKeyRef.current = key;

    briefingSessionRef.current += 1;
    const session = briefingSessionRef.current;
    blockedBriefingLineRef.current = null;

    void runBriefingSequence(briefing.spokenLines, 0, session);
  }, [bootLoading, bootRitualActive, bootRunId, briefing, runBriefingSequence]);

  useEffect(() => {
    return () => {
      briefingSessionRef.current += 1;
      stopAudioRef.current();
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
      }
      if (flightTimerRef.current !== null) {
        window.clearTimeout(flightTimerRef.current);
      }
      if (revealTimerRef.current !== null) {
        window.clearTimeout(revealTimerRef.current);
      }
    };
  }, []);

  // 两段式零卡顿转场：第 0 帧纯 GPU 飞行球体（冻结粒子重绘，零 DOM 挂载阻塞），飞行过半后丝滑显露工作区
  const scheduleDockFlight = useCallback((staggerReveal: boolean) => {
    if (flightTimerRef.current !== null) {
      window.clearTimeout(flightTimerRef.current);
      flightTimerRef.current = null;
    }
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    if (prefersReducedMotion()) {
      setIsDockFlying(false);
      setWorkspaceReady(true);
      return;
    }
    setIsDockFlying(true);
    flightTimerRef.current = window.setTimeout(() => {
      setIsDockFlying(false);
      flightTimerRef.current = null;
    }, 480);

    if (staggerReveal) {
      setWorkspaceReady(false);
      revealTimerRef.current = window.setTimeout(() => {
        setWorkspaceReady(true);
        revealTimerRef.current = null;
      }, 170);
    } else {
      setWorkspaceReady(true);
    }
  }, []);

  const closePanelSmoothly = useCallback(() => {
    if (!renderedPanel) return;
    if (panelCloseTimerRef.current !== null) {
      window.clearTimeout(panelCloseTimerRef.current);
      panelCloseTimerRef.current = null;
    }
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    if (prefersReducedMotion()) {
      setRenderedPanel(null);
      setDockSide(null);
      setPanelExiting(false);
      setWorkspaceReady(false);
      setIsDockFlying(false);
      return;
    }
    soundEngine.play('panel_close');
    scheduleDockFlight(false);
    setPanelExiting(true);
    panelCloseTimerRef.current = window.setTimeout(() => {
      setRenderedPanel(null);
      setDockSide(null);
      setPanelExiting(false);
      setWorkspaceReady(false);
      panelCloseTimerRef.current = null;
    }, MOTION_DURATIONS.panelExitMs);
  }, [renderedPanel, scheduleDockFlight]);

  const openDrawerTab = useCallback(
    (tab: DrawerModuleTab, side: DockSide = tab === 'memory' ? 'bottom' : 'right') => {
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
        panelCloseTimerRef.current = null;
      }
      const needFlight = !renderedPanel || panelExiting || dockSide !== side;
      if (needFlight) {
        soundEngine.play('panel_open');
        scheduleDockFlight(!renderedPanel || panelExiting);
      } else {
        soundEngine.play('select');
        setWorkspaceReady(true);
      }
      setDockSide(side);
      setDrawerTab(tab);
      setPanelExiting(false);
      setRenderedPanel('drawer');
    },
    [dockSide, panelExiting, renderedPanel, scheduleDockFlight]
  );

  const toggleDrawerTab = useCallback(
    (tab: DrawerModuleTab, side: DockSide = tab === 'memory' ? 'bottom' : 'right') => {
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
        panelCloseTimerRef.current = null;
      }
      if (renderedPanel === 'drawer' && !panelExiting && drawerTab === tab) {
        closePanelSmoothly();
        return;
      }
      const needFlight = !renderedPanel || panelExiting || dockSide !== side;
      if (needFlight) {
        soundEngine.play('panel_open');
        scheduleDockFlight(!renderedPanel || panelExiting);
      } else {
        soundEngine.play('select');
        setWorkspaceReady(true);
      }
      setDockSide(side);
      setDrawerTab(tab);
      setPanelExiting(false);
      setRenderedPanel('drawer');
    },
    [closePanelSmoothly, dockSide, drawerTab, panelExiting, renderedPanel, scheduleDockFlight]
  );

  const togglePanel = useCallback(
    (target: Exclude<ActivePanelKind, null>, side: DockSide = 'bottom') => {
      if (panelCloseTimerRef.current !== null) {
        window.clearTimeout(panelCloseTimerRef.current);
        panelCloseTimerRef.current = null;
      }
      if (renderedPanel === target && !panelExiting) {
        closePanelSmoothly();
        return;
      }
      const needFlight = !renderedPanel || panelExiting || dockSide !== side;
      if (needFlight) {
        soundEngine.play('panel_open');
        scheduleDockFlight(!renderedPanel || panelExiting);
      } else {
        soundEngine.play('select');
        setWorkspaceReady(true);
      }
      setDockSide(side);
      setPanelExiting(false);
      setRenderedPanel(target);
    },
    [closePanelSmoothly, dockSide, panelExiting, renderedPanel, scheduleDockFlight]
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

  // 静音时立即停止正在播放的音频，并同步全息音效总线
  useEffect(() => {
    soundEngine.setGlobalMuted(isMuted);
    if (isMuted) {
      stopAudioRef.current();
      setAssistantState((cur) => (cur === 'speaking' ? 'idle' : cur));
    }
  }, [isMuted]);

  // MiniMax 语音播报时自动对界面音效施加 -10 dB 智能闪避；思考态柔声陪伴
  useEffect(() => {
    soundEngine.setVoiceDucking(audioPlayer.isPlaying);
  }, [audioPlayer.isPlaying]);

  useEffect(() => {
    soundEngine.setProcessingLoop(
      assistantState === 'thinking' && !audioPlayer.isPlaying && !bootRitualActive
    );
    return () => {
      soundEngine.setProcessingLoop(false);
    };
  }, [assistantState, audioPlayer.isPlaying, bootRitualActive]);

  // 收到新的非静默提醒时，播放提醒短语音并同步字幕与星钟音效
  useEffect(() => {
    if (!activeReminder || activeReminder.silent) return;
    if (lastSpokenReminderIdRef.current === activeReminder.id) return;
    lastSpokenReminderIdRef.current = activeReminder.id;

    briefingSessionRef.current += 1;
    blockedBriefingLineRef.current = null;
    soundEngine.play('reminder');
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
    void soundEngine.unlock().then((ready) => {
      if (ready) soundEngine.play('globe_wake');
    });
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
    (controls: {
      resetView: () => void;
      triggerWake: () => void;
      playCinematicBoot: (durationMs?: number) => void;
      setDiagnosticScan: (active: boolean, sweepAngleRad?: number) => void;
      getZoom: () => number;
    }) => {
      globeActionsRef.current = controls;
    },
    []
  );

  const applyZoomCoupling = useCallback(
    (liveZoom: number) => {
      liveZoomRef.current = liveZoom;
      const orbit = computeZoomCoupledOrbit(layout, liveZoom);

      // 球体同源光环、下方高光圆弧与贴边日冕在居中态与贴边态下均 1:1 跟随球体缩放，杜绝穿帮
      if (globeCoupledZoomRef.current) {
        globeCoupledZoomRef.current.style.transform = `scale(${orbit.haloScale.toFixed(4)})`;
      }
      if (hdOrbitalHaloRef.current && !activeDockSideRef.current) {
        hdOrbitalHaloRef.current.style.opacity = orbit.haloOpacity.toFixed(3);
      }
      if (activeDockSideRef.current) return;

      if (hudRootRef.current) {
        hudRootRef.current.style.setProperty(
          '--orbit-text-scale',
          orbit.textMicroScale.toFixed(4)
        );
      }
      if (topArcLayerRef.current) {
        topArcLayerRef.current.style.transform = `translate3d(0, ${orbit.topShiftY.toFixed(1)}px, 0)`;
      }
      if (leftArcLayerRef.current) {
        leftArcLayerRef.current.style.transform = `translate3d(${orbit.leftShiftX.toFixed(1)}px, 0, 0)`;
      }
      if (bottomArcLayerRef.current) {
        bottomArcLayerRef.current.style.transform = `translate3d(0, ${orbit.bottomShiftY.toFixed(1)}px, 0)`;
      }
      if (leftSubtitleRef.current) {
        const baseSub = computeLeftSubtitleGeometry(layout, 1.0);
        const liveSub = computeLeftSubtitleGeometry(layout, orbit.liveZoom);
        const dx = liveSub.left - baseSub.left;
        const dy = liveSub.top - baseSub.top;
        leftSubtitleRef.current.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
      }
      chatZoomUpdaterRef.current?.(orbit.liveZoom);
    },
    [layout]
  );

  const registerChatZoomUpdater = useCallback(
    (fn: ((liveZoom: number) => void) | null) => {
      chatZoomUpdaterRef.current = fn;
      if (fn) fn(liveZoomRef.current);
    },
    []
  );

  const openCommandBar = useCallback(() => {
    setCommandBarOpen(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
  }, []);

  const closeCommandBar = useCallback(() => {
    setCommandBarOpen(false);
    inputRef.current?.blur();
  }, []);

  const triggerBootRitualReplay = useCallback(() => {
    void soundEngine.unlock();
    if (renderedPanel) closePanelSmoothly();
    setCommandBarOpen(false);
    setBootSingularityPending(true);
    setBootRitualActive(true);
    setBootReplayNonce((n) => n + 1);
  }, [closePanelSmoothly, renderedPanel]);

  const handleVoiceTranscript = useCallback((transcript: string) => {
    setInputText(transcript);
    setCommandBarOpen(true);
    setSubtitle(`语音识别完成：“${transcript}” — 已填入指令栏，回车即可发送。`);
    window.setTimeout(() => {
      inputRef.current?.focus();
    }, 35);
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
      soundEngine.play('send');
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
          pendingConfirmation: res.pendingConfirmation,
          visualScene: res.visualScene,
          associations: res.associations,
          webSources: res.webSources
        };
        setMessages((prev) => [...prev, assistantMsg]);
        if (res.newMemories && res.newMemories.length > 0) {
          soundEngine.play('memory_saved');
          setMemoryRefreshKey((k) => k + 1);
        } else {
          soundEngine.play('receive');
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
        soundEngine.play('error');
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
    if (!inputText.trim()) return;
    void submitPrompt(inputText);
    setCommandBarOpen(false);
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
        if (commandBarOpen) {
          closeCommandBar();
          return;
        }
        if (renderedPanel) closePanelSmoothly();
        return;
      }
      if (
        e.key === '/' &&
        !commandBarOpen &&
        !renderedPanel &&
        !bootRitualActive &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        openCommandBar();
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
    const onPointerDownDoc = (e: PointerEvent) => {
      if (!commandBarOpen || inputText.trim()) return;
      if (
        commandDockRef.current &&
        e.target instanceof Node &&
        !commandDockRef.current.contains(e.target)
      ) {
        closeCommandBar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDownDoc);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('pointerdown', onPointerDownDoc);
    };
  }, [
    bootRitualActive,
    closeCommandBar,
    closePanelSmoothly,
    commandBarOpen,
    finishVoiceHold,
    inputText,
    isHoldingVoice,
    openCommandBar,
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

  const isMemoryDrawerActive =
    renderedPanel === 'drawer' && !panelExiting && drawerTab === 'memory';
  const isNewsDrawerActive =
    renderedPanel === 'drawer' && !panelExiting && drawerTab === 'news';
  const isHealthDrawerActive =
    renderedPanel === 'drawer' && !panelExiting && drawerTab === 'health';
  const isSysAdminDrawerActive =
    renderedPanel === 'drawer' && !panelExiting && drawerTab === 'sysadmin';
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

  // 组装上半弧内圈交互入口项（资讯/健康/管家/视角复位分布于左半弧，形成上下左右四向对称格局）
  const navEntries = useMemo(() => {
    const list: Array<{ id: string }> = [];
    if (silentReminders.length > 0) {
      list.push({ id: 'silent' });
    }
    list.push({ id: 'mute' });
    list.push({ id: 'replay' });
    list.push({ id: 'chat' });
    list.push({ id: 'memory' });
    list.push({ id: 'settings' });
    if (demoMode) {
      list.push({ id: 'demo' });
    }
    return list;
  }, [demoMode, silentReminders.length]);

  const leftArcEntries = useMemo(
    () => [
      { id: 'news' as const, label: '资讯', active: isNewsDrawerActive },
      { id: 'health' as const, label: '健康', active: isHealthDrawerActive },
      { id: 'sysadmin' as const, label: '管家', active: isSysAdminDrawerActive },
      { id: 'reset' as const, label: '复位', active: false }
    ],
    [isHealthDrawerActive, isNewsDrawerActive, isSysAdminDrawerActive]
  );

  const leftPlacements = useMemo(
    () =>
      distributeLeftArc(
        layout.cx,
        layout.cy,
        layout.leftOrbitRadius,
        leftArcEntries.length,
        layout.compact ? 58 : 66
      ),
    [layout.compact, layout.cx, layout.cy, layout.leftOrbitRadius, leftArcEntries.length]
  );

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
    quickWidths
  ]);

  // 计算上半弧外圈（遥测）、上半弧内圈（导航）、下半弧快捷胶囊精确弧线坐标
  const telGap = layout.compact ? 16 : 26;
  const navGap = layout.compact ? 10 : 18;
  const quickGap = layout.compact ? 14 : 24;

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

  const commandDockGeo = useMemo(
    () => computeCommandDockGeometry(layout, 1.0),
    [layout]
  );

  // 左侧安全区实时字幕几何（彻底远离底部选项与左弧入口，绝不遮挡任何控件）
  const leftSubtitleGeo = useMemo(
    () => computeLeftSubtitleGeometry(layout, 1.0),
    [layout]
  );

  // 球体局部坐标系内的 360° 轨道光环与下方状态高光圆弧（与 GlobeCore 共用完全相同的 GPU 位移与缩放）
  const stageHaloRect = useMemo(
    () => getStageLocalHaloRect(layout.stageSize),
    [layout.stageSize]
  );

  const stageLowerArc = useMemo(
    () => getStageLocalLowerArcSpec(layout.stageSize),
    [layout.stageSize]
  );

  // 启动自检仪式 6 路真实子系统遥测节点数据
  const diagnosticStations = useMemo<DiagnosticStation[]>(() => {
    const cpuOk = !health || health.cpuPercent < 90;
    const netOnline = health?.networkOnline ?? wsStatus === 'connected';
    const voiceReady = Boolean(voiceStatus?.ttsReady);
    const cachedCount = voiceStatus?.cachedAudio ?? 0;
    const memNodes = memoryDiagnostic?.activeNeurons ?? 0;
    const memFibers = memoryDiagnostic?.fibers ?? 0;
    const primed = memoryDiagnostic?.primedCapsules ?? 0;
    const triggers = memoryDiagnostic?.pendingTriggers ?? 0;

    return [
      {
        id: 'core',
        code: '01 // CORE',
        label: '本地算力与硬件遥测',
        detail: health
          ? `CPU ${health.cpuPercent}% · 内存 ${health.memoryPercent}% · 盘余 ${health.diskFreeGb}G`
          : '正在读取硬件遥测…',
        status: health ? (cpuOk ? 'ok' : 'warn') : 'scanning'
      },
      {
        id: 'net',
        code: '02 // NET',
        label: '实时总线与云端推送',
        detail:
          wsStatus === 'connected'
            ? `WS 在线 · ${health?.networkLatencyMs ?? 12}ms`
            : demoMode
              ? '演示沙盒模式'
              : WS_STATUS_LABELS[wsStatus],
        status:
          wsStatus === 'connected' || demoMode
            ? netOnline
              ? 'ok'
              : 'warn'
            : 'scanning'
      },
      {
        id: 'voice',
        code: '03 // VOICE',
        label: 'MiniMax 语音与冷启缓存',
        detail: voiceReady
          ? `${voiceStatus?.voiceId ?? 'jingying'} · 缓存 ${cachedCount} 条`
          : `字幕模式 · 缓存 ${cachedCount} 条`,
        status: voiceReady ? 'ok' : 'warn'
      },
      {
        id: 'memory',
        code: '04 // MEMORY',
        label: '神经时态记忆森林',
        detail: memoryDiagnostic
          ? `${memNodes} 神经元 · ${memFibers} 纤维 · ${primed} 预热`
          : '双时态图谱与指向器就绪',
        status: 'ok'
      },
      {
        id: 'radar',
        code: '05 // RADAR',
        label: '前瞻触发与睡眠整理',
        detail: memoryDiagnostic
          ? `${triggers} 条待触发预判 · Sleep-Time 待命`
          : '主动预判与节律监测待命',
        status: 'ok'
      },
      {
        id: 'sync',
        code: '06 // SYNC',
        label: '今日简报与气象同步',
        detail: briefing
          ? `${briefing.city} ${briefing.weatherCondition}${briefing.temperatureC !== null ? ` ${briefing.temperatureC}°C` : ''} · 待办 ${briefing.todoCount}`
          : '正在拉取今日简报…',
        status: briefing ? 'ok' : 'scanning'
      }
    ];
  }, [briefing, demoMode, health, memoryDiagnostic, voiceStatus, wsStatus]);

  // 四向对侧贴边态：点击左→靠右、右→靠左、上→靠下、下→靠上；退出动画期间保留 visualDockPose 平滑淡出
  const activeDockSide: DockSide | null =
    renderedPanel && !panelExiting ? (dockSide ?? 'right') : null;
  activeDockSideRef.current = activeDockSide;

  useEffect(() => {
    if (!activeDockSide) {
      applyZoomCoupling(liveZoomRef.current);
    }
  }, [activeDockSide, applyZoomCoupling]);
  const dockedVisualSide: DockSide | null = renderedPanel
    ? (dockSide ?? 'right')
    : null;
  const activeDockPose = useMemo(
    () => (activeDockSide ? getDockPose(layout, activeDockSide) : null),
    [activeDockSide, layout]
  );
  const visualDockPose = useMemo(
    () => (dockedVisualSide ? getDockPose(layout, dockedVisualSide) : null),
    [dockedVisualSide, layout]
  );

  const activeExpandedTab: ExpandedPanelTab | null =
    renderedPanel === 'drawer'
      ? drawerTab
      : renderedPanel === 'settings'
        ? 'settings'
        : renderedPanel === 'silent'
          ? 'silent'
          : null;

  // 露出半球/地平线外缘轨道导航：全模块互通，无需退回球心即可在任意分支间无缝切换
  const halfGlobeEntries = useMemo(() => {
    if (!dockedVisualSide) return [];
    const items: Array<{
      id: ExpandedPanelTab | 'close';
      label: string;
      active: boolean;
    }> = [
      { id: 'news', label: '资讯', active: activeExpandedTab === 'news' && !panelExiting },
      { id: 'health', label: '健康', active: activeExpandedTab === 'health' && !panelExiting },
      { id: 'sysadmin', label: '管家', active: activeExpandedTab === 'sysadmin' && !panelExiting },
      { id: 'memory', label: '记忆', active: activeExpandedTab === 'memory' && !panelExiting },
      { id: 'settings', label: '设置', active: activeExpandedTab === 'settings' && !panelExiting }
    ];
    if (silentReminders.length > 0) {
      items.push({
        id: 'silent',
        label: `静默 ${silentReminders.length}`,
        active: activeExpandedTab === 'silent' && !panelExiting
      });
    }
    items.push({ id: 'close', label: '返回', active: false });
    return items;
  }, [activeExpandedTab, dockedVisualSide, panelExiting, silentReminders.length]);

  const halfGlobePlacements = useMemo(() => {
    if (!dockedVisualSide || !visualDockPose) return [];
    return distributeHalfGlobeOptions(
      dockedVisualSide,
      visualDockPose.cx,
      visualDockPose.cy,
      visualDockPose.radius,
      halfGlobeEntries.length,
      layout.width,
      layout.height
    );
  }, [
    dockedVisualSide,
    halfGlobeEntries.length,
    layout.height,
    layout.width,
    visualDockPose
  ]);

  const { activeOrigin, feederOrigins } = useMemo(() => {
    if (!visualDockPose || halfGlobePlacements.length === 0) {
      return {
        activeOrigin: { x: layout.cx, y: layout.cy },
        feederOrigins: [] as Array<{ x: number; y: number }>
      };
    }
    const activeIdx = Math.max(
      0,
      halfGlobeEntries.findIndex((item) => item.active)
    );
    const chosen = halfGlobePlacements[activeIdx] ?? halfGlobePlacements[0];
    const feeders = halfGlobePlacements
      .filter((_, idx) => idx !== activeIdx)
      .map((p) => ({ x: p.rimX, y: p.rimY }));
    return {
      activeOrigin: { x: chosen.rimX, y: chosen.rimY },
      feederOrigins: feeders
    };
  }, [halfGlobeEntries, halfGlobePlacements, layout.cx, layout.cy, visualDockPose]);

  const silkDock = useMemo(() => {
    if (!activeDockPose) return null;
    return {
      side: activeDockPose.side,
      clearLeft: activeDockPose.workspace.left - 18,
      clearRight: layout.width - activeDockPose.workspace.right + 18,
      clearTop: activeDockPose.workspace.top - 14,
      clearBottom: layout.height - activeDockPose.workspace.bottom + 14
    };
  }, [activeDockPose, layout.height, layout.width]);

  // 四向贴边日冕光弧（球体局部坐标系：与 GlobeCore 1:1 同步飞行与缩放，零提前孤立、零穿帮）
  const stageDockedRimStyle = useMemo(() => {
    if (!dockedVisualSide) return null;
    const rect = getStageLocalDockedRimRect(layout.stageSize, dockedVisualSide);
    return {
      src:
        dockedVisualSide === 'left' || dockedVisualSide === 'right'
          ? TASSEL_SILVER_ART.hemisphereCoronaRim
          : TASSEL_SILVER_ART.horizonCoronaRim,
      style: {
        left: `${rect.left.toFixed(1)}px`,
        top: `${rect.top.toFixed(1)}px`,
        width: `${rect.width.toFixed(1)}px`,
        height: `${rect.height.toFixed(1)}px`,
        transform: rect.transform
      }
    };
  }, [dockedVisualSide, layout.stageSize]);

  // 与 GlobeCore 100% 一致的 GPU 位移与缩放参数（供球体同源光环、下方高光圆弧与贴边日冕共享）
  const coupledActiveCx = activeDockPose ? activeDockPose.cx : layout.cx;
  const coupledActiveCy = activeDockPose ? activeDockPose.cy : layout.cy;
  const coupledActiveScale = activeDockPose ? activeDockPose.scale : 1;
  const coupledTx = (coupledActiveCx - layout.stageSize * 0.5).toFixed(1);
  const coupledTy = (coupledActiveCy - layout.stageSize * 0.5).toFixed(1);

  if (isMobileView) {
    const replay = () => {
      briefingSessionRef.current += 1;
      blockedBriefingLineRef.current = null;
      stopAudioRef.current();
      lastBroadcastKeyRef.current = null;
      onReplayBriefing();
    };
    return <>
      <MobileHud viewport={viewport} state={assistantState} subtitle={subtitle} clock={clock} weather={weatherBadgeText}
        connected={wsStatus==='connected'} muted={isMuted} toggleMute={onToggleMute} replay={replay}
        globeTap={()=>{
          if (audioPlayer.isPlaying || assistantState==='speaking') {
            briefingSessionRef.current += 1;
            stopAudioRef.current();
            setAssistantState('idle');
          } else if (audioPlayer.needsWake) void handleWakeDongchen();
          else replay();
        }}
        messages={messages} demo={demoMode} notice={activeNotice?.message} chat={mobileChat} setChat={setMobileChat}
        tab={panelExiting || activeExpandedTab==='silent' ? null : activeExpandedTab}
        open={tab=>tab==='settings' ? (!isSettingsDrawerActive && togglePanel('settings','top')) : openDrawerTab(tab,'top')}
        back={()=>{closePanelSmoothly();setMobileChat(false);closeCommandBar();}}
        memoryKey={memoryRefreshKey+externalMemoryRefreshKey} healthKey={healthRefreshKey} health={health} task={latestTaskProgress}
        settings={{demoMode,onSettingsSaved:onRetryBootLoad,onAuditionVoice:text=>audioPlayer.auditionVoice(text,isMuted),onReplayBootRitual:triggerBootRitualReplay}}
        inputRef={inputRef} draft={inputText} edit={setInputText} typing={commandBarOpen} type={openCommandBar} closeInput={closeCommandBar}
        send={value=>{if(value.trim()){setMobileChat(true);closeCommandBar();void submitPrompt(value);}}}
        start={startVoiceHold} finish={demoMode ? ()=>{finishVoiceHold(); openCommandBar();} : voiceRecorder.stopRecording} holding={isHoldingVoice}/>
      {activeReminder && !activeReminder.silent && <ReminderToast reminder={activeReminder} onAction={handleReminderAction} onDismiss={onDismissReminder}/>}
    </>;
  }
  const showGlobeWakePrompt =
    !isMuted &&
    (audioPlayer.needsWake || (!audioPlayer.audioUnlocked && !wakePromptDismissed));

  return (
    <div
      ref={hudRootRef}
      className={styles.hud}
      data-stage="hud"
      data-state={assistantState}
      data-docked={Boolean(activeDockSide)}
      data-dock-side={activeDockSide ?? 'center'}
      data-booting={bootRitualActive}
    >
      {/* 电影级两幕入场启动 + 六维全息自检仪式 */}
      <BootRitualOverlay
        active={bootRitualActive}
        replayNonce={bootReplayNonce}
        layout={layout}
        stations={diagnosticStations}
        onGlobeAssemble={() => {
          setBootSingularityPending(false);
          globeActionsRef.current?.playCinematicBoot(2200);
        }}
        onDiagnosticScanChange={(scanning, angle) =>
          globeActionsRef.current?.setDiagnosticScan(scanning, angle)
        }
        onLockIn={() => {
          globeActionsRef.current?.triggerWake();
          setWakeSignal((s) => s + 1);
        }}
        onComplete={() => {
          setBootSingularityPending(false);
          setBootRitualActive(false);
          applyZoomCoupling(globeActionsRef.current?.getZoom() ?? 1.0);
        }}
      />

      {/* 深空三层全息纵深：极克制天球经纬暗纹背景 + 四角光学工程标尺 */}
      <div className={styles.celestialDepthLayer} aria-hidden="true">
        <img
          src={TASSEL_SILVER_ART.hudCelestialMeridianVeil}
          alt=""
          className={styles.celestialVeilImg}
          style={{
            left: `${layout.cx}px`,
            top: `${layout.cy}px`,
            width: `${Math.round(Math.max(layout.width, layout.height) * 0.96)}px`,
            height: `${Math.round(Math.max(layout.width, layout.height) * 0.96)}px`
          }}
        />
        <span className={`${styles.hudCorner} ${styles.hudCornerTL}`} />
        <span className={`${styles.hudCorner} ${styles.hudCornerTR}`} />
        <span className={`${styles.hudCorner} ${styles.hudCornerBL}`} />
        <span className={`${styles.hudCorner} ${styles.hudCornerBR}`} />
      </div>

      {/* 后景丝绸白色粉末粒子流（球体飞行静驻，长行程字幕爆发时平滑 30fps 协作让渡 GPU 预算） */}
      <SilkDustCanvas
        layer="back"
        cx={activeDockPose ? activeDockPose.cx : layout.cx}
        cy={activeDockPose ? activeDockPose.cy : layout.cy}
        globeRadius={activeDockPose ? activeDockPose.radius : layout.globeRadius}
        state={assistantState}
        wakeSignal={wakeSignal}
        dock={silkDock}
        transitioning={isDockFlying}
        throttled={subtitleBusy}
      />

      {/* 全画幅视觉主体：纯 GPU translate3d + scale 四向无卡顿贴边飞行 + 60fps 缩放联动 */}
      <GlobeCore
        state={assistantState}
        cx={layout.cx}
        cy={layout.cy}
        stageSize={layout.stageSize}
        globeRadius={layout.globeRadius}
        dockSide={activeDockSide}
        dockCx={activeDockPose?.cx}
        dockCy={activeDockPose?.cy}
        dockScale={activeDockPose?.scale}
        wakeSignal={wakeSignal}
        showWakePrompt={!bootRitualActive && showGlobeWakePrompt}
        wakeBlocked={audioPlayer.needsWake}
        concealed={bootRitualActive && bootSingularityPending}
        onWakeClick={() => void handleWakeDongchen()}
        onZoomFrame={applyZoomCoupling}
        onReady={handleGlobeReady}
      />

      {/* 前景轻纱白色粉末微丝 */}
      <SilkDustCanvas
        layer="front"
        cx={activeDockPose ? activeDockPose.cx : layout.cx}
        cy={activeDockPose ? activeDockPose.cy : layout.cy}
        globeRadius={activeDockPose ? activeDockPose.radius : layout.globeRadius}
        state={assistantState}
        wakeSignal={wakeSignal}
        dock={silkDock}
        transitioning={isDockFlying}
        throttled={subtitleBusy}
      />

      {/* 球体同源 GPU 耦合光弧层：360° 冰银星环 + 下方高光状态圆弧 + 四向贴边日冕，全程与球体 1:1 同位同速同缩放，零穿帮 */}
      <div className={styles.globeCoupledRoot} aria-hidden="true">
        <div
          className={styles.globeCoupledStage}
          style={{
            width: `${layout.stageSize}px`,
            height: `${layout.stageSize}px`,
            transform: `translate3d(${coupledTx}px, ${coupledTy}px, 0) scale(${coupledActiveScale})`
          }}
        >
          <div ref={globeCoupledZoomRef} className={styles.globeCoupledZoom}>
            {/* 球体光学升级：冰银菲涅尔大气散射球壳（与球体 1:1 同轴缩放，零穿帮） */}
            <img
              src={TASSEL_SILVER_ART.globeFresnelShell}
              alt=""
              className={styles.globeFresnelShell}
              data-state={assistantState}
              data-hidden={Boolean(activeDockSide) || bootRitualActive}
              style={{
                left: '50%',
                top: '50%',
                width: `${(layout.globeRadius * 2.18).toFixed(1)}px`,
                height: `${(layout.globeRadius * 2.18).toFixed(1)}px`
              }}
            />

            {/* 居中态 360° 同心冰银星环（停靠飞行时随球体同走并柔和隐去） */}
            <img
              ref={hdOrbitalHaloRef}
              src={TASSEL_SILVER_ART.globeOrbitalHalo}
              alt=""
              className={styles.hdOrbitalHalo}
              data-hidden={Boolean(activeDockSide) || bootRitualActive}
              style={{
                left: `${stageHaloRect.left.toFixed(1)}px`,
                top: `${stageHaloRect.top.toFixed(1)}px`,
                width: `${stageHaloRect.width.toFixed(1)}px`,
                height: `${stageHaloRect.height.toFixed(1)}px`,
                transform: stageHaloRect.transform
              }}
            />

            {/* 球体光学升级：120 刻度精密天文游标星盘（极缓慢反向自转，随球体 1:1 联动缩放） */}
            <img
              src={TASSEL_SILVER_ART.orbitalPrecisionDial}
              alt=""
              className={styles.orbitalPrecisionDial}
              data-hidden={Boolean(activeDockSide) || bootRitualActive}
              style={{
                left: '50%',
                top: '50%',
                width: `${(stageHaloRect.width * 1.1).toFixed(1)}px`,
                height: `${(stageHaloRect.height * 1.1).toFixed(1)}px`
              }}
            />

            {/* 球体下方四态高光圆弧（与球体 100% 同轴移动/缩放，彻底消除停靠与缩放穿帮） */}
            <svg
              className={styles.lowerArcSvg}
              data-hidden={Boolean(activeDockSide) || bootRitualActive}
              width={stageLowerArc.size}
              height={stageLowerArc.size}
              viewBox={`0 0 ${stageLowerArc.size} ${stageLowerArc.size}`}
              style={{
                left: `${((layout.stageSize - stageLowerArc.size) * 0.5).toFixed(1)}px`,
                top: `${((layout.stageSize - stageLowerArc.size) * 0.5).toFixed(1)}px`
              }}
            >
              <defs>
                <linearGradient id="dcLowerStateArc" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
                  <stop offset="24%" stopColor="currentColor" stopOpacity="0.34" />
                  <stop offset="50%" stopColor="currentColor" stopOpacity="0.82" />
                  <stop offset="76%" stopColor="currentColor" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                </linearGradient>

                <filter id="dcSilverGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="2.6" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              <path
                className={styles.lowerStateArcStroke}
                data-state={assistantState}
                d={stageLowerArc.path}
                fill="none"
                stroke="url(#dcLowerStateArc)"
                strokeWidth="1.4"
                strokeLinecap="round"
                filter="url(#dcSilverGlow)"
              />
            </svg>

            {/* 四向贴边态专属：冰银日冕光弧（锁在球体局部坐标系中同飞同缩，绝不孤立悬浮穿帮） */}
            {dockedVisualSide && stageDockedRimStyle && (
              <img
                src={stageDockedRimStyle.src}
                alt=""
                className={styles.dockedGiantRim}
                data-dock-side={dockedVisualSide}
                data-exiting={panelExiting}
                style={stageDockedRimStyle.style}
              />
            )}
          </div>
        </div>
      </div>

      {/* ===== 四向贴边态专属：露出半球/地平线外缘轨道模块切换 ===== */}
      {dockedVisualSide && visualDockPose && (
        <nav
          className={styles.halfGlobeNav}
          data-dock-side={dockedVisualSide}
          data-exiting={panelExiting}
          aria-label="露出球体边缘模块切换"
        >
            {halfGlobeEntries.map((item, idx) => {
              const p = halfGlobePlacements[idx];
              const itemTransform =
                dockedVisualSide === 'left'
                  ? 'translate(-76%, -50%)'
                  : dockedVisualSide === 'right'
                    ? 'translate(-24%, -50%)'
                    : dockedVisualSide === 'bottom'
                      ? 'translate(-50%, -26%)'
                      : 'translate(-50%, -74%)';
              return (
                <div
                  key={item.id}
                  className={styles.halfGlobeItem}
                  style={{
                    left: `${(p?.x ?? visualDockPose.cx).toFixed(1)}px`,
                    top: `${(p?.y ?? visualDockPose.cy).toFixed(1)}px`,
                    transform: itemTransform
                  }}
                >
                  <button
                    type="button"
                    className={styles.halfGlobeBtn}
                    data-active={item.active}
                    data-role={item.id === 'close' ? 'return' : 'tab'}
                    data-dock-side={dockedVisualSide}
                    aria-pressed={item.id === 'close' ? undefined : item.active}
                    onClick={() => {
                      if (item.id === 'close') {
                        closePanelSmoothly();
                      } else if (item.id === 'settings' || item.id === 'silent') {
                        togglePanel(item.id, dockedVisualSide);
                      } else {
                        toggleDrawerTab(item.id, dockedVisualSide);
                      }
                    }}
                  >
                    <span className={styles.halfGlobeGlyph}>
                      {item.id === 'news' && <NewspaperIcon size={14} />}
                      {item.id === 'health' && <HeartIcon size={14} />}
                      {item.id === 'sysadmin' && <ShieldIcon size={14} />}
                      {item.id === 'memory' && <BookmarkIcon size={14} />}
                      {item.id === 'settings' && <SlidersIcon size={14} />}
                      {item.id === 'silent' && <BellIcon size={14} />}
                      {item.id === 'close' && <CloseIcon size={13} />}
                      <span>{item.label}</span>
                      {item.active && (
                        <img
                          src={TASSEL_SILVER_ART.synapseCoreNode}
                          alt=""
                          aria-hidden="true"
                          className={styles.halfGlobeStar}
                        />
                      )}
                    </span>
                  </button>
                </div>
              );
            })}
          </nav>
      )}

      {/* ===== 上半弧：外圈抬头与遥测信息（随球体缩放弹性径向平移 + 克制微缩） ===== */}
      <header
        ref={topArcLayerRef}
        className={styles.topArcLayer}
        data-arc="top"
        aria-label="顶部圆弧状态与入口"
      >
        <div className={styles.arcTrack} aria-label="核心身份与本机遥测">
          {/* 0: 品牌标识（点击可随时重演入场与全息自检仪式） */}
          <div
            ref={(el) => {
              telItemRefs.current[0] = el;
            }}
            className={`${styles.arcItem} ${styles.arcTelHoverable}`}
            style={{
              left: `${(telPlacements[0]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[0]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[0]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <button
              type="button"
              className={styles.brandTriggerBtn}
              onClick={triggerBootRitualReplay}
              title="点击重演入场与全息自检仪式"
            >
              <span className={`${styles.topTelGlyph} ${styles.brandTitle}`}>
                DONGCHEN // CORE
              </span>
            </button>
          </div>

          {/* 1: 实时时钟 */}
          <div
            ref={(el) => {
              telItemRefs.current[1] = el;
            }}
            className={`${styles.arcItem} ${styles.arcTelHoverable}`}
            style={{
              left: `${(telPlacements[1]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[1]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[1]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={`${styles.topTelGlyph} ${styles.clock}`} aria-label="当前时间">
              {clock}
            </span>
          </div>

          {/* 2: 实时天气 */}
          <div
            ref={(el) => {
              telItemRefs.current[2] = el;
            }}
            className={`${styles.arcItem} ${styles.arcTelHoverable}`}
            style={{
              left: `${(telPlacements[2]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[2]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[2]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span className={`${styles.topTelGlyph} ${styles.weatherText}`}>
              {weatherBadgeText}
            </span>
          </div>

          {/* 3: CPU / 内存 / 网络 */}
          <div
            ref={(el) => {
              telItemRefs.current[3] = el;
            }}
            className={`${styles.arcItem} ${styles.arcTelHoverable}`}
            style={{
              left: `${(telPlacements[3]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[3]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[3]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span
              className={`${styles.topTelGlyph} ${styles.metric}`}
              aria-label="本机硬件状态摘要"
            >
              {telemetryText}
            </span>
          </div>

          {/* 4: 后端连接状态 */}
          <div
            ref={(el) => {
              telItemRefs.current[4] = el;
            }}
            className={`${styles.arcItem} ${styles.arcTelHoverable}`}
            style={{
              left: `${(telPlacements[4]?.x ?? layout.cx).toFixed(1)}px`,
              top: `${(telPlacements[4]?.y ?? layout.topTelZenithY).toFixed(1)}px`,
              transform: `translate(-50%, -50%) rotate(${(
                telPlacements[4]?.angleDeg ?? 0
              ).toFixed(2)}deg)`
            }}
          >
            <span
              className={`${styles.topTelGlyph} ${styles.connStatus}`}
              data-conn={wsStatus}
              role="status"
            >
              <span className={styles.statusDot} aria-hidden="true" />
              <span>{WS_STATUS_LABELS[wsStatus]}</span>
            </span>
          </div>
        </div>

        {/* ===== 上半弧：内圈纯文字功能入口（零椭圆底框；未悬浮缩近地球仪，悬浮向外放大亮起） ===== */}
        <nav className={styles.arcTrack} aria-label="顶部圆弧纯文字入口">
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
                    onClick={() => togglePanel('silent', 'bottom')}
                    aria-label={`查看 ${silentReminders.length} 条静默提醒`}
                  >
                    <span className={styles.topTextGlyph}>
                      <BellIcon size={13} />
                      <span>静默 {silentReminders.length}</span>
                    </span>
                  </button>
                )}

                {entry.id === 'mute' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    onMouseEnter={() => soundEngine.play('hover')}
                    onClick={() => {
                      soundEngine.play(isMuted ? 'toggle_on' : 'toggle_off');
                      onToggleMute();
                    }}
                    aria-pressed={isMuted}
                    aria-label={isMuted ? '取消静音' : '静音语音播报'}
                  >
                    <span className={styles.topTextGlyph}>
                      {isMuted ? (
                        <VolumeMuteIcon size={14} />
                      ) : (
                        <VolumeIcon size={14} />
                      )}
                      <span>{isMuted ? '已静音' : '语音开'}</span>
                    </span>
                  </button>
                )}

                {entry.id === 'replay' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    onMouseEnter={() => soundEngine.play('hover')}
                    onClick={() => {
                      soundEngine.play('select');
                      briefingSessionRef.current += 1;
                      blockedBriefingLineRef.current = null;
                      stopAudioRef.current();
                      lastBroadcastKeyRef.current = null;
                      onReplayBriefing();
                    }}
                  >
                    <span className={styles.topTextGlyph}>
                      <RefreshIcon size={13} />
                      <span>重播简报</span>
                    </span>
                  </button>
                )}

                {entry.id === 'chat' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={chatOpen}
                    aria-pressed={chatOpen}
                    onMouseEnter={() => soundEngine.play('hover')}
                    onClick={() => {
                      soundEngine.play(chatOpen ? 'toggle_off' : 'toggle_on');
                      setChatOpen((v) => !v);
                    }}
                  >
                    <span className={styles.topTextGlyph}>
                      <span>对话</span>
                    </span>
                  </button>
                )}

                {entry.id === 'memory' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={isMemoryDrawerActive}
                    aria-pressed={isMemoryDrawerActive}
                    onMouseEnter={() => soundEngine.play('hover')}
                    onClick={() => toggleDrawerTab('memory', 'bottom')}
                  >
                    <span className={styles.topTextGlyph}>
                      <BookmarkIcon size={13} />
                      <span>记忆</span>
                    </span>
                  </button>
                )}

                {entry.id === 'settings' && (
                  <button
                    type="button"
                    className={styles.arcNavBtn}
                    data-active={isSettingsDrawerActive}
                    aria-pressed={isSettingsDrawerActive}
                    onMouseEnter={() => soundEngine.play('hover')}
                    onClick={() => togglePanel('settings', 'bottom')}
                  >
                    <span className={styles.topTextGlyph}>
                      <SlidersIcon size={13} />
                      <span>设置</span>
                    </span>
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

      {/* ===== 左半弧：纯文字直达模块与视角复位（随球体缩放弹性外推） ===== */}
      <nav
        ref={leftArcLayerRef}
        className={styles.leftArcLayer}
        data-arc="left"
        aria-label="左侧圆弧模块入口"
      >
        {leftArcEntries.map((item, idx) => {
          const p = leftPlacements[idx];
          return (
            <div
              key={item.id}
              className={styles.leftArcItem}
              style={{
                left: `${(p?.x ?? layout.cx - layout.leftOrbitRadius).toFixed(1)}px`,
                top: `${(p?.y ?? layout.cy).toFixed(1)}px`,
                transform: `translate(-100%, -50%) rotate(${(
                  p?.angleDeg ?? 0
                ).toFixed(2)}deg)`
              }}
            >
              <button
                type="button"
                className={styles.leftArcBtn}
                data-active={item.active}
                aria-pressed={item.id === 'reset' ? undefined : item.active}
                aria-label={
                  item.id === 'reset'
                    ? '复位 2.5D 地球仪视角并触发唤醒轻风'
                    : `打开${item.label}抽屉`
                }
                onMouseEnter={() => soundEngine.play('hover')}
                onClick={() => {
                  if (item.id === 'reset') {
                    soundEngine.play('globe_wake');
                    globeActionsRef.current?.resetView();
                    globeActionsRef.current?.triggerWake();
                    setWakeSignal((s) => s + 1);
                  } else {
                    toggleDrawerTab(item.id, 'right');
                  }
                }}
              >
                <span className={styles.leftTextGlyph}>
                  <span>{item.label}</span>
                  {item.id === 'news' && <NewspaperIcon size={13} />}
                  {item.id === 'health' && <HeartIcon size={13} />}
                  {item.id === 'sysadmin' && <ShieldIcon size={13} />}
                  {item.id === 'reset' && <RefreshIcon size={13} />}
                </span>
              </button>
            </div>
          );
        })}
      </nav>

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

      {/* ===== 右半弧：漂浮错落对话与行动记录（半屏贴边展开或启动自检时同步隐去） ===== */}
      {chatOpen && (
        <ChatPanel
          messages={messages}
          isThinking={assistantState === 'thinking'}
          layout={layout}
          latestTaskProgress={latestTaskProgress}
          hidden={Boolean(activeDockSide) || bootRitualActive}
          demoMode={demoMode}
          registerZoomUpdater={registerChatZoomUpdater}
          onCollapse={() => setChatOpen(false)}
          onOpenHealthPanel={() => openDrawerTab('health', 'left')}
          onOpenRightPanel={() => toggleDrawerTab('memory', 'left')}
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

      {/* 统一无框神经脉络侧边栏（两段式错峰挂载：先保球体 60fps 飞行，再顺滑展开） */}
      {activeExpandedTab && dockedVisualSide && workspaceReady && (
        <DrawerPanel
          activeTab={activeExpandedTab}
          dockSide={dockedVisualSide}
          layout={layout}
          activeOrigin={activeOrigin}
          feederOrigins={feederOrigins}
          exiting={panelExiting}
          demoMode={demoMode}
          health={health}
          latestTaskProgress={latestTaskProgress}
          memoryRefreshKey={memoryRefreshKey + externalMemoryRefreshKey}
          healthRefreshKey={healthRefreshKey}
          silentReminders={silentReminders}
          onSilentReminderAction={handleSilentReminderAction}
          onSettingsSaved={() => onRetryBootLoad()}
          onAuditionVoice={(text) => audioPlayer.auditionVoice(text, isMuted)}
          onReplayBootRitual={triggerBootRitualReplay}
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

      {/* ===== 左侧安全区：全视口长行程纯直线电路字幕（右侧直接由球体边缘发射，零节点零转折 60 FPS） ===== */}
      <CircuitSubtitle
        text={subtitle}
        state={assistantState}
        geometry={leftSubtitleGeo}
        globeAnchor={{ cx: layout.cx, cy: layout.cy, radius: layout.globeRadius }}
        viewport={viewport}
        onAnimationActiveChange={setSubtitleBusy}
        hidden={Boolean(activeDockSide) || bootRitualActive}
        compact={layout.compact}
        containerRef={leftSubtitleRef}
      />

      {/* ===== 下半弧：东辰状态、圆弧快捷建议与底部星核触点 → 直条指令栏 ===== */}
      <footer
        ref={bottomArcLayerRef}
        className={styles.bottomArcLayer}
        data-arc="bottom"
        aria-label="底部圆弧对话交互区"
      >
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
          <button
            type="button"
            className={styles.voiceChannelBtn}
            onClick={() =>
              !demoMode && !voiceStatus?.ttsReady
                ? togglePanel('settings', 'top')
                : toggleDrawerTab('sysadmin', 'top')
            }
            aria-label={
              !demoMode && !voiceStatus?.ttsReady
                ? '打开设置中心配置 MiniMax 语音通道'
                : '从下方展开系统管家与通道状态（球体靠上）'
            }
          >
            {demoMode
              ? '演示语音通道 · 管家'
              : voiceStatus?.ttsReady
                ? `MiniMax · ${voiceStatus.voiceId}`
                : 'MiniMax 待配置 · 设置'}
          </button>
        </div>

        {/* 按需内联错误或录音提示（位于球底状态与快捷建议弧之间，无边框） */}
        {activeNotice && (
          <div
            className={styles.inlineNotice}
            data-level={activeNotice.level}
            role={activeNotice.level === 'error' ? 'alert' : 'status'}
            style={{
              left: `${layout.cx}px`,
              top: `${Math.round((layout.bottomStateY + layout.quickArcBottomY) * 0.5)}px`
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

        {/* 3. 沿下半弧向上承托弯曲排布的纯文字快捷建议（零椭圆底框，未悬浮缩近地球仪、悬浮向下外展放大） */}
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
                onMouseEnter={() => soundEngine.play('hover')}
                onClick={() => void submitPrompt(item.prompt)}
                style={{
                  left: `${(p?.x ?? layout.cx).toFixed(1)}px`,
                  top: `${(p?.y ?? layout.quickArcBottomY).toFixed(1)}px`,
                  transform: `translate(-50%, -50%) rotate(${(
                    p?.angleDeg ?? 0
                  ).toFixed(2)}deg)`
                }}
              >
                <span className={styles.bottomTextGlyph}>
                  <img
                    src={TASSEL_SILVER_ART.starNodeHd}
                    alt=""
                    aria-hidden="true"
                    className={styles.quickStar}
                  />
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* 4. 底部星核触点（默认收起零弧直冲突）→ 点击丝滑展开完全笔直的水平指令栏 */}
        <CommandDock
          dockRef={commandDockRef}
          inputRef={inputRef}
          geometry={commandDockGeo}
          expanded={commandBarOpen}
          compact={layout.compact}
          inputText={inputText}
          isHoldingVoice={isHoldingVoice}
          isUploadingVoice={voiceRecorder.isUploading}
          isThinking={assistantState === 'thinking'}
          onInputChange={setInputText}
          onExpand={openCommandBar}
          onCollapse={closeCommandBar}
          onSubmit={handleFormSubmit}
          onStartVoiceHold={startVoiceHold}
          onFinishVoiceHold={finishVoiceHold}
        />
      </footer>
    </div>
  );
}
