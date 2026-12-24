export type AppStage = 'boot' | 'hud';

export type AssistantState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type WsConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'demo';

export type SelfCheckStatus = 'ok' | 'warn' | 'error';

export interface SelfCheckItem {
  id: 'cpu' | 'memory' | 'disk' | 'network' | 'voice';
  label: string;
  value: string;
  detail: string;
  status: SelfCheckStatus;
}

export interface GpuInfo {
  temperatureC: number;
  usedGb: number;
  totalGb: number;
}

export interface SystemHealthResponse {
  checkedAt: string;
  cpuPercent: number;
  memoryUsedGb: number;
  memoryTotalGb: number;
  memoryPercent: number;
  diskFreeGb: number;
  diskTotalGb: number;
  networkOnline: boolean;
  networkLatencyMs: number;
  gpu?: GpuInfo | null;
  voiceServiceReady: boolean;
  voiceEngineLabel: string;
  checks: SelfCheckItem[];
}

export interface BriefingTodoItem {
  id: string;
  time: string;
  title: string;
  done: boolean;
}

export interface DailyBriefingResponse {
  dateText: string;
  weekdayText: string;
  holiday?: string | null;
  city: string;
  weatherCondition: string;
  temperatureC: number | null;
  tempRange: string;
  clothingTip: string;
  weatherSource?: string | null;
  todoCount: number;
  todos: BriefingTodoItem[];
  highlights: string[];
  greetingTitle: string;
  spokenLines: string[];
  health?: SystemHealthResponse;
}

export type VoiceTtsScene = 'greeting' | 'briefing' | 'reminder' | 'chat';

export interface VoiceTtsResponse {
  text: string;
  scene: VoiceTtsScene;
  voice_id: string;
  speed: number;
  pitch: number;
  hash: string;
  clipped: boolean;
  audio_url: string | null;
  cached: boolean;
  chars_used: number;
  degraded: boolean;
  fallback_text_only: boolean;
  engine: 'minimax' | 'pyttsx3' | 'text';
  reason: string | null;
}

export interface VoiceStatusResponse {
  ttsReady: boolean;
  ttsLabel: string;
  provider: string;
  voiceId: string;
  speed: number;
  pitch: number;
  model: string;
  cachedAudio: number;
  cacheDir: string;
  asrReady: boolean;
  asrModel: string;
}

export interface VoiceAsrSuccess {
  text: string;
  duration_ms: number;
  model: string;
  language: string;
}

export interface VoiceAsrError {
  code: string;
  message: string;
  hint?: string | null;
}

export interface ReminderRule {
  id: string;
  title: string;
  at: string;
  repeat: 'once' | 'daily' | 'weekly';
  category: 'schedule' | 'water';
  enabled: boolean;
  nextAt: string | null;
  snoozeAt: string | null;
  mutedOn: string | null;
}

export interface CostSummaryResponse {
  today: { tts: number; codex: number; agy: number; mcode: number; cli: number };
  month: { tts: number; codex: number; agy: number; mcode: number; cli: number };
  limits: { ttsDaily: number; ttsMonthly: number; codexDaily: number };
  warning: boolean;
}

/* ===== 阶段 3 业务模块数据结构 ===== */

export type MemoryCategory = 'preference' | 'taboo' | 'date' | 'event' | 'fact';

export interface UserProfile {
  nickname: string | null;
  city: string | null;
  dietary_preferences: string[];
  taboos: string[];
  routines: string[];
  interests: string[];
  notes: Record<string, unknown>;
}

export interface MemoryItem {
  id: number;
  category: MemoryCategory;
  content: string;
  tags: string[];
  importance: number;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface MemoryExportPayload {
  profile: UserProfile;
  memories: MemoryItem[];
}

export interface LifeRecommendCard {
  name: string;
  category: string;
  reason: string;
  budget_hint: string;
  address_hint: string;
  map_url: string;
  source_type: string;
}

export interface LifeRecommendResponse {
  city: string;
  cards: LifeRecommendCard[];
  voice_summary: string;
  source_type: string;
}

export interface ShoppingLink {
  platform: string;
  url: string;
}

export interface ShoppingAdviseCard {
  name: string;
  pros: string;
  cons: string;
  reference_price: string;
  search_links: ShoppingLink[];
}

export interface ShoppingAdviseResponse {
  scene: string;
  cards: ShoppingAdviseCard[];
  disclaimer: string;
  voice_summary: string;
}

export type NewsTopicType = 'news' | 'sports' | 'market';

export interface NewsSubscription {
  id: number;
  topic_type: NewsTopicType;
  name: string;
  source_url: string;
  keywords: string[];
  enabled: boolean;
}

export interface NewsFeedItem {
  title: string;
  summary: string;
  published_at: string | null;
  url: string;
  source: string;
}

export interface NewsFeedResponse {
  items: NewsFeedItem[];
  stale: boolean;
  cached_at: string | null;
}

export type HealthKind = 'water' | 'exercise' | 'sleep' | 'stretch';

export interface HealthCheckinRecord {
  id: number;
  kind: HealthKind;
  value: number;
  created_at: string;
}

export interface HealthDaySummary {
  date: string;
  water: number;
  exercise: number;
  stretch: number;
  sleep: HealthCheckinRecord[];
}

export interface HealthSummaryResponse {
  days: number;
  targets: { water: number; exercise: number; stretch: number };
  today: HealthDaySummary;
  daily: HealthDaySummary[];
}

export type TaskTool = 'codex' | 'mcode' | 'agy';

export type TaskStatus =
  | 'pending_confirmation'
  | 'running'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'cancelled';

export interface TaskRecord {
  id: string;
  tool: TaskTool;
  task: string;
  summary: string;
  status: TaskStatus;
  created_at: string;
  deadline: string;
  result: string | null;
}

export interface TaskCreateResponse {
  tier: 'tier0' | 'tier1' | 'tier2';
  status?: string;
  pending_task?: TaskRecord;
}

export interface TaskProgressEvent {
  task_id: string;
  status: TaskStatus;
  message: string;
}

export interface SysAdminAppsResponse {
  allowed: string[];
  running: Array<{ pid: number; name: string }>;
}

export interface FileMoveEntry {
  src: string;
  dst: string;
}

export interface FilePreviewResponse {
  plan_id: string;
  moves: FileMoveEntry[];
}

export interface FileApplyResponse {
  plan_id: string;
  moved: number;
}

export interface FileRollbackResponse {
  plan_id: string;
  restored: number;
}

export interface SysAdminJob {
  id: string;
  next_run_time: string | null;
}

/* ===== 对话消息与富结构化卡片 ===== */

export interface ChatCardItem {
  title: string;
  meta: string;
  description: string;
  tag?: string;
}

export type RichChatCard =
  | { kind: 'info'; data: ChatCardItem }
  | { kind: 'life'; data: LifeRecommendCard }
  | { kind: 'shopping'; data: ShoppingAdviseCard; disclaimer?: string }
  | { kind: 'news'; data: NewsFeedItem }
  | {
      kind: 'health';
      data: HealthDaySummary;
      targets?: { water: number; exercise: number; stretch: number };
    };

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  voiceText?: string;
  timestamp: string;
  routeLabel?: string;
  intent?: string;
  cards?: ChatCardItem[];
  richCards?: RichChatCard[];
  newMemories?: MemoryItem[];
  pendingConfirmation?: TaskRecord | null;
}

export interface ChatResponse {
  replyText: string;
  voiceText: string;
  routeLabel: string;
  intent?: string;
  audioUrl?: string | null;
  cards?: ChatCardItem[];
  richCards?: RichChatCard[];
  newMemories?: MemoryItem[];
  pendingConfirmation?: TaskRecord | null;
  briefingUpdate?: DailyBriefingResponse;
  healthUpdate?: SystemHealthResponse;
}

export type ReminderActionType = 'ack' | 'snooze' | 'mute_today';

export interface ReminderEvent {
  id: string;
  category: 'sedentary' | 'water' | 'schedule' | 'sleep';
  title: string;
  message: string;
  createdAt: string;
  silent?: boolean;
}

export interface WsEventEnvelope<T = unknown> {
  type: 'telemetry' | 'assistant_state' | 'reminder' | 'task_progress' | 'subtitle';
  ts: string;
  payload: T;
}

export type DrawerModuleTab = 'memory' | 'news' | 'health' | 'sysadmin';

export type ReservedDrawerTab = 'modules' | 'memory' | 'settings' | null;
