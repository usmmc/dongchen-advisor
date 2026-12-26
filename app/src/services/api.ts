import {
  buildMockChatReply,
  createMockBriefing,
  createMockHealth,
  createMockHealthSummary,
  createMockMemories,
  createMockNewsFeed,
  createMockNewsSubscriptions,
  createMockProfile,
  createMockRemindersList,
  createMockSettings,
  createMockSysAdminApps,
  createMockSysAdminJobs,
  createMockTasksList
} from '../mock/demoData';
import type {
  ChatCardItem,
  ChatResponse,
  CloudPushEvent,
  CloudStatusResponse,
  CloudUpdateCheckResponse,
  CostSummaryResponse,
  DailyBriefingResponse,
  FileApplyResponse,
  FilePreviewResponse,
  FileRollbackResponse,
  HealthCheckinRecord,
  HealthDaySummary,
  HealthKind,
  HealthSummaryResponse,
  IcsImportResponse,
  LifeRecommendCard,
  LifeRecommendResponse,
  MemoryCategory,
  MemoryExportPayload,
  MemoryForestResponse,
  MemoryItem,
  MemoryRecallResponse,
  NewsFeedItem,
  NewsFeedResponse,
  NewsSubscription,
  NewsTopicType,
  ReminderActionType,
  ReminderRule,
  RichChatCard,
  SettingsPatchPayload,
  SettingsPayload,
  ShoppingAdviseResponse,
  SleepConsolidationResponse,
  SysAdminAppsResponse,
  SysAdminJob,
  SystemHealthResponse,
  TaskCreateResponse,
  TaskRecord,
  TaskTool,
  UserProfile,
  VoiceAsrError,
  VoiceAsrSuccess,
  VoiceCacheStats,
  VoiceDispatcherSnapshot,
  VoiceDispatchResponse,
  VoiceDispatchScene,
  VoiceStatusResponse,
  VoiceTestResponse,
  VoiceTtsResponse,
  VoiceTtsScene,
  VoiceWarmupResponse
} from '../types/dongchen';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, '') || 'http://127.0.0.1:18765';
export const WS_EVENTS_URL =
  import.meta.env.VITE_WS_EVENTS_URL || 'ws://127.0.0.1:18765/ws/events';

export function isDemoMode(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

export function resolveAudioUrl(path: string | null): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, init);
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as {
        detail?: string | Array<{ msg?: string }>;
        message?: string;
      };
      if (typeof errBody.detail === 'string') {
        detail = errBody.detail;
      } else if (Array.isArray(errBody.detail) && errBody.detail[0]?.msg) {
        detail = errBody.detail[0].msg;
      } else if (typeof errBody.message === 'string') {
        detail = errBody.message;
      }
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

/* ===== 基础系统、简报、语音与成本 ===== */

export async function fetchSystemHealth(): Promise<SystemHealthResponse> {
  if (isDemoMode()) {
    await sleep(140);
    return createMockHealth();
  }
  return fetchJson<SystemHealthResponse>('/api/system/health');
}

export async function fetchTodayBriefing(): Promise<DailyBriefingResponse> {
  if (isDemoMode()) {
    await sleep(160);
    return createMockBriefing();
  }
  return fetchJson<DailyBriefingResponse>('/api/briefing/today');
}

export async function fetchVoiceStatus(): Promise<VoiceStatusResponse> {
  if (isDemoMode()) {
    return {
      ttsReady: false,
      ttsLabel: '演示模式（字幕模拟）',
      provider: 'demo',
      voiceId: 'male-qn-jingying',
      speed: 1.0,
      pitch: 0,
      model: 'speech-02-hd',
      cachedAudio: 0,
      cacheDir: 'data/voice_cache',
      asrReady: false,
      asrModel: 'small'
    };
  }
  return fetchJson<VoiceStatusResponse>('/api/voice/status');
}

export async function fetchCostSummary(): Promise<CostSummaryResponse> {
  if (isDemoMode()) {
    return {
      today: { tts: 0, codex: 0, agy: 0, mcode: 0, cli: 0 },
      month: { tts: 0, codex: 0, agy: 0, mcode: 0, cli: 0 },
      limits: { ttsDaily: 3000, ttsMonthly: 90000, codexDaily: 5 },
      warning: false
    };
  }
  return fetchJson<CostSummaryResponse>('/api/cost/summary');
}

export async function requestVoiceTts(
  text: string,
  scene: VoiceTtsScene = 'chat',
  allowCache = true
): Promise<VoiceTtsResponse> {
  if (isDemoMode()) {
    return {
      text,
      scene,
      voice_id: 'male-qn-jingying',
      speed: 1.0,
      pitch: 0,
      hash: 'demo',
      clipped: false,
      audio_url: null,
      cached: false,
      chars_used: 0,
      degraded: true,
      fallback_text_only: true,
      engine: 'text',
      reason: '当前处于演示模式（?demo=1），使用字幕模拟播报。'
    };
  }
  return fetchJson<VoiceTtsResponse>('/api/voice/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, scene, allow_cache: allowCache })
  });
}

/* ===== MiniMax 语音调度中心 API ===== */

let demoVoiceMuted = false;

export async function dispatchVoice(payload: {
  lines: string | string[];
  scene?: VoiceDispatchScene;
  priority?: number;
  interrupt?: boolean;
  allow_cache?: boolean;
  respect_dnd?: boolean;
  source?: string;
}): Promise<VoiceDispatchResponse> {
  const list = (Array.isArray(payload.lines) ? payload.lines : [payload.lines])
    .map((x) => x.trim())
    .filter(Boolean);
  const scene = payload.scene ?? 'chat';

  if (isDemoMode()) {
    return {
      job_id: `demo-voice-${Date.now()}`,
      generation: 1,
      scene,
      priority: payload.priority ?? (scene === 'chat' ? 90 : 40),
      interrupt: payload.interrupt ?? scene === 'chat',
      muted: demoVoiceMuted,
      suppressed: demoVoiceMuted,
      reason: demoVoiceMuted ? 'muted' : null,
      deduplicated: false,
      status: demoVoiceMuted ? 'suppressed' : 'active',
      items: list.map((line) => ({
        status: 'ready',
        text: line,
        audio_url: null,
        voice_id: 'male-qn-jingying',
        speed: 1.0,
        pitch: 0,
        degraded: true,
        fallback_text_only: true,
        engine: 'text',
        reason: '演示模式（?demo=1）字幕模拟播报'
      })),
      queue_depth: 0,
      prefetch_inflight: 0
    };
  }

  return fetchJson<VoiceDispatchResponse>('/api/voice/dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      lines: list,
      scene,
      priority: payload.priority,
      interrupt: payload.interrupt,
      allow_cache: payload.allow_cache ?? true,
      respect_dnd: payload.respect_dnd ?? false,
      source: payload.source ?? 'frontend'
    })
  });
}

export async function completeVoiceJob(
  jobId: string
): Promise<{ active_job_id: string | null; queue_depth: number }> {
  if (isDemoMode()) {
    return { active_job_id: null, queue_depth: 0 };
  }
  return fetchJson<{ active_job_id: string | null; queue_depth: number }>(
    `/api/voice/dispatch/${encodeURIComponent(jobId)}/complete`,
    { method: 'POST' }
  );
}

export async function cancelVoiceJobs(payload?: {
  job_id?: string;
  scene?: VoiceDispatchScene;
}): Promise<{ cancelled_count: number; active_job_id: string | null; queue_depth: number }> {
  if (isDemoMode()) {
    return { cancelled_count: 0, active_job_id: null, queue_depth: 0 };
  }
  return fetchJson<{
    cancelled_count: number;
    active_job_id: string | null;
    queue_depth: number;
  }>('/api/voice/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? {})
  });
}

export async function setVoiceMuted(muted: boolean): Promise<{ muted: boolean }> {
  if (isDemoMode()) {
    demoVoiceMuted = muted;
    return { muted };
  }
  return fetchJson<{ muted: boolean }>('/api/voice/mute', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ muted })
  });
}

export async function testVoiceConnection(
  text = '先生，东辰语音通道已就绪。'
): Promise<VoiceTestResponse> {
  if (isDemoMode()) {
    await sleep(220);
    return {
      ok: false,
      latency_ms: 180,
      endpoint: 'https://api.minimaxi.com/v1/t2a_v2',
      model: 'speech-02-hd',
      text,
      scene: 'greeting',
      voice_id: 'male-qn-jingying',
      speed: 1.0,
      pitch: 0,
      hash: 'demo',
      clipped: false,
      audio_url: null,
      cached: false,
      chars_used: 0,
      degraded: true,
      fallback_text_only: true,
      engine: 'text',
      reason: '当前处于演示模式（?demo=1），请在桌面程序或本地后端接入 MiniMax API Key。'
    };
  }
  return fetchJson<VoiceTestResponse>('/api/voice/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text })
  });
}

export async function fetchVoiceDispatcher(): Promise<VoiceDispatcherSnapshot> {
  if (isDemoMode()) {
    return {
      muted: demoVoiceMuted,
      generation: 1,
      active_job: null,
      queued_jobs: [],
      recent_jobs: [],
      queue_depth: 0,
      prefetch_inflight: 0,
      stats: {
        dispatched: 0,
        cancelled: 0,
        cache_hits: 0,
        cache_misses: 0,
        degraded: 0,
        dedup_skipped: 0,
        suppressed: 0
      },
      tts: await fetchVoiceStatus()
    };
  }
  return fetchJson<VoiceDispatcherSnapshot>('/api/voice/dispatcher');
}

export type AsrUploadResult =
  | { ok: true; data: VoiceAsrSuccess }
  | { ok: false; error: VoiceAsrError; status: number };

export async function uploadVoiceAsr(
  blob: Blob,
  filename = 'recording.webm'
): Promise<AsrUploadResult> {
  if (isDemoMode()) {
    await sleep(360);
    return {
      ok: true,
      data: {
        text: '汇报今日简报',
        duration_ms: 1500,
        model: 'demo',
        language: 'zh'
      }
    };
  }

  const form = new FormData();
  form.append('audio', blob, filename);

  const res = await fetch(`${API_BASE_URL}/api/voice/asr`, {
    method: 'POST',
    body: form
  });

  if (res.ok) {
    const data = (await res.json()) as VoiceAsrSuccess;
    return { ok: true, data };
  }

  let error: VoiceAsrError = {
    code: 'asr_failed',
    message: `语音识别服务返回异常（HTTP ${res.status}），可以直接打字告诉东辰。`,
    hint: '请确认后端服务已启动并正常运行。'
  };
  try {
    const body = (await res.json()) as Partial<VoiceAsrError> & { detail?: string };
    error = {
      code: body.code || 'asr_failed',
      message: body.message || body.detail || error.message,
      hint: body.hint ?? null
    };
  } catch {
    // keep default error
  }
  return { ok: false, error, status: res.status };
}

/* ===== 提醒 CRUD ===== */

export async function fetchReminders(): Promise<ReminderRule[]> {
  if (isDemoMode()) return createMockRemindersList();
  return fetchJson<ReminderRule[]>('/api/reminders');
}

export async function createReminder(payload: {
  title: string;
  at: string;
  repeat?: 'once' | 'daily' | 'weekly';
  category?: 'schedule' | 'water';
  enabled?: boolean;
}): Promise<ReminderRule> {
  return fetchJson<ReminderRule>('/api/reminders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: payload.title,
      at: payload.at,
      repeat: payload.repeat ?? 'once',
      category: payload.category ?? 'schedule',
      enabled: payload.enabled ?? true
    })
  });
}

export async function updateReminder(
  id: string,
  changes: Partial<Pick<ReminderRule, 'title' | 'at' | 'repeat' | 'category' | 'enabled'>>
): Promise<ReminderRule> {
  return fetchJson<ReminderRule>(`/api/reminders/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  });
}

export async function deleteReminder(id: string): Promise<void> {
  await fetchJson<void>(`/api/reminders/${encodeURIComponent(id)}`, {
    method: 'DELETE'
  });
}

export async function sendReminderAction(
  reminderId: string,
  action: ReminderActionType
): Promise<{ ok: boolean; reminderId: string; action: ReminderActionType }> {
  if (isDemoMode()) {
    await sleep(120);
    return { ok: true, reminderId, action };
  }
  return fetchJson<{ ok: boolean; reminderId: string; action: ReminderActionType }>(
    `/api/reminders/${encodeURIComponent(reminderId)}/action`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action })
    }
  );
}

/* ===== 阶段 3：用户画像与长期记忆 ===== */

let demoProfileCache: UserProfile | null = null;
let demoMemoriesCache: MemoryItem[] | null = null;
let demoNextMemId = 100;
let demoHealthCache: HealthSummaryResponse | null = null;
let demoNextHealthId = 1000;
let demoNewsSubsCache: NewsSubscription[] | null = null;
let demoNextSubId = 100;

export async function fetchProfile(): Promise<UserProfile> {
  if (isDemoMode()) {
    if (!demoProfileCache) demoProfileCache = createMockProfile();
    return { ...demoProfileCache };
  }
  return fetchJson<UserProfile>('/api/profile');
}

export async function updateProfile(
  changes: Partial<UserProfile>
): Promise<UserProfile> {
  if (isDemoMode()) {
    if (!demoProfileCache) demoProfileCache = createMockProfile();
    demoProfileCache = { ...demoProfileCache, ...changes };
    return { ...demoProfileCache };
  }
  return fetchJson<UserProfile>('/api/profile', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  });
}

export async function fetchMemories(params?: {
  category?: MemoryCategory | '';
  q?: string;
}): Promise<MemoryItem[]> {
  if (isDemoMode()) {
    if (!demoMemoriesCache) demoMemoriesCache = createMockMemories();
    let list = [...demoMemoriesCache];
    if (params?.category) list = list.filter((m) => m.category === params.category);
    if (params?.q?.trim()) {
      const needle = params.q.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.content.toLowerCase().includes(needle) ||
          m.tags.some((t) => t.toLowerCase().includes(needle))
      );
    }
    return list;
  }
  const qs = new URLSearchParams();
  if (params?.category) qs.set('category', params.category);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return fetchJson<MemoryItem[]>(`/api/memories${suffix}`);
}

export async function createMemory(payload: {
  category: MemoryCategory;
  content: string;
  tags?: string[];
  importance?: number;
  source?: string;
}): Promise<MemoryItem> {
  if (isDemoMode()) {
    if (!demoMemoriesCache) demoMemoriesCache = createMockMemories();
    const now = new Date().toISOString();
    const item: MemoryItem = {
      id: ++demoNextMemId,
      category: payload.category,
      content: payload.content,
      tags: payload.tags ?? [],
      importance: payload.importance ?? 3,
      source: payload.source ?? 'manual',
      created_at: now,
      updated_at: now
    };
    demoMemoriesCache = [item, ...demoMemoriesCache];
    return item;
  }
  return fetchJson<MemoryItem>('/api/memories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: payload.category,
      content: payload.content,
      tags: payload.tags ?? [],
      importance: payload.importance ?? 3,
      source: payload.source ?? 'manual'
    })
  });
}

export async function updateMemory(
  id: number,
  changes: Partial<Pick<MemoryItem, 'category' | 'content' | 'tags' | 'importance'>>
): Promise<MemoryItem> {
  if (isDemoMode()) {
    if (!demoMemoriesCache) demoMemoriesCache = createMockMemories();
    const now = new Date().toISOString();
    demoMemoriesCache = demoMemoriesCache.map((m) =>
      m.id === id ? { ...m, ...changes, updated_at: now } : m
    );
    const updated = demoMemoriesCache.find((m) => m.id === id);
    if (!updated) throw new Error('记忆不存在');
    return updated;
  }
  return fetchJson<MemoryItem>(`/api/memories/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  });
}

export async function deleteMemory(id: number): Promise<void> {
  if (isDemoMode()) {
    if (!demoMemoriesCache) demoMemoriesCache = createMockMemories();
    demoMemoriesCache = demoMemoriesCache.filter((m) => m.id !== id);
    return;
  }
  await fetchJson<void>(`/api/memories/${id}`, { method: 'DELETE' });
}

export async function clearAllMemories(): Promise<void> {
  if (isDemoMode()) {
    demoMemoriesCache = [];
    return;
  }
  await fetchJson<void>('/api/memories?confirm=true', { method: 'DELETE' });
}

export async function exportMemories(): Promise<MemoryExportPayload> {
  if (isDemoMode()) {
    return {
      profile: await fetchProfile(),
      memories: await fetchMemories()
    };
  }
  return fetchJson<MemoryExportPayload>('/api/memories/export');
}

/* ===== 阶段 3：生活顾问 & 消费顾问 ===== */

export async function requestLifeRecommend(payload: {
  query: string;
  city?: string;
  budget?: number;
  category?: 'food' | 'play' | 'route';
}): Promise<LifeRecommendResponse> {
  return fetchJson<LifeRecommendResponse>('/api/modules/life/recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export async function requestShoppingAdvise(payload: {
  query: string;
  budget?: number;
  scene?: 'goods' | 'hotel' | 'ticket' | 'dining';
}): Promise<ShoppingAdviseResponse> {
  return fetchJson<ShoppingAdviseResponse>('/api/modules/shopping/advise', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

/* ===== 阶段 3：资讯订阅与资讯流 ===== */

export async function fetchNewsSubscriptions(): Promise<NewsSubscription[]> {
  if (isDemoMode()) {
    if (!demoNewsSubsCache) demoNewsSubsCache = createMockNewsSubscriptions();
    return [...demoNewsSubsCache];
  }
  return fetchJson<NewsSubscription[]>('/api/modules/news/subscriptions');
}

export async function addNewsSubscription(payload: {
  topic_type: NewsTopicType;
  name: string;
  source_url: string;
  keywords: string[];
  enabled?: boolean;
}): Promise<NewsSubscription> {
  if (isDemoMode()) {
    if (!demoNewsSubsCache) demoNewsSubsCache = createMockNewsSubscriptions();
    const created: NewsSubscription = {
      id: ++demoNextSubId,
      topic_type: payload.topic_type,
      name: payload.name,
      source_url: payload.source_url,
      keywords: payload.keywords,
      enabled: payload.enabled ?? true
    };
    demoNewsSubsCache = [...demoNewsSubsCache, created];
    return created;
  }
  return fetchJson<NewsSubscription>('/api/modules/news/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      enabled: payload.enabled ?? true
    })
  });
}

export async function updateNewsSubscription(
  id: number,
  changes: Partial<Pick<NewsSubscription, 'topic_type' | 'name' | 'source_url' | 'keywords' | 'enabled'>>
): Promise<NewsSubscription> {
  if (isDemoMode()) {
    if (!demoNewsSubsCache) demoNewsSubsCache = createMockNewsSubscriptions();
    demoNewsSubsCache = demoNewsSubsCache.map((s) =>
      s.id === id ? { ...s, ...changes } : s
    );
    const updated = demoNewsSubsCache.find((s) => s.id === id);
    if (!updated) throw new Error('订阅不存在');
    return updated;
  }
  return fetchJson<NewsSubscription>(`/api/modules/news/subscriptions/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(changes)
  });
}

export async function deleteNewsSubscription(id: number): Promise<void> {
  if (isDemoMode()) {
    if (!demoNewsSubsCache) demoNewsSubsCache = createMockNewsSubscriptions();
    demoNewsSubsCache = demoNewsSubsCache.filter((s) => s.id !== id);
    return;
  }
  await fetchJson<void>(`/api/modules/news/subscriptions/${id}`, {
    method: 'DELETE'
  });
}

export async function fetchNewsFeed(refresh = false): Promise<NewsFeedResponse> {
  if (isDemoMode()) {
    if (refresh) await sleep(220);
    return createMockNewsFeed();
  }
  return fetchJson<NewsFeedResponse>(
    `/api/modules/news/feed?refresh=${refresh ? 'true' : 'false'}`
  );
}

/* ===== 阶段 3：健康打卡 ===== */

export async function fetchHealthSummary(days = 7): Promise<HealthSummaryResponse> {
  if (isDemoMode()) {
    if (!demoHealthCache || demoHealthCache.days !== days) {
      demoHealthCache = createMockHealthSummary(days);
    }
    return {
      ...demoHealthCache,
      today: { ...demoHealthCache.today },
      daily: demoHealthCache.daily.map((d) => ({ ...d }))
    };
  }
  return fetchJson<HealthSummaryResponse>(`/api/modules/health/summary?days=${days}`);
}

export async function createHealthCheckin(payload: {
  kind: HealthKind;
  value?: number;
  date?: string;
}): Promise<HealthCheckinRecord> {
  if (isDemoMode()) {
    if (!demoHealthCache) demoHealthCache = createMockHealthSummary(7);
    const amount = payload.value ?? 1;
    const record: HealthCheckinRecord = {
      id: ++demoNextHealthId,
      kind: payload.kind,
      value: amount,
      created_at: `${payload.date || demoHealthCache.today.date}T${new Date()
        .toTimeString()
        .slice(0, 8)}`
    };
    if (payload.kind === 'water') demoHealthCache.today.water += amount;
    if (payload.kind === 'exercise') demoHealthCache.today.exercise += amount;
    if (payload.kind === 'stretch') demoHealthCache.today.stretch += amount;
    if (payload.kind === 'sleep') demoHealthCache.today.sleep.push(record);
    return record;
  }
  return fetchJson<HealthCheckinRecord>('/api/modules/health/checkin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export async function deleteHealthCheckin(id: number): Promise<void> {
  if (isDemoMode()) return;
  await fetchJson<void>(`/api/modules/health/checkin/${id}`, {
    method: 'DELETE'
  });
}

/* ===== 阶段 3：受控办事任务路由 ===== */

export async function createTask(payload: {
  task: string;
  tool?: TaskTool;
}): Promise<TaskCreateResponse> {
  return fetchJson<TaskCreateResponse>('/api/modules/tasks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task: payload.task,
      tool: payload.tool ?? 'codex'
    })
  });
}

export async function fetchTasks(): Promise<TaskRecord[]> {
  if (isDemoMode()) return createMockTasksList();
  return fetchJson<TaskRecord[]>('/api/modules/tasks');
}

export async function confirmTask(
  taskId: string,
  confirmed: boolean
): Promise<TaskRecord> {
  return fetchJson<TaskRecord>(
    `/api/modules/tasks/${encodeURIComponent(taskId)}/confirm`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed })
    }
  );
}

export async function cancelTask(taskId: string): Promise<TaskRecord> {
  return fetchJson<TaskRecord>(
    `/api/modules/tasks/${encodeURIComponent(taskId)}/cancel`,
    {
      method: 'POST'
    }
  );
}

/* ===== 阶段 3：系统管家 ===== */

export async function fetchSysAdminApps(): Promise<SysAdminAppsResponse> {
  if (isDemoMode()) return createMockSysAdminApps();
  return fetchJson<SysAdminAppsResponse>('/api/modules/sysadmin/apps');
}

export async function runSysAdminAppAction(payload: {
  name: string;
  action: 'start' | 'stop';
  confirmed?: boolean;
}): Promise<{ ok: boolean; action: string; name: string; count?: number }> {
  return fetchJson<{ ok: boolean; action: string; name: string; count?: number }>(
    '/api/modules/sysadmin/apps/action',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: payload.name,
        action: payload.action,
        confirmed: payload.confirmed ?? false
      })
    }
  );
}

export async function previewSysAdminFiles(
  directory: string
): Promise<FilePreviewResponse> {
  return fetchJson<FilePreviewResponse>('/api/modules/sysadmin/files/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ directory })
  });
}

export async function applySysAdminFiles(
  planId: string,
  confirmed: boolean
): Promise<FileApplyResponse> {
  return fetchJson<FileApplyResponse>('/api/modules/sysadmin/files/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan_id: planId, confirmed })
  });
}

export async function rollbackSysAdminFiles(
  planId: string
): Promise<FileRollbackResponse> {
  return fetchJson<FileRollbackResponse>(
    `/api/modules/sysadmin/files/rollback/${encodeURIComponent(planId)}`,
    {
      method: 'POST'
    }
  );
}

export async function fetchSysAdminJobs(): Promise<SysAdminJob[]> {
  if (isDemoMode()) return createMockSysAdminJobs();
  return fetchJson<SysAdminJob[]>('/api/modules/sysadmin/jobs');
}

/* ===== 阶段 4：完整设置中心 & ICS 日历导入 ===== */

let demoSettingsCache: SettingsPayload | null = null;

export async function fetchSettings(): Promise<SettingsPayload> {
  if (isDemoMode()) {
    if (!demoSettingsCache) demoSettingsCache = createMockSettings();
    return {
      ...demoSettingsCache,
      sysadmin_allowed_apps: [...demoSettingsCache.sysadmin_allowed_apps],
      available_apps: [...demoSettingsCache.available_apps],
      available_cities: [...demoSettingsCache.available_cities]
    };
  }
  return fetchJson<SettingsPayload>('/api/settings');
}

export async function updateSettings(
  patch: SettingsPatchPayload
): Promise<SettingsPayload> {
  if (isDemoMode()) {
    if (!demoSettingsCache) demoSettingsCache = createMockSettings();
    const {
      minimax_api_key,
      clear_minimax_api_key,
      minimax_group_id,
      cloud_push_token,
      clear_cloud_push_token,
      ...rest
    } = patch;
    demoSettingsCache = { ...demoSettingsCache, ...rest };
    if (clear_minimax_api_key) {
      demoSettingsCache.minimax_api_key_configured = false;
      demoSettingsCache.minimax_api_key_hint = '';
    } else if (minimax_api_key && minimax_api_key.trim()) {
      const k = minimax_api_key.trim();
      demoSettingsCache.minimax_api_key_configured = true;
      demoSettingsCache.minimax_api_key_hint =
        k.length <= 8 ? '****' : `${k.slice(0, 4)}****${k.slice(-4)}`;
    }
    if (typeof minimax_group_id === 'string') {
      const g = minimax_group_id.trim();
      demoSettingsCache.minimax_group_id_configured = Boolean(g);
      demoSettingsCache.minimax_group_id_hint = !g
        ? ''
        : g.length <= 8
          ? '****'
          : `${g.slice(0, 4)}****${g.slice(-4)}`;
    }
    if (clear_cloud_push_token) {
      demoSettingsCache.cloud_push_token_configured = false;
      demoSettingsCache.cloud_push_token_hint = '';
    } else if (cloud_push_token && cloud_push_token.trim()) {
      const t = cloud_push_token.trim();
      demoSettingsCache.cloud_push_token_configured = true;
      demoSettingsCache.cloud_push_token_hint =
        t.length <= 8 ? '****' : `${t.slice(0, 4)}****${t.slice(-4)}`;
    }
    return fetchSettings();
  }
  return fetchJson<SettingsPayload>('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
}

export async function importRemindersIcs(
  icsText: string
): Promise<IcsImportResponse> {
  if (isDemoMode()) {
    const matches = icsText.match(/SUMMARY:([^\r\n]+)/g) ?? [];
    const now = new Date(Date.now() + 3600_000).toISOString();
    const reminders: ReminderRule[] = matches.slice(0, 8).map((line, i) => ({
      id: `demo-ics-${Date.now()}-${i}`,
      title: line.replace(/^SUMMARY:/, '').trim() || '日历日程',
      at: now,
      repeat: 'once',
      category: 'schedule',
      enabled: true,
      nextAt: now,
      snoozeAt: null,
      mutedOn: null
    }));
    return { imported: reminders.length, skipped: 0, reminders };
  }
  return fetchJson<IcsImportResponse>('/api/reminders/import-ics', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ics_text: icsText })
  });
}

/* ===== 云端推送与 OTA 自动更新 ===== */

export async function fetchCloudStatus(): Promise<CloudStatusResponse> {
  if (isDemoMode()) {
    return {
      enabled: true,
      connected: false,
      server_url: '',
      manifest_url: '',
      current_version: '0.2.0',
      last_event_at: null,
      last_error: null,
      latest_release: null,
      recent_pushes: []
    };
  }
  return fetchJson<CloudStatusResponse>('/api/cloud/status');
}

export async function checkCloudUpdate(
  manifestUrl?: string
): Promise<CloudUpdateCheckResponse> {
  if (isDemoMode()) {
    return {
      ok: true,
      has_update: false,
      current_version: '0.2.0',
      latest_version: '0.2.0',
      notes: '演示模式下无待安装更新。',
      pub_date: null,
      manifest_url: manifestUrl || '',
      platform_url: null,
      signature_present: false,
      error: null
    };
  }
  return fetchJson<CloudUpdateCheckResponse>('/api/cloud/check-update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(manifestUrl ? { manifest_url: manifestUrl } : {})
  });
}

export async function triggerCloudTestPush(payload?: {
  kind?: 'message' | 'release_available';
  title?: string;
  message?: string;
  version?: string;
  notes?: string;
  speak?: boolean;
}): Promise<CloudPushEvent | Record<string, unknown>> {
  if (isDemoMode()) {
    return {
      id: `demo-push-${Date.now()}`,
      title: payload?.title ?? '云端测试推送',
      message: payload?.message ?? '先生，云端推送通道演示正常。',
      speak: false,
      category: 'cloud',
      created_at: new Date().toISOString()
    };
  }
  return fetchJson<CloudPushEvent | Record<string, unknown>>(
    '/api/cloud/test-push',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload ?? { kind: 'message' })
    }
  );
}

/* ===== 对话意图解析与真实阶段 3 统一分发 ===== */

function formatTempLabel(temp: number | null): string {
  return temp === null ? '暂未获取' : `${temp}°C`;
}

export function formatLocalIsoWithOffset(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const tzMinutes = -date.getTimezoneOffset();
  const sign = tzMinutes >= 0 ? '+' : '-';
  const absMin = Math.abs(tzMinutes);
  const hh = pad(Math.floor(absMin / 60));
  const mm = pad(absMin % 60);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${hh}:${mm}`;
}

function parseCreateReminderIntent(input: string): {
  title: string;
  delaySeconds: number;
  category: 'schedule' | 'water';
  repeat: 'once' | 'daily';
} | null {
  const q = input.trim();
  const delayMatch = q.match(/(\d+)\s*(秒钟|秒|分钟|分|小时|时)后.*?(?:提醒我?|叫我)(.+)?/);
  if (delayMatch) {
    const amount = Math.max(1, Number(delayMatch[1]));
    const unit = delayMatch[2];
    const rawTitle = (delayMatch[3] || '').replace(/^[去要]+/, '').trim();
    const delaySeconds =
      unit.startsWith('小时') || unit === '时'
        ? amount * 3600
        : unit.startsWith('分')
          ? amount * 60
          : Math.max(5, amount);
    const title = rawTitle || (q.includes('喝水') ? '喝水' : '起身活动');
    return {
      title: title.slice(0, 80),
      delaySeconds,
      category: title.includes('水') ? 'water' : 'schedule',
      repeat: 'once'
    };
  }

  const directMatch = q.match(/^(?:帮我)?(?:设个|新建|创建|添加)?提醒(?:我)?[：:\s]*(.+)$/);
  if (directMatch && !q.includes('查看') && !q.includes('列表')) {
    const title = directMatch[1].trim();
    if (title) {
      return {
        title: title.slice(0, 80),
        delaySeconds: 1800,
        category: title.includes('水') ? 'water' : 'schedule',
        repeat: 'once'
      };
    }
  }
  return null;
}

function extractBudget(text: string): number | undefined {
  const m = text.match(/(?:预算|大概|左右|不超过|价位|在)?\s*(\d{2,5})\s*(?:元|块|左右|以内)?/);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

function detectShoppingScene(
  text: string
): 'goods' | 'hotel' | 'ticket' | 'dining' | null {
  if (/订酒店|住酒店|住一晚|民宿|住宿/.test(text)) return 'hotel';
  if (/订票|火车票|高铁票|机票|车票|12306/.test(text)) return 'ticket';
  if (/比价|买什么|选购|推荐.{0,6}(?:鼠标|键盘|耳机|手机|电脑|相机|显示器|家电)|预算.{0,6}买/.test(text))
    return 'goods';
  if (/订餐|团购餐|聚餐比价/.test(text)) return 'dining';
  return null;
}

function detectTaskRequest(text: string): { tool: TaskTool; task: string } | null {
  const explicitTool = text.match(/\b(codex|mcode|agy)\b/i);
  if (explicitTool) {
    return {
      tool: explicitTool[1].toLowerCase() as TaskTool,
      task: text
    };
  }
  if (
    /(?:发起|执行|派发)(?:办事)?任务|用脚本|批量重命名|写个脚本|跑个脚本|分析这个仓库|帮我整理.{0,8}代码/.test(
      text
    )
  ) {
    return { tool: 'codex', task: text };
  }
  return null;
}

function normalizeBackendCards(
  rawCards: unknown[] | undefined,
  intent?: string
): RichChatCard[] {
  if (!Array.isArray(rawCards) || rawCards.length === 0) return [];
  const result: RichChatCard[] = [];

  for (const raw of rawCards) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;

    // 1. 生活推荐卡片（life_advisor）
    if (typeof obj.name === 'string' && typeof obj.map_url === 'string') {
      result.push({
        kind: 'life',
        data: {
          name: obj.name,
          category: String(obj.category ?? 'food'),
          reason: String(obj.reason ?? ''),
          budget_hint: String(obj.budget_hint ?? ''),
          address_hint: String(obj.address_hint ?? ''),
          map_url: obj.map_url,
          source_type: String(obj.source_type ?? 'fallback')
        }
      });
      continue;
    }

    // 2. 消费顾问卡片（shopping_advisor）
    if (typeof obj.name === 'string' && Array.isArray(obj.search_links)) {
      result.push({
        kind: 'shopping',
        data: {
          name: obj.name,
          pros: String(obj.pros ?? ''),
          cons: String(obj.cons ?? ''),
          reference_price: String(obj.reference_price ?? ''),
          search_links: obj.search_links as Array<{ platform: string; url: string }>
        }
      });
      continue;
    }

    // 3. 资讯卡片（news_advisor）
    if (typeof obj.title === 'string' && typeof obj.url === 'string') {
      result.push({
        kind: 'news',
        data: {
          title: obj.title,
          summary: String(obj.summary ?? ''),
          published_at: obj.published_at ? String(obj.published_at) : null,
          url: obj.url,
          source: String(obj.source ?? '资讯源')
        }
      });
      continue;
    }

    // 4. 健康打卡摘要卡片（health）
    if (
      typeof obj.date === 'string' &&
      typeof obj.water === 'number' &&
      typeof obj.exercise === 'number'
    ) {
      result.push({
        kind: 'health',
        data: {
          date: obj.date,
          water: obj.water,
          exercise: obj.exercise,
          stretch: Number(obj.stretch ?? 0),
          sleep: Array.isArray(obj.sleep) ? (obj.sleep as HealthCheckinRecord[]) : []
        }
      });
      continue;
    }

    // 5. 通用信息卡片
    if (typeof obj.title === 'string') {
      result.push({
        kind: 'info',
        data: {
          title: obj.title,
          meta: String(obj.meta ?? intent ?? ''),
          description: String(obj.description ?? ''),
          tag: obj.tag ? String(obj.tag) : undefined
        }
      });
    }
  }

  return result;
}

function buildBriefingReply(
  briefing: DailyBriefingResponse,
  health: SystemHealthResponse
): ChatResponse {
  const tempText = formatTempLabel(briefing.temperatureC);
  const weatherCard: ChatCardItem = {
    title: `${briefing.city} · ${briefing.weatherCondition}`,
    meta:
      briefing.temperatureC === null
        ? '温度暂未获取'
        : `${tempText}（${briefing.tempRange}）`,
    description: briefing.clothingTip,
    tag: briefing.weatherSource || '天气'
  };
  const hardwareCard: ChatCardItem = {
    title: '本机实时自检',
    meta: `CPU ${health.cpuPercent}% · 内存 ${health.memoryPercent}%`,
    description: `系统盘剩余 ${health.diskFreeGb} GB，网络${
      health.networkOnline ? `在线（${health.networkLatencyMs} ms）` : '离线'
    }，语音：${health.voiceEngineLabel}。`,
    tag: '实时遥测'
  };
  const todoDesc =
    briefing.todoCount > 0
      ? briefing.todos.map((t) => `${t.time} ${t.title}`).join('；')
      : '今天暂无待办安排，可以按自己的节奏推进。';
  const todoCard: ChatCardItem = {
    title: `今日待办（${briefing.todoCount} 项）`,
    meta: `${briefing.dateText} · ${briefing.weekdayText}${
      briefing.holiday ? ` · ${briefing.holiday}` : ''
    }`,
    description: todoDesc,
    tag: '日程'
  };

  const replyText = briefing.spokenLines.join('\n');
  const voiceText = briefing.spokenLines.join('').slice(0, 120);

  return {
    replyText,
    voiceText,
    routeLabel: '每日简报 · 实时接口',
    intent: 'briefing',
    richCards: [weatherCard, hardwareCard, todoCard].map((data) => ({
      kind: 'info',
      data
    })),
    briefingUpdate: briefing,
    healthUpdate: health
  };
}

/**
 * 阶段 3 真实后端统一对话与业务模块分发：
 * 1. 简报/天气/自检 → /api/briefing/today + /api/system/health
 * 2. 语音/账本查询 → /api/voice/status + /api/cost/summary
 * 3. 创建/查询提醒 → /api/reminders
 * 4. 消费比价/酒店/订票 → /api/modules/shopping/advise
 * 5. 受控 CLI 办事任务 → /api/modules/tasks（生成 pending_confirmation 确认卡，绝不未经确认执行）
 * 6. 其余聊天/吃喝玩乐/资讯/健康打卡 → POST /api/chat（并自动补全生活/资讯/健康卡片）
 */
export async function sendChatMessage(
  message: string,
  sessionId = 'default',
  needVoice = true
): Promise<ChatResponse> {
  if (isDemoMode()) {
    await sleep(650);
    return buildMockChatReply(message);
  }

  const q = message.trim();

  // 1. 简报 / 天气 / 硬件自检
  if (/简报|天气|气温|穿什么|自检|硬件|系统状态|本机状态/.test(q)) {
    const [briefing, health] = await Promise.all([
      fetchTodayBriefing(),
      fetchSystemHealth()
    ]);
    return buildBriefingReply(briefing, health);
  }

  // 2. 语音状态 / 成本账本
  if (/额度|费用|账本|语音状态|缓存|tts|asr/i.test(q)) {
    const [cost, voice] = await Promise.all([fetchCostSummary(), fetchVoiceStatus()]);
    const cards: RichChatCard[] = [
      {
        kind: 'info',
        data: {
          title: '语音与识别引擎',
          meta: voice.ttsLabel,
          description: `音色 ${voice.voiceId}（语速 ${voice.speed}），本地已缓存 ${voice.cachedAudio} 条音频；ASR（${voice.asrModel}）${
            voice.asrReady ? '已就绪' : '尚未安装 faster-whisper'
          }。`,
          tag: voice.ttsReady ? 'TTS 在线' : '字幕降级'
        }
      },
      {
        kind: 'info',
        data: {
          title: '今日与本月用量',
          meta: `今日 TTS ${cost.today.tts} / ${cost.limits.ttsDaily} 字`,
          description: `本月 TTS ${cost.month.tts} / ${cost.limits.ttsMonthly} 字；今日 CLI 调用 ${cost.today.cli} 次（Codex 上限 ${cost.limits.codexDaily} 次/日）。`,
          tag: cost.warning ? '接近上限' : '正常'
        }
      }
    ];
    return {
      replyText: `先生，当前语音状态为「${voice.ttsLabel}」，今日 TTS 已计费 ${cost.today.tts} / ${cost.limits.ttsDaily} 字，本地缓存 ${voice.cachedAudio} 条。`,
      voiceText: `先生，今日语音已用 ${cost.today.tts} 字，目前处于${voice.ttsReady ? '真实语音模式' : '字幕降级模式'}。`,
      routeLabel: '语音与账本 · 实时接口',
      richCards: cards
    };
  }

  // 3. 创建提醒
  const reminderIntent = parseCreateReminderIntent(q);
  if (reminderIntent) {
    const target = new Date(Date.now() + reminderIntent.delaySeconds * 1000);
    const created = await createReminder({
      title: reminderIntent.title,
      at: formatLocalIsoWithOffset(target),
      repeat: reminderIntent.repeat,
      category: reminderIntent.category,
      enabled: true
    });
    const hhmm = target.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    const delayLabel =
      reminderIntent.delaySeconds >= 60
        ? `${Math.round(reminderIntent.delaySeconds / 60)} 分钟后`
        : `${reminderIntent.delaySeconds} 秒后`;
    return {
      replyText: `好的先生，已写入真实提醒「${created.title}」，将在 ${delayLabel}（${hhmm}）通过主动提醒引擎推送，全屏或免打扰时段会自动静默。`,
      voiceText: `好的先生，${delayLabel}提醒您${created.title}。`,
      routeLabel: '主动提醒 · 已创建',
      intent: 'reminder',
      richCards: [
        {
          kind: 'info',
          data: {
            title: created.title,
            meta: `预计触发 ${hhmm} · ${created.category === 'water' ? '饮水' : '日程'}`,
            description: '已持久化写入本地 SQLite，并注册到后台定时调度器。',
            tag: '已排期'
          }
        }
      ]
    };
  }

  // 4. 查看提醒列表
  if (/查看提醒|提醒列表|有什么提醒|待办|日程/.test(q)) {
    const list = await fetchReminders();
    const richCards: RichChatCard[] =
      list.length > 0
        ? list.slice(0, 6).map((item) => ({
            kind: 'info',
            data: {
              title: item.title,
              meta: `${item.snoozeAt || item.nextAt || item.at} · ${item.repeat}`,
              description: item.enabled ? '已启用，到点自动推送卡片。' : '当前已暂停。',
              tag: item.enabled ? '启用' : '暂停'
            }
          }))
        : [
            {
              kind: 'info',
              data: {
                title: '暂无自定义提醒',
                meta: '内置久坐与深夜提醒持续运行中',
                description: '你可以直接输入“1分钟后提醒我喝水”来新增并测试真实提醒推送。',
                tag: '空列表'
              }
            }
          ];
    return {
      replyText:
        list.length > 0
          ? `先生，当前本地日程库里共有 ${list.length} 条提醒规则，已为您列出最近条目。`
          : '先生，目前还没有自定义提醒；直接说“1分钟后提醒我喝水”就能立刻建一条试试。',
      voiceText:
        list.length > 0
          ? `先生，当前共有 ${list.length} 条提醒规则。`
          : '先生，目前没有自定义提醒。',
      routeLabel: '主动提醒 · 列表查询',
      intent: 'reminder',
      richCards
    };
  }

  // 5. 消费比价 / 订酒店 / 订票（只建议不代付）
  const shoppingScene = detectShoppingScene(q);
  if (shoppingScene) {
    const budget = extractBudget(q);
    const advised = await requestShoppingAdvise({
      query: q,
      budget,
      scene: shoppingScene
    });
    return {
      replyText: `${advised.voice_summary}\n以下为三档方案对比与直达搜索入口（仅参考，不自动下单）：`,
      voiceText: advised.voice_summary,
      routeLabel: '消费顾问 · 理性比价',
      intent: 'shopping',
      richCards: advised.cards.map((card) => ({
        kind: 'shopping',
        data: card,
        disclaimer: advised.disclaimer
      }))
    };
  }

  // 6. 受控办事任务（Tier 2 弹出内联确认卡，绝不未经确认启动 CLI）
  const taskMatch = detectTaskRequest(q);
  if (taskMatch) {
    const taskRes = await createTask(taskMatch);
    if (taskRes.tier === 'tier2' && taskRes.pending_task) {
      return {
        replyText: `先生，这项任务需要调用本机 ${taskRes.pending_task.tool} 智能体执行。已为您生成确认方案，请确认后再启动，超时 120 秒会自动安全终止。`,
        voiceText: `先生，已生成 ${taskRes.pending_task.tool} 办事任务确认卡，请确认后再启动执行。`,
        routeLabel: `办事路由 · 待确认 (${taskRes.pending_task.tool})`,
        intent: 'task',
        pendingConfirmation: taskRes.pending_task
      };
    }
  }

  // 7. 陪聊与综合意图：走 POST /api/chat（含记忆注入、自动记事、双版输出及业务卡片）
  const raw = await fetchJson<{
    reply_text?: string;
    voice_text?: string;
    audio_url?: string | null;
    new_memories?: MemoryItem[];
    cards?: unknown[];
    pending_confirmation?: TaskRecord | null;
    intent?: string;
    degraded?: boolean;
    reason?: string | null;
    model?: string | null;
  }>('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: q, session_id: sessionId, need_voice: needVoice })
  });

  const replyText = raw.reply_text || '收到，先生。';
  const voiceText = raw.voice_text || replyText.slice(0, 120);
  const intent = raw.intent || 'chat';
  let richCards = normalizeBackendCards(raw.cards, intent);

  // 若用户询问吃喝玩乐/路线，而聊天接口未附带生活卡片，则自动补充调用 /api/modules/life/recommend
  if (
    richCards.length === 0 &&
    (intent === 'food' || /去哪玩|怎么走|路线|吃什么|吃啥|晚餐|午餐|早餐|夜宵/.test(q))
  ) {
    try {
      const category: 'food' | 'play' | 'route' = /怎么走|路线|地铁|公交/.test(q)
        ? 'route'
        : /去哪玩|周末|公园|逛/.test(q)
          ? 'play'
          : 'food';
      const life = await requestLifeRecommend({
        query: q,
        budget: extractBudget(q),
        category
      });
      richCards = life.cards.map((card: LifeRecommendCard) => ({
        kind: 'life',
        data: card
      }));
    } catch {
      // keep chat response resilient
    }
  }

  // 若用户直接查资讯且 chat 未带卡片，则补充拉取资讯流前 3 条
  if (richCards.length === 0 && intent === 'news') {
    try {
      const news = await fetchNewsFeed(false);
      richCards = news.items.slice(0, 3).map((item: NewsFeedItem) => ({
        kind: 'news',
        data: item
      }));
    } catch {
      // ignore fallback error
    }
  }

  // 若用户对话涉及健康打卡但 chat 未带健康摘要卡片，补充今日健康摘要
  if (richCards.length === 0 && intent === 'health') {
    try {
      const summary = await fetchHealthSummary(1);
      richCards = [
        {
          kind: 'health',
          data: summary.today as HealthDaySummary,
          targets: summary.targets
        }
      ];
    } catch {
      // ignore fallback error
    }
  }

  const routeSuffix = raw.degraded
    ? '本地记忆兜底'
    : raw.model
      ? raw.model
      : '陪聊引擎';

  return {
    replyText,
    voiceText,
    audioUrl: raw.audio_url ?? null,
    routeLabel: `东辰对话 · ${routeSuffix}`,
    intent,
    richCards,
    newMemories: Array.isArray(raw.new_memories) ? raw.new_memories : [],
    pendingConfirmation: raw.pending_confirmation ?? null
  };
}

/* ===== v0.3.0 神经时态认知记忆森林 & TTS 冷启动缓存 API ===== */

export async function fetchMemoryForest(): Promise<MemoryForestResponse> {
  if (isDemoMode()) {
    const now = new Date().toISOString();
    return {
      trees: [
        { id: 'work', name: '工作与项目', domain: 'work', parent_id: null, weight: 1.4, tree_version: 2, neuron_count: 3, updated_at: now },
        { id: 'health', name: '健康与作息', domain: 'health', parent_id: null, weight: 1.8, tree_version: 3, neuron_count: 2, updated_at: now },
        { id: 'lifestyle', name: '饮食与消费品味', domain: 'lifestyle', parent_id: null, weight: 1.5, tree_version: 2, neuron_count: 2, updated_at: now },
        { id: 'family', name: '家庭与人际', domain: 'family', parent_id: null, weight: 1.3, tree_version: 1, neuron_count: 1, updated_at: now },
        { id: 'schedule', name: '行程与日常计划', domain: 'schedule', parent_id: null, weight: 1.2, tree_version: 2, neuron_count: 2, updated_at: now }
      ],
      summary: {
        active_neurons: 10,
        dormant_neurons: 2,
        total_fibers: 14,
        primed_capsules: 3,
        pending_triggers: 2,
        habit_patterns: 2
      },
      neurons: [],
      dormant_neurons: [
        {
          id: 'demo-dormant-1',
          tree_id: 'lifestyle',
          content: '以前爱喝冰美式',
          superseded_by_content: '最近胃不舒服暂停冰饮'
        }
      ],
      fibers: [],
      anticipations: [
        {
          id: 'demo-trig-1',
          tree_id: 'health',
          title: '明早行程前提醒带胃药与热饮',
          spoken_prompt: '先生，明天外出记得带上胃药，尽量少碰冷饮。',
          trigger_type: 'time_window',
          willingness: 0.64,
          should_speak: true,
          should_surface: true
        }
      ],
      habits: [],
      model_router: {
        embed: { configured: false, provider: 'api.minimaxi.com', model: 'embo-01', api_key_hint: '' },
        fast: { configured: false, provider: 'api.minimaxi.com', model: 'MiniMax-M3', api_key_hint: '' },
        deep: { configured: false, provider: 'api.minimaxi.com', model: 'MiniMax-M3', api_key_hint: '' }
      }
    };
  }
  const raw = await fetchJson<MemoryForestResponse | MemoryForestResponse['trees']>(
    '/api/memory/forest'
  );
  if (Array.isArray(raw)) {
    return {
      trees: raw,
      summary: {
        active_neurons: raw.reduce((acc, t) => acc + (t.neuron_count || 0), 0),
        dormant_neurons: 0,
        total_fibers: 0,
        primed_capsules: 0,
        pending_triggers: 0,
        habit_patterns: 0
      },
      neurons: [],
      dormant_neurons: [],
      fibers: [],
      anticipations: [],
      habits: [],
      model_router: {
        embed: { configured: false, provider: null, model: 'embo-01', api_key_hint: '' },
        fast: { configured: false, provider: null, model: 'MiniMax-M3', api_key_hint: '' },
        deep: { configured: false, provider: null, model: 'MiniMax-M3', api_key_hint: '' }
      }
    };
  }
  return raw;
}

export async function testMemoryRecall(
  query: string,
  intent?: string,
  limit = 8
): Promise<MemoryRecallResponse> {
  if (isDemoMode()) {
    return {
      active_memories: [
        { id: 'demo-1', category: 'taboo', content: '不吃香菜', tags: ['饮食'], importance: 5, similarity: 0.88 }
      ],
      dormant_chain: /以前|解禁|冰/.test(query)
        ? [{ id: 'demo-d1', content: '以前爱喝冰美式', wakeup_reason: 'relapse_or_unban', superseded_by_content: '最近胃不舒服暂停冰饮' }]
        : [],
      primed_hit: true,
      intent: intent || 'general',
      steering_trace: [],
      activated_fibers: [],
      latency_ms: 4.2
    };
  }
  return fetchJson<MemoryRecallResponse>('/api/memory/recall', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, intent, limit })
  });
}

export async function triggerSleepConsolidation(): Promise<SleepConsolidationResponse> {
  if (isDemoMode()) {
    return {
      backfilled: 2,
      decayed: 1,
      split_trees: [],
      habits_updated: 2,
      anticipations_created: 1,
      used_deep_model: false,
      completed_at: new Date().toISOString()
    };
  }
  return fetchJson<SleepConsolidationResponse>('/api/memory/sleep-consolidate', {
    method: 'POST'
  });
}

export async function submitAnticipationFeedback(
  triggerId: string,
  feedback: 'accepted' | 'dismissed' | 'corrected' | 'irrelevant',
  note = ''
): Promise<{ ok: boolean }> {
  if (isDemoMode()) return { ok: true };
  return fetchJson<{ ok: boolean }>(
    `/api/memory/anticipations/${encodeURIComponent(triggerId)}/feedback`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ feedback, note })
    }
  );
}

export async function submitMemoryFeedback(
  targetType: 'fiber' | 'neuron' | 'trigger',
  targetId: string,
  feedback: 'accepted' | 'dismissed' | 'corrected' | 'irrelevant',
  note = ''
): Promise<{ ok: boolean }> {
  if (isDemoMode()) return { ok: true };
  return fetchJson<{ ok: boolean }>('/api/memory/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ target_type: targetType, target_id: targetId, feedback, note })
  });
}

export async function wipeMemoryNeuron(neuronId: string): Promise<void> {
  if (isDemoMode()) return;
  await fetchJson<void>(`/api/memory/neurons/${encodeURIComponent(neuronId)}`, {
    method: 'DELETE'
  });
}

export async function fetchVoiceCacheStats(): Promise<VoiceCacheStats> {
  if (isDemoMode()) {
    return {
      totalFiles: 8,
      pinnedFiles: 8,
      totalHits: 24,
      savedChars: 312,
      totalBytes: 380000,
      goldenCovered: 8,
      goldenTotal: 26,
      maxUnpinnedBytes: 200 * 1024 * 1024,
      topPhrases: ['先生，上午好。', '先生，该喝水了。']
    };
  }
  return fetchJson<VoiceCacheStats>('/api/voice/cache/stats');
}

export async function warmupVoiceCache(limit?: number): Promise<VoiceWarmupResponse> {
  if (isDemoMode()) {
    return { total: 26, already_cached: 8, newly_cached: 0, skipped: 18, errors: 0 };
  }
  return fetchJson<VoiceWarmupResponse>('/api/voice/cache/warmup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(limit !== undefined ? { limit } : {})
  });
}

export async function pruneVoiceCache(maxMb = 200): Promise<Record<string, unknown>> {
  if (isDemoMode()) return { removed: 0 };
  return fetchJson<Record<string, unknown>>('/api/voice/cache/prune', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ max_mb: maxMb })
  });
}
