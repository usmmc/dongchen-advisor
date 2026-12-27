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

export type VoiceDispatchScene = VoiceTtsScene | 'audition';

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

export interface VoiceDispatchItem {
  status: 'pending' | 'ready';
  text: string;
  audio_url: string | null;
  scene?: VoiceTtsScene;
  voice_id?: string;
  speed?: number;
  pitch?: number;
  hash?: string;
  clipped?: boolean;
  cached?: boolean;
  chars_used?: number;
  degraded?: boolean;
  fallback_text_only?: boolean;
  engine?: 'minimax' | 'pyttsx3' | 'text';
  reason?: string | null;
}

export interface VoiceDispatchResponse {
  job_id: string;
  seq?: number;
  source?: string;
  generation: number;
  scene: VoiceDispatchScene;
  priority: number;
  interrupt: boolean;
  muted: boolean;
  suppressed: boolean;
  reason: string | null;
  deduplicated: boolean;
  status: 'active' | 'queued' | 'suppressed' | 'cancelled' | 'completed';
  items: VoiceDispatchItem[];
  queue_depth: number;
  prefetch_inflight: number;
}

export interface VoiceTestResponse extends VoiceTtsResponse {
  ok: boolean;
  latency_ms: number;
  endpoint: string;
  model: string;
}

export interface VoiceDispatcherStats {
  dispatched: number;
  cancelled: number;
  cache_hits: number;
  cache_misses: number;
  degraded: number;
  dedup_skipped: number;
  suppressed: number;
}

export interface VoiceDispatcherSnapshot {
  muted: boolean;
  generation: number;
  active_job: VoiceDispatchResponse | null;
  queued_jobs: VoiceDispatchResponse[];
  recent_jobs: VoiceDispatchResponse[];
  queue_depth: number;
  prefetch_inflight: number;
  stats: VoiceDispatcherStats;
  tts: VoiceStatusResponse;
}

export interface VoiceDispatchWsEvent {
  event:
    | 'dispatched'
    | 'prefetch_ready'
    | 'activated'
    | 'completed'
    | 'cancelled'
    | 'suppressed'
    | 'mute_changed';
  job_id?: string;
  index?: number;
  item?: VoiceDispatchItem;
  items?: VoiceDispatchItem[];
  muted?: boolean;
  scene?: VoiceDispatchScene;
  priority?: number;
  interrupt?: boolean;
  queue_depth?: number;
}

export interface VoiceCacheStats {
  totalFiles: number;
  pinnedFiles: number;
  totalHits: number;
  savedChars: number;
  totalBytes: number;
  goldenCovered: number;
  goldenTotal: number;
  maxUnpinnedBytes: number;
  topPhrases: string[];
}

export interface VoiceWarmupResponse {
  total: number;
  already_cached: number;
  newly_cached: number;
  skipped: number;
  errors: number;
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
  cacheStats?: VoiceCacheStats;
  cacheDir: string;
  asrReady: boolean;
  asrModel: string;
  configured?: boolean;
  endpoint?: string;
  availableModels?: string[];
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

export interface AssociationTraceItem {
  type?: string;
  label?: string;
  from?: string;
  to?: string;
  reason?: string;
}

export interface WebSourceItem {
  title: string;
  url: string;
  domain?: string;
  snippet?: string;
  excerpt?: string;
  provider?: string;
}

export interface VisualRouteMode {
  name?: string;
  label?: string;
  detail?: string;
  time?: string;
  cost?: string;
}

export interface VisualTimelineItem {
  time: string;
  label: string;
  detail?: string;
}

export interface VisualComparisonItem {
  name: string;
  price?: string;
  score?: number | null;
  pro?: string;
  con?: string;
  url?: string;
}

export interface VisualMemoryNode {
  label: string;
  type?: string;
}

export type VisualSceneKind = 'route_map' | 'timeline' | 'weather_scene' | 'comparison' | 'constellation';
export type VisualSceneTheme = 'route' | 'weather' | 'timeline' | 'compare' | 'mind' | 'life';

export interface VisualScenePayload {
  kind: VisualSceneKind;
  theme: VisualSceneTheme;
  centralLabel?: string;
  origin?: string;
  destination?: string;
  modes?: VisualRouteMode[];
  waypoints?: string[];
  mapUrl?: string;
  city?: string;
  condition?: string;
  tempRange?: string;
  motif?: 'sun' | 'rain' | 'cloud' | 'wind' | 'night' | string;
  tip?: string;
  items?: Array<VisualTimelineItem | VisualComparisonItem>;
  memoryNodes?: VisualMemoryNode[];
  inferences?: AssociationTraceItem[];
  webNodes?: WebSourceItem[];
  takeaways?: string[];
  associations?: AssociationTraceItem[];
  web_sources?: WebSourceItem[];
  scenic_prompt?: string;
}

export interface WebSearchStatusResponse {
  enabled?: boolean;
  default_zero_key?: boolean;
  trafilatura_ready?: boolean;
  zero_key_available?: boolean;
  trafilatura_available?: boolean;
  bocha_configured?: boolean;
  searxng_configured?: boolean;
  providers?: string[];
}

export interface VisualImageGenerateResponse {
  ok: boolean;
  cached?: boolean;
  image_url?: string;
  model?: string;
  reason?: string;
}

export interface ChatMessage {
  visualScene?: VisualScenePayload | null;
  associations?: AssociationTraceItem[];
  webSources?: WebSourceItem[];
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
  visualScene?: VisualScenePayload | null;
  associations?: AssociationTraceItem[];
  webSources?: WebSourceItem[];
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

export interface MemoryUpdatedEvent {
  action?: string;
  count?: number;
  source?: string;
}

export interface WsEventEnvelope<T = unknown> {
  type:
    | 'telemetry'
    | 'assistant_state'
    | 'reminder'
    | 'task_progress'
    | 'subtitle'
    | 'voice_dispatch'
    | 'cloud_update'
    | 'cloud_push'
    | 'memory_updated'
    | 'memory_training_updated';
  ts: string;
  payload: T;
}

/* ===== 云端推送与 OTA 自动更新 ===== */

export interface CloudUpdateEvent {
  artifact_url?: string;
  apk_url?: string;
  id?: string;
  version: string;
  current_version?: string;
  has_update?: boolean;
  notes: string;
  pub_date?: string | null;
  manifest_url: string;
  mandatory?: boolean;
  received_at?: string;
}

export interface CloudPushEvent {
  id: string;
  title: string;
  message: string;
  speak?: boolean;
  category?: string;
  priority?: number;
  created_at: string;
}

export interface CloudStatusResponse {
  enabled: boolean;
  connected: boolean;
  server_url: string;
  manifest_url: string;
  current_version: string;
  last_event_at: string | null;
  last_error: string | null;
  latest_release: CloudUpdateEvent | null;
  recent_pushes: CloudPushEvent[];
}

export interface CloudUpdateCheckResponse {
  ok: boolean;
  has_update: boolean;
  current_version: string;
  latest_version: string | null;
  notes: string;
  pub_date: string | null;
  manifest_url: string;
  platform_url: string | null;
  signature_present: boolean;
  error: string | null;
}

export interface DesktopUpdateCheckResult {
  available: boolean;
  current_version: string;
  version: string | null;
  notes: string;
  date: string | null;
}

export interface DesktopUpdateProgress {
  stage: 'downloading' | 'installing' | 'restarting';
  downloaded?: number;
  total?: number | null;
  percent: number;
}

export type DrawerModuleTab = 'memory' | 'news' | 'health' | 'sysadmin';

export type ReservedDrawerTab = 'modules' | 'memory' | 'settings' | null;

/* ===== 阶段 4：完整可视化设置中心 & ICS 日历导入 ===== */

export interface AppCatalogEntry {
  id: string;
  label: string;
}

interface VisualSearchSettings {
  web_search_enabled?: boolean;
  visual_scene_enabled?: boolean;
  visual_ai_image_enabled?: boolean;
  bocha_api_key_configured?: boolean;
  bocha_api_key_hint?: string;
  searxng_url?: string;
  searxng_token_configured?: boolean;
  searxng_token_hint?: string;
  visual_image_api_url?: string;
  visual_image_model?: string;
  visual_image_api_key_configured?: boolean;
  visual_image_api_key_hint?: string;
}

export interface SettingsPayload extends VisualSearchSettings {
  beta_telemetry_enabled?: boolean;
  beta_tester_id?: string;
  beta_include_chat?: boolean;
  beta_include_logs?: boolean;
  city: string;
  nickname: string;
  tts_speed: number;
  tts_daily_limit: number;
  tts_monthly_limit: number;
  codex_daily_limit: number;
  dnd_start: string;
  dnd_end: string;
  sleep_at: string;
  sedentary_minutes: number;
  cooldown_minutes: number;
  sedentary_enabled: boolean;
  sleep_enabled: boolean;
  water_enabled: boolean;
  schedule_enabled: boolean;
  sysadmin_allowed_apps: string[];
  available_apps: AppCatalogEntry[];
  autostart_enabled: boolean;
  autostart_supported: boolean;
  minimax_api_key_configured: boolean;
  minimax_api_key_hint: string;
  minimax_group_id_configured: boolean;
  minimax_group_id_hint: string;
  minimax_tts_model: string;
  minimax_tts_url: string;
  minimax_chat_model: string;
  available_tts_models: string[];
  cloud_push_enabled: boolean;
  cloud_push_url: string;
  cloud_push_token_configured: boolean;
  cloud_push_token_hint: string;
  update_manifest_url: string;
  app_version: string;
  data_dir: string;
  available_cities: string[];
  /* v0.3.0 三槽位外接记忆模型与主动预判配置 */
  memory_embed_url?: string;
  memory_embed_model?: string;
  memory_embed_api_key_configured?: boolean;
  memory_embed_api_key_hint?: string;
  memory_fast_url?: string;
  memory_fast_model?: string;
  memory_fast_api_key_configured?: boolean;
  memory_fast_api_key_hint?: string;
  memory_deep_url?: string;
  memory_deep_model?: string;
  memory_deep_api_key_configured?: boolean;
  memory_deep_api_key_hint?: string;
  proactive_willingness_threshold?: number;
  sleep_consolidate_time?: string;
  tts_warmup_on_boot?: boolean;
  proactive_voice_enabled?: boolean;
  /* v0.5.0 全自动高强度记忆训练 & 全息声学配置 */
  memory_auto_train?: boolean;
  memory_train_intensity?: 'high' | 'balanced' | 'eco';
  memory_train_interval_min?: number;
  sfx_enabled?: boolean;
  sfx_volume?: number;
  sfx_theme?: 'tassel_holo' | 'crystal_minimal' | 'alerts_only' | 'off';
}

export type SettingsPatchPayload = Partial<
  Pick<
    SettingsPayload,
    | 'beta_telemetry_enabled'
    | 'beta_tester_id'
    | 'beta_include_chat'
    | 'beta_include_logs'
    | 'city'
    | 'nickname'
    | 'tts_speed'
    | 'tts_daily_limit'
    | 'tts_monthly_limit'
    | 'codex_daily_limit'
    | 'dnd_start'
    | 'dnd_end'
    | 'sleep_at'
    | 'sedentary_minutes'
    | 'cooldown_minutes'
    | 'sedentary_enabled'
    | 'sleep_enabled'
    | 'water_enabled'
    | 'schedule_enabled'
    | 'sysadmin_allowed_apps'
    | 'autostart_enabled'
    | 'minimax_tts_model'
    | 'minimax_tts_url'
    | 'minimax_chat_model'
    | 'cloud_push_enabled'
    | 'cloud_push_url'
    | 'update_manifest_url'
    | 'memory_embed_url'
    | 'memory_embed_model'
    | 'memory_fast_url'
    | 'memory_fast_model'
    | 'memory_deep_url'
    | 'memory_deep_model'
    | 'proactive_willingness_threshold'
    | 'sleep_consolidate_time'
    | 'tts_warmup_on_boot'
    | 'proactive_voice_enabled'
    | 'memory_auto_train'
    | 'memory_train_intensity'
    | 'memory_train_interval_min'
    | 'sfx_enabled'
    | 'sfx_volume'
    | 'sfx_theme'
  >
> & VisualSearchSettings & {
  bocha_api_key?: string;
  clear_bocha_api_key?: boolean;
  searxng_token?: string;
  clear_searxng_token?: boolean;
  visual_image_api_key?: string;
  clear_visual_image_api_key?: boolean;
  minimax_api_key?: string;
  clear_minimax_api_key?: boolean;
  minimax_group_id?: string;
  cloud_push_token?: string;
  clear_cloud_push_token?: boolean;
  memory_embed_api_key?: string;
  clear_memory_embed_api_key?: boolean;
  memory_fast_api_key?: string;
  clear_memory_fast_api_key?: boolean;
  memory_deep_api_key?: string;
  clear_memory_deep_api_key?: boolean;
};

/* ===== v0.3.0 神经时态认知记忆森林 & 主动预判雷达 ===== */

export interface MemoryTreeNode {
  id: string;
  name: string;
  domain: string;
  parent_id: string | null;
  weight: number;
  tree_version: number;
  neuron_count: number;
  updated_at: string;
}

export interface MemoryNeuronItem {
  id: string;
  tree_id: string;
  kind: 'anchor' | 'episode' | 'fact' | 'procedure' | string;
  content: string;
  tags: string[];
  importance: number;
  state: 'ACTIVE' | 'DORMANT' | 'DELETED' | string;
  valid_from: string;
  valid_until: string | null;
  superseded_by: string | null;
  pinned: boolean;
  recall_count: number;
  activation: number;
}

export interface DormantNeuronItem {
  id: string;
  tree_id?: string;
  content: string;
  valid_from?: string;
  valid_until?: string | null;
  wakeup_reason?: string;
  superseded_by_content: string | null;
}

export interface MemoryFiberItem {
  id: string;
  src_id: string;
  dst_id: string;
  fiber_type: string;
  relation: string;
  weight: number;
  inhibition: number;
}

export interface ProactiveAnticipationItem {
  id: string;
  tree_id?: string;
  title: string;
  spoken_prompt: string;
  trigger_type?: string;
  willingness: number;
  should_speak: boolean;
  should_surface: boolean;
}

export interface HabitPatternItem {
  id: string;
  domain: string;
  pattern_key: string;
  accept_count: number;
  dismiss_count: number;
  interruption_cost: number;
  confidence: number;
  updated_at: string;
}

export interface MemoryModelSlotStatus {
  configured: boolean;
  provider: string | null;
  model: string;
  api_key_hint: string;
}

export interface MemoryForestResponse {
  trees: MemoryTreeNode[];
  summary: {
    active_neurons: number;
    dormant_neurons: number;
    total_fibers: number;
    primed_capsules: number;
    pending_triggers: number;
    habit_patterns: number;
  };
  neurons: MemoryNeuronItem[];
  dormant_neurons: DormantNeuronItem[];
  fibers: MemoryFiberItem[];
  anticipations: ProactiveAnticipationItem[];
  habits: HabitPatternItem[];
  model_router: Record<'embed' | 'fast' | 'deep', MemoryModelSlotStatus>;
}

export interface MemoryRecallResponse {
  active_memories: Array<{
    id: string;
    category: string;
    content: string;
    tags: string[];
    importance: number;
    similarity?: number;
  }>;
  dormant_chain: DormantNeuronItem[];
  primed_hit: boolean;
  intent: string;
  steering_trace: Array<{
    from_id: string;
    to_id: string;
    hop: number;
    flow: number;
    align: number;
    pruned: boolean;
    reason: string;
  }>;
  activated_fibers: Array<{
    id: string;
    src_id: string;
    dst_id: string;
    type: string;
    relation: string;
  }>;
  latency_ms: number;
}

export interface SleepConsolidationResponse {
  backfilled: number;
  decayed: number;
  split_trees: string[];
  habits_updated: number;
  anticipations_created: number;
  used_deep_model: boolean;
  completed_at: string;
}

export interface IcsImportResponse {
  imported: number;
  skipped: number;
  reminders: ReminderRule[];
}

/* ===== v0.5.0 全自动高强度记忆训练与问题自检 ===== */

export interface MemoryTrainingMetrics {
  recall_at_5?: number;
  mrr?: number;
  implicit_slot_acc?: number;
  taboo_safety_rate?: number;
  dormant_wakeup_acc?: number;
  composite_score?: number;
  live_probe_pass_rate?: number;
  live_blind_spots?: number;
  total_cases?: number;
}

export interface MemoryDiagnosticIssue {
  id: string;
  run_id?: string | null;
  issue_type: string;
  severity: 'high' | 'medium' | 'low' | string;
  neuron_ids?: string[];
  description: string;
  root_cause?: string | null;
  fix_action?: string | null;
  status: 'open' | 'fixed' | 'resolved' | string;
  created_at: string;
  resolved_at?: string | null;
}

export interface MemoryTrainingRunRecord {
  id: string;
  mode: string;
  status: string;
  issues_found: number;
  issues_fixed: number;
  episodes_used: number;
  epochs: number;
  before_metrics?: MemoryTrainingMetrics | null;
  after_metrics?: MemoryTrainingMetrics | null;
  promoted: boolean;
  weight_version?: number | null;
  rolled_back_from?: number | null;
  summary?: string | null;
  started_at: string;
  completed_at?: string | null;
}

export interface MemoryTrainingStatusResponse {
  auto_train_enabled: boolean;
  intensity: 'high' | 'balanced' | 'eco' | string;
  interval_min: number;
  active_weight_version: number;
  active_weights?: Record<string, number>;
  pruning_threshold?: number;
  hop2_decay?: number;
  latest_metrics?: MemoryTrainingMetrics | null;
  issue_counts?: Record<string, number>;
  total_issues_found?: number;
  total_issues_fixed?: number;
  recent_issues: MemoryDiagnosticIssue[];
  recent_runs: MemoryTrainingRunRecord[];
  episodes_total?: number;
}

export interface BetaTelemetryStatus {
  enabled: boolean;
  tester_id: string;
  include_chat: boolean;
  include_logs: boolean;
  cloud_configured: boolean;
  cloud_endpoint: string;
  last_submitted_at: string | null;
  last_submission_id: string | null;
  last_error: string | null;
  counts: Record<'recall_episodes' | 'training_runs' | 'diagnostic_issues' | 'learned_weights' | 'dialogue_samples' | 'log_lines', number>;
}
export interface BetaTelemetrySubmitResponse {
  ok: boolean;
  submission_id: string | null;
  received_at: string | null;
  endpoint: string;
  bytes_sent: number;
  counts: Record<string, number>;
  error: string | null;
}
