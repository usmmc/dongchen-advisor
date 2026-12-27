import { getApiBaseUrl, setCustomApiBaseUrl, fetchBetaTelemetryStatus, exportBetaTelemetryBundle, submitBetaTelemetry } from "../../services/api";
import type { BetaTelemetryStatus } from "../../types/dongchen";
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { soundEngine, type SfxTheme } from '../../lib/soundEngine';
import {
  checkCloudUpdate,
  fetchCloudStatus,
  fetchCostSummary,
  fetchSettings,
  fetchVoiceCacheStats,
  fetchVoiceDispatcher,
  fetchVoiceStatus,
  fetchWebSearchStatus,
  pruneVoiceCache,
  testVoiceConnection,
  triggerCloudTestPush,
  updateSettings,
  warmupVoiceCache
} from '../../services/api';
import {
  getDesktopInfo,
  installDesktopUpdate,
  isDesktopApp,
  openDesktopDataDir
} from '../../services/desktopBridge';
import type {
  CloudStatusResponse,
  CloudUpdateCheckResponse,
  CostSummaryResponse,
  SettingsPatchPayload,
  SettingsPayload,
  VoiceCacheStats,
  VoiceDispatcherSnapshot,
  VoiceStatusResponse,
  VoiceTestResponse,
  WebSearchStatusResponse
} from '../../types/dongchen';
import { RefreshIcon, VolumeIcon } from '../Icons';
import styles from './Panels.module.css';

interface SettingsPanelProps {
  demoMode: boolean;
  onSettingsSaved?: (updated: SettingsPayload) => void;
  onAuditionVoice?: (text?: string) => Promise<VoiceTestResponse>;
  onReplayBootRitual?: () => void;
}

const MINIMAX_CN_URL = 'https://api.minimaxi.com/v1/t2a_v2';
const MINIMAX_GLOBAL_URL = 'https://api.minimax.io/v1/t2a_v2';

type EndpointPreset = 'cn' | 'global' | 'custom';

function detectEndpointPreset(url: string): EndpointPreset {
  const cleaned = url.trim().replace(/\/+$/, '');
  if (!cleaned || cleaned === MINIMAX_CN_URL) return 'cn';
  if (cleaned === MINIMAX_GLOBAL_URL) return 'global';
  return 'custom';
}

export function SettingsPanel({
  demoMode,
  onSettingsSaved,
  onAuditionVoice,
  onReplayBootRitual
}: SettingsPanelProps) {
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [cost, setCost] = useState<CostSummaryResponse | null>(null);
  const [voice, setVoice] = useState<VoiceStatusResponse | null>(null);
  const [dispatcher, setDispatcher] = useState<VoiceDispatcherSnapshot | null>(
    null
  );
  const [cloudStatus, setCloudStatus] = useState<CloudStatusResponse | null>(
    null
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckRes, setUpdateCheckRes] =
    useState<CloudUpdateCheckResponse | null>(null);
  const [testingPush, setTestingPush] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const [testResult, setTestResult] = useState<VoiceTestResponse | null>(null);
  const [notice, setNotice] = useState<{
    level: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  // MiniMax 语音通道与密钥配置态（绝不回显明文）
  const [minimaxApiKey, setMinimaxApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [minimaxGroupId, setMinimaxGroupId] = useState('');
  const [endpointPreset, setEndpointPreset] = useState<EndpointPreset>('cn');
  const [customTtsUrl, setCustomTtsUrl] = useState(MINIMAX_CN_URL);
  const [ttsModel, setTtsModel] = useState('speech-02-hd');
  const [chatModel, setChatModel] = useState('MiniMax-M3');

  // 云端推送与 OTA 自动更新配置态
  const [cloudPushEnabled, setCloudPushEnabled] = useState(true);
  const [cloudPushUrl, setCloudPushUrl] = useState('');
  const [cloudPushToken, setCloudPushToken] = useState('');
  const [clearCloudToken, setClearCloudToken] = useState(false);
  const [updateManifestUrl, setUpdateManifestUrl] = useState('');

  // v0.3.0 三槽位外接记忆模型与主动预判配置态
  const [memEmbedUrl, setMemEmbedUrl] = useState('');
  const [memEmbedModel, setMemEmbedModel] = useState('');
  const [memEmbedKey, setMemEmbedKey] = useState('');
  const [memFastUrl, setMemFastUrl] = useState('');
  const [memFastModel, setMemFastModel] = useState('');
  const [memFastKey, setMemFastKey] = useState('');
  const [memDeepUrl, setMemDeepUrl] = useState('');
  const [memDeepModel, setMemDeepModel] = useState('');
  const [memDeepKey, setMemDeepKey] = useState('');
  const [proactiveThreshold, setProactiveThreshold] = useState(0.55);
  const [sleepConsolidateTime, setSleepConsolidateTime] = useState('03:15');
  const [proactiveVoiceOn, setProactiveVoiceOn] = useState(true);
  const [ttsWarmupOnBoot, setTtsWarmupOnBoot] = useState(true);
  const [voiceCache, setVoiceCache] = useState<VoiceCacheStats | null>(null);
  const [warmingCache, setWarmingCache] = useState(false);

  // v0.4.0 实时联网搜索与回答全息可视化配置态
  const [webSearchStatus, setWebSearchStatus] = useState<WebSearchStatusResponse | null>(null);
  const [webSearchOn, setWebSearchOn] = useState(true);
  const [bochaKey, setBochaKey] = useState('');
  const [searxngUrl, setSearxngUrl] = useState('');
  const [searxngToken, setSearxngToken] = useState('');
  const [visualAiImageOn, setVisualAiImageOn] = useState(true);
  const [visualImageUrl, setVisualImageUrl] = useState('');
  const [visualImageModel, setVisualImageModel] = useState('gpt-image-2.6');
  const [visualImageKey, setVisualImageKey] = useState('');

  // v0.5.0 全自动高强度记忆训练 & 全息声学配置态
  const [memAutoTrain, setMemAutoTrain] = useState(true);
  const [memTrainIntensity, setMemTrainIntensity] = useState<'high' | 'balanced' | 'eco'>('high');
  const [memTrainIntervalMin, setMemTrainIntervalMin] = useState(15);
  const [sfxEnabled, setSfxEnabled] = useState(() => soundEngine.getPreferences().enabled);
  const [sfxVolume, setSfxVolume] = useState(() => soundEngine.getPreferences().volume);
  const [sfxTheme, setSfxTheme] = useState<SfxTheme>(() => soundEngine.getPreferences().theme);
  const [desktopPlatform, setDesktopPlatform] = useState('other');

  // 基础与提醒编辑表单态
  const [nickname, setNickname] = useState('先生');
  const [city, setCity] = useState('昆明');
  const [ttsSpeed, setTtsSpeed] = useState(1.0);
  const [ttsDaily, setTtsDaily] = useState(3000);
  const [ttsMonthly, setTtsMonthly] = useState(90000);
  const [codexDaily, setCodexDaily] = useState(5);
  const [dndStart, setDndStart] = useState('23:30');
  const [dndEnd, setDndEnd] = useState('08:00');
  const [sleepAt, setSleepAt] = useState('23:30');
  const [sedentaryMin, setSedentaryMin] = useState(50);
  const [cooldownMin, setCooldownMin] = useState(45);
  const [sedentaryOn, setSedentaryOn] = useState(true);
  const [sleepOn, setSleepOn] = useState(true);
  const [waterOn, setWaterOn] = useState(true);
  const [scheduleOn, setScheduleOn] = useState(true);
  const [allowedApps, setAllowedApps] = useState<string[]>([]);
  const [autostart, setAutostart] = useState(false);

  const inDesktop = isDesktopApp();

  useEffect(() => {
    if (!inDesktop) return;
    let active = true;
    void getDesktopInfo().then((info) => {
      if (active) setDesktopPlatform(info?.platform ?? 'other');
    });
    return () => {
      active = false;
    };
  }, [inDesktop]);

  const hydrate = useCallback((s: SettingsPayload) => {
    setSettings(s);
    setNickname(s.nickname || '先生');
    setCity(s.city || '昆明');
    setTtsSpeed(s.tts_speed);
    setTtsDaily(s.tts_daily_limit);
    setTtsMonthly(s.tts_monthly_limit);
    setCodexDaily(s.codex_daily_limit);
    setDndStart(s.dnd_start);
    setDndEnd(s.dnd_end);
    setSleepAt(s.sleep_at);
    setSedentaryMin(s.sedentary_minutes);
    setCooldownMin(s.cooldown_minutes);
    setSedentaryOn(s.sedentary_enabled);
    setSleepOn(s.sleep_enabled);
    setWaterOn(s.water_enabled);
    setScheduleOn(s.schedule_enabled);
    setAllowedApps(s.sysadmin_allowed_apps);
    setAutostart(s.autostart_enabled);
    setTtsModel(s.minimax_tts_model || 'speech-02-hd');
    setChatModel(s.minimax_chat_model || 'MiniMax-M3');
    const url = s.minimax_tts_url || MINIMAX_CN_URL;
    setEndpointPreset(detectEndpointPreset(url));
    setCustomTtsUrl(url);
    setMinimaxApiKey('');
    setMinimaxGroupId('');
    setClearApiKey(false);
    setCloudPushEnabled(s.cloud_push_enabled ?? true);
    setCloudPushUrl(s.cloud_push_url || '');
    setUpdateManifestUrl(s.update_manifest_url || '');
    setCloudPushToken('');
    setClearCloudToken(false);
    setMemEmbedUrl(s.memory_embed_url || '');
    setMemEmbedModel(s.memory_embed_model || '');
    setMemEmbedKey('');
    setMemFastUrl(s.memory_fast_url || '');
    setMemFastModel(s.memory_fast_model || '');
    setMemFastKey('');
    setMemDeepUrl(s.memory_deep_url || '');
    setMemDeepModel(s.memory_deep_model || '');
    setMemDeepKey('');
    setProactiveThreshold(s.proactive_willingness_threshold ?? 0.55);
    setSleepConsolidateTime(s.sleep_consolidate_time || '03:15');
    setProactiveVoiceOn(s.proactive_voice_enabled ?? true);
    setTtsWarmupOnBoot(s.tts_warmup_on_boot ?? true);
    setWebSearchOn(s.web_search_enabled ?? true);
    setBochaKey('');
    setSearxngUrl(s.searxng_url || '');
    setSearxngToken('');
    setVisualAiImageOn(s.visual_ai_image_enabled ?? true);
    setVisualImageUrl(s.visual_image_api_url || '');
    setVisualImageModel(s.visual_image_model || 'gpt-image-2.6');
    setVisualImageKey('');
    setMemAutoTrain(s.memory_auto_train ?? true);
    setMemTrainIntensity(s.memory_train_intensity ?? 'high');
    setMemTrainIntervalMin(s.memory_train_interval_min ?? 15);
    const localSfx = soundEngine.getPreferences();
    const nextSfxEnabled = s.sfx_enabled ?? localSfx.enabled;
    const nextSfxVolume = s.sfx_volume ?? localSfx.volume;
    const nextSfxTheme = (s.sfx_theme as SfxTheme | undefined) ?? localSfx.theme;
    setSfxEnabled(nextSfxEnabled);
    setSfxVolume(nextSfxVolume);
    setSfxTheme(nextSfxTheme);
    soundEngine.setPreferences({
      enabled: nextSfxEnabled,
      volume: nextSfxVolume,
      theme: nextSfxTheme
    });
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [s, c, v, d, cl, cache, wsStatus] = await Promise.all([
        fetchSettings(),
        fetchCostSummary(),
        fetchVoiceStatus(),
        fetchVoiceDispatcher().catch(() => null),
        fetchCloudStatus().catch(() => null),
        fetchVoiceCacheStats().catch(() => null),
        fetchWebSearchStatus().catch(() => null)
      ]);
      hydrate(s);
      setCost(c);
      setVoice(v);
      setDispatcher(d);
      setCloudStatus(cl);
      setVoiceCache(cache ?? v.cacheStats ?? null);
      setWebSearchStatus(wsStatus);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `读取设置失败：${err.message}` : '读取设置失败'
      });
    } finally {
      setLoading(false);
    }
  }, [hydrate]);

  const handleWarmupVoiceCache = async () => {
    if (warmingCache) return;
    setWarmingCache(true);
    setNotice(null);
    try {
      const res = await warmupVoiceCache();
      const [latestCache, latestVoice, latestCost] = await Promise.all([
        fetchVoiceCacheStats().catch(() => null),
        fetchVoiceStatus(),
        fetchCostSummary()
      ]);
      setVoiceCache(latestCache ?? latestVoice.cacheStats ?? null);
      setVoice(latestVoice);
      setCost(latestCost);
      setNotice({
        level: res.errors > 0 ? 'warn' : 'ok',
        text: `高频金句冷启动预热完成：新缓存 ${res.newly_cached} 句 · 已有 ${res.already_cached} 句 · 跳过 ${res.skipped} 句（共 ${res.total} 句已永久锁定）。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `预热高频语音失败：${err.message}` : '预热高频语音失败'
      });
    } finally {
      setWarmingCache(false);
    }
  };

  const handlePruneVoiceCache = async () => {
    setNotice(null);
    try {
      await pruneVoiceCache(200);
      const latestCache = await fetchVoiceCacheStats().catch(() => null);
      if (latestCache) setVoiceCache(latestCache);
      setNotice({
        level: 'ok',
        text: '已按 200 MB 上限清理过期非钉选缓存，高频永久语音保持原样。'
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `清理缓存失败：${err.message}` : '清理缓存失败'
      });
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleAllowedApp = (appId: string) => {
    setAllowedApps((prev) =>
      prev.includes(appId) ? prev.filter((id) => id !== appId) : [...prev, appId]
    );
  };

  const resolvedTtsUrl =
    endpointPreset === 'cn'
      ? MINIMAX_CN_URL
      : endpointPreset === 'global'
        ? MINIMAX_GLOBAL_URL
        : customTtsUrl.trim();

  const handleAudition = async () => {
    if (testingVoice) return;
    setTestingVoice(true);
    setNotice(null);
    try {
      const res = onAuditionVoice
        ? await onAuditionVoice('先生，东辰语音通道已就绪。')
        : await testVoiceConnection('先生，东辰语音通道已就绪。');
      setTestResult(res);
      const [latestVoice, latestDisp, latestCost] = await Promise.all([
        fetchVoiceStatus(),
        fetchVoiceDispatcher().catch(() => null),
        fetchCostSummary()
      ]);
      setVoice(latestVoice);
      setDispatcher(latestDisp);
      setCost(latestCost);
      setNotice({
        level: res.ok ? 'ok' : 'warn',
        text: res.ok
          ? `MiniMax 试听成功（${res.latency_ms} ms · ${res.model} · 音色 ${res.voice_id}）`
          : `通道自检完成（${res.latency_ms} ms）：${res.reason || '已降级为字幕模式'}`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text:
          err instanceof Error
            ? `语音通道自检失败：${err.message}`
            : '语音通道自检失败'
      });
    } finally {
      setTestingVoice(false);
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    setNotice(null);
    try {
      const res = await checkCloudUpdate(
        updateManifestUrl.trim() || undefined
      );
      setUpdateCheckRes(res);
      setCloudStatus(await fetchCloudStatus().catch(() => null));
      if (!res.ok) {
        setNotice({
          level: 'warn',
          text: res.error || '请先配置云端推送服务或更新清单 URL。'
        });
      } else if (res.has_update && res.latest_version) {
        setNotice({
          level: 'ok',
          text: `发现新版 v${res.latest_version}（当前 v${res.current_version}），点击下方按钮即可一键验签升级并重启。`
        });
      } else {
        setNotice({
          level: 'ok',
          text: `当前版本 v${res.current_version} 已是最新。`
        });
      }
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `检查更新失败：${err.message}` : '检查更新失败'
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleTestCloudPush = async (kind: 'message' | 'release_available') => {
    if (testingPush) return;
    setTestingPush(true);
    setNotice(null);
    try {
      await triggerCloudTestPush(
        kind === 'release_available'
          ? {
              kind: 'release_available',
              version: '0.2.1',
              notes: '云端实时推送联调：已验证签名热更新弹窗与平滑重启通道。'
            }
          : {
              kind: 'message',
              title: '云端推送自检',
              message: '先生，云端实时推送与语音调度链路工作正常。',
              speak: true
            }
      );
      setNotice({
        level: 'ok',
        text:
          kind === 'release_available'
            ? '已触发模拟新版推送，请查看右上角 OTA 更新悬浮卡片。'
            : '已触发模拟云端消息推送并转交语音调度。'
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `测试推送失败：${err.message}` : '测试推送失败'
      });
    } finally {
      setTestingPush(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const patch: SettingsPatchPayload = {
        nickname: nickname.trim() || '先生',
        city: city.trim() || '昆明',
        tts_speed: Number(ttsSpeed.toFixed(2)),
        tts_daily_limit: Math.max(0, Math.round(ttsDaily)),
        tts_monthly_limit: Math.max(0, Math.round(ttsMonthly)),
        codex_daily_limit: Math.max(0, Math.round(codexDaily)),
        dnd_start: dndStart,
        dnd_end: dndEnd,
        sleep_at: sleepAt,
        sedentary_minutes: Math.max(1, Math.round(sedentaryMin)),
        cooldown_minutes: Math.max(1, Math.round(cooldownMin)),
        sedentary_enabled: sedentaryOn,
        sleep_enabled: sleepOn,
        water_enabled: waterOn,
        schedule_enabled: scheduleOn,
        sysadmin_allowed_apps: allowedApps,
        autostart_enabled: autostart,
        minimax_tts_model: ttsModel.trim() || 'speech-02-hd',
        minimax_tts_url: resolvedTtsUrl,
        minimax_chat_model: chatModel.trim() || 'MiniMax-M3',
        cloud_push_enabled: cloudPushEnabled,
        cloud_push_url: cloudPushUrl.trim(),
        update_manifest_url: updateManifestUrl.trim(),
        memory_embed_url: memEmbedUrl.trim(),
        memory_embed_model: memEmbedModel.trim(),
        memory_fast_url: memFastUrl.trim(),
        memory_fast_model: memFastModel.trim(),
        memory_deep_url: memDeepUrl.trim(),
        memory_deep_model: memDeepModel.trim(),
        proactive_willingness_threshold: Number(proactiveThreshold.toFixed(2)),
        sleep_consolidate_time: sleepConsolidateTime,
        proactive_voice_enabled: proactiveVoiceOn,
        tts_warmup_on_boot: ttsWarmupOnBoot,
        web_search_enabled: webSearchOn,
        searxng_url: searxngUrl.trim(),
        visual_ai_image_enabled: visualAiImageOn,
        visual_image_api_url: visualImageUrl.trim(),
        visual_image_model: visualImageModel.trim() || 'gpt-image-2.6',
        memory_auto_train: memAutoTrain,
        memory_train_intensity: memTrainIntensity,
        memory_train_interval_min: Math.max(5, Math.min(720, Math.round(memTrainIntervalMin))),
        sfx_enabled: sfxEnabled,
        sfx_volume: Number(sfxVolume.toFixed(2)),
        sfx_theme: sfxTheme
      };
      if (bochaKey.trim()) patch.bocha_api_key = bochaKey.trim();
      if (searxngToken.trim()) patch.searxng_token = searxngToken.trim();
      if (visualImageKey.trim()) patch.visual_image_api_key = visualImageKey.trim();
      if (memEmbedKey.trim()) patch.memory_embed_api_key = memEmbedKey.trim();
      if (memFastKey.trim()) patch.memory_fast_api_key = memFastKey.trim();
      if (memDeepKey.trim()) patch.memory_deep_api_key = memDeepKey.trim();
      if (clearApiKey) {
        patch.clear_minimax_api_key = true;
      } else if (minimaxApiKey.trim()) {
        patch.minimax_api_key = minimaxApiKey.trim();
      }
      if (minimaxGroupId.trim()) {
        patch.minimax_group_id = minimaxGroupId.trim();
      }
      if (clearCloudToken) {
        patch.clear_cloud_push_token = true;
      } else if (cloudPushToken.trim()) {
        patch.cloud_push_token = cloudPushToken.trim();
      }

      const updated = await updateSettings(patch);
      if (!inDesktop && !demoMode) {
        const base = updated.cloud_push_url?.trim() || '';
        if (base) localStorage.setItem('dongchen_cloud_url', base);
        else localStorage.removeItem('dongchen_cloud_url');
        if (clearCloudToken || sessionStorage.getItem('dongchen_token_base') !== base) {
          sessionStorage.removeItem('dongchen_cloud_token');
        }
        if (base && patch.cloud_push_token) {
          sessionStorage.setItem('dongchen_token_base', base);
          sessionStorage.setItem('dongchen_cloud_token', patch.cloud_push_token);
        }
      }
      hydrate(updated);
      const [latestCost, latestVoice, latestDisp, latestCloud] =
        await Promise.all([
          fetchCostSummary(),
          fetchVoiceStatus(),
          fetchVoiceDispatcher().catch(() => null),
          fetchCloudStatus().catch(() => null)
        ]);
      setCost(latestCost);
      setVoice(latestVoice);
      setDispatcher(latestDisp);
      setCloudStatus(latestCloud);
      onSettingsSaved?.(updated);
      setNotice({
        level: 'ok',
        text: demoMode
          ? '已在演示会话中生效（接入桌面版或本地后端后写入本地 .env 与 SQLite）。'
          : '设置与 MiniMax 语音配置已实时热加载生效，无需重启程序。'
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `保存设置失败：${err.message}` : '保存设置失败'
      });
    } finally {
      setSaving(false);
    }
  };

  const pct = (used: number, limit: number) =>
    limit <= 0 ? 100 : Math.min(100, Math.round((used / limit) * 100));

  if (loading && !settings) {
    return (
      <div className={styles.panelStack} data-panel="settings">
        {!inDesktop && <MobileSync />}
        <section className={styles.section} aria-label="加载设置">
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>正在同步系统设置…</h3>
          </div>
        </section>
      </div>
    );
  }

  const keyConfigured = Boolean(settings?.minimax_api_key_configured);

  return (
    <form className={styles.panelStack} data-panel="settings" onSubmit={handleSave}>
      {notice && (
        <div
          className={`${styles.statusBar} ${
            notice.level === 'ok'
              ? styles.statusOk
              : notice.level === 'warn'
                ? styles.statusWarn
                : styles.statusError
          }`}
          role={notice.level === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      {!inDesktop && <MobileSync />}
      <BetaSection />
      {/* 1. MiniMax 语音通道与调度中心 */}
      <section className={styles.section} aria-label="MiniMax 语音通道与调度中心">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>MiniMax 语音通道与调度</h3>
          <span
            className={`${styles.badge} ${
              keyConfigured ? styles.badgeOk : styles.badgeWarn
            }`}
          >
            {keyConfigured
              ? `已配 Key · ${settings?.minimax_api_key_hint || '****'}`
              : '未配置 Key · 字幕模式'}
          </span>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>MiniMax API Key（仅写本地 .env，绝不回显）</span>
            <input
              type="password"
              className={styles.input}
              value={minimaxApiKey}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setMinimaxApiKey(e.target.value);
                if (e.target.value) setClearApiKey(false);
              }}
              placeholder={
                keyConfigured
                  ? `已保存 ${settings?.minimax_api_key_hint || '****'}（留空保持不变）`
                  : '粘贴 MiniMax API Key 后保存生效'
              }
            />
          </label>

          <label className={styles.field}>
            <span className={styles.label}>Group ID（可选，旧版接口需要）</span>
            <input
              type="password"
              className={styles.input}
              value={minimaxGroupId}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setMinimaxGroupId(e.target.value)}
              placeholder={
                settings?.minimax_group_id_configured
                  ? `已保存 ${settings.minimax_group_id_hint}（留空不变）`
                  : '新版 Key 可留空'
              }
            />
          </label>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>接口节点</span>
            <select
              className={styles.select}
              value={endpointPreset}
              onChange={(e) => {
                const next = e.target.value as EndpointPreset;
                setEndpointPreset(next);
                if (next === 'cn') setCustomTtsUrl(MINIMAX_CN_URL);
                if (next === 'global') setCustomTtsUrl(MINIMAX_GLOBAL_URL);
              }}
            >
              <option value="cn">国内官方（api.minimaxi.com）</option>
              <option value="global">国际官方（api.minimax.io）</option>
              <option value="custom">自定义 HTTPS 地址</option>
            </select>
          </label>

          <label className={styles.field}>
            <span className={styles.label}>TTS 语音模型</span>
            <select
              className={styles.select}
              value={ttsModel}
              onChange={(e) => setTtsModel(e.target.value)}
            >
              {(
                settings?.available_tts_models ?? [
                  'speech-02-hd',
                  'speech-02-turbo',
                  'speech-2.6-hd',
                  'speech-2.6-turbo'
                ]
              ).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          <label className={styles.field}>
            <span className={styles.label}>对话模型</span>
            <input
              type="text"
              className={styles.input}
              value={chatModel}
              onChange={(e) => setChatModel(e.target.value)}
              placeholder="MiniMax-M3"
            />
          </label>
        </div>

        {endpointPreset === 'custom' && (
          <label className={styles.field}>
            <span className={styles.label}>自定义 TTS 接口 URL（需 HTTPS 或本机回环）</span>
            <input
              type="url"
              className={styles.input}
              value={customTtsUrl}
              onChange={(e) => setCustomTtsUrl(e.target.value)}
              placeholder="https://api.minimaxi.com/v1/t2a_v2"
            />
          </label>
        )}

        <div className={styles.rowBetween}>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={testingVoice}
              onClick={() => void handleAudition()}
            >
              <VolumeIcon size={13} />
              <span>{testingVoice ? '通道自检中…' : '一键试听 & 通道自检'}</span>
            </button>
            {keyConfigured && (
              <button
                type="button"
                className={styles.chip}
                data-active={clearApiKey}
                aria-pressed={clearApiKey}
                onClick={() => setClearApiKey((v) => !v)}
              >
                {clearApiKey ? '保存时将清除 Key' : '清除已保存 Key'}
              </button>
            )}
          </div>
          <span className={styles.itemMeta}>
            {dispatcher
              ? `调度队列 ${dispatcher.queue_depth} · 预合成 ${dispatcher.prefetch_inflight} · 缓存命中 ${dispatcher.stats.cache_hits}`
              : `音色锁定 male-qn-jingying`}
          </span>
        </div>

        {testResult && (
          <p className={styles.itemMeta}>
            最近自检：{testResult.ok ? 'MiniMax 正常' : '降级字幕'} · 引擎{' '}
            {testResult.engine} · 延迟 {testResult.latency_ms} ms
            {testResult.reason ? ` · ${testResult.reason}` : ''}
          </p>
        )}

        {/* 高频语音冷启动缓存池 */}
        <div className={styles.rowBetween}>
          <span className={styles.itemMeta}>
            冷启动高频缓存：共 {voiceCache?.totalFiles ?? voice?.cachedAudio ?? 0} 条 · 永久钉选{' '}
            {voiceCache?.pinnedFiles ?? 0} 条 · 金句覆盖{' '}
            {voiceCache?.goldenCovered ?? 0}/{voiceCache?.goldenTotal ?? 26} · 累计命中{' '}
            {voiceCache?.totalHits ?? 0} 次（省 {voiceCache?.savedChars ?? 0} 字）
          </span>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={warmingCache}
              onClick={() => void handleWarmupVoiceCache()}
            >
              <span>{warmingCache ? '预热中…' : '一键预热高频金句'}</span>
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              onClick={() => void handlePruneVoiceCache()}
            >
              清理非钉选
            </button>
          </div>
        </div>
      </section>

      {/* 1.5 神经记忆三槽位外接模型 & 主动预判节律 */}
      <section className={styles.section} aria-label="神经记忆三槽位模型与主动预判">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>神经记忆三槽位外接模型与主动预判</h3>
          <span className={styles.sectionMeta}>
            留空默认复用 MiniMax · 支持 OpenAI 兼容 / 本机 Ollama
          </span>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>向量槽 URL（默认 MiniMax embo-01）</span>
            <input
              type="url"
              className={styles.input}
              value={memEmbedUrl}
              onChange={(e) => setMemEmbedUrl(e.target.value)}
              placeholder="留空走 MiniMax 或填 http://127.0.0.1:11434/v1/embeddings"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>向量模型名</span>
            <input
              type="text"
              className={styles.input}
              value={memEmbedModel}
              onChange={(e) => setMemEmbedModel(e.target.value)}
              placeholder="embo-01 / nomic-embed-text"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>
              向量槽 Key {settings?.memory_embed_api_key_configured ? `(${settings.memory_embed_api_key_hint})` : ''}
            </span>
            <input
              type="password"
              className={styles.input}
              value={memEmbedKey}
              onChange={(e) => setMemEmbedKey(e.target.value)}
              placeholder="留空复用默认 Key"
              autoComplete="off"
            />
          </label>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>快思考槽 URL（抽取与冲突裁决）</span>
            <input
              type="url"
              className={styles.input}
              value={memFastUrl}
              onChange={(e) => setMemFastUrl(e.target.value)}
              placeholder="留空复用主对话模型"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>快思考模型名</span>
            <input
              type="text"
              className={styles.input}
              value={memFastModel}
              onChange={(e) => setMemFastModel(e.target.value)}
              placeholder="MiniMax-M3 / qwen-flash"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>
              快思考 Key {settings?.memory_fast_api_key_configured ? `(${settings.memory_fast_api_key_hint})` : ''}
            </span>
            <input
              type="password"
              className={styles.input}
              value={memFastKey}
              onChange={(e) => setMemFastKey(e.target.value)}
              placeholder="留空复用默认 Key"
              autoComplete="off"
            />
          </label>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>深度反思槽 URL（Sleep-Time 夜间整合）</span>
            <input
              type="url"
              className={styles.input}
              value={memDeepUrl}
              onChange={(e) => setMemDeepUrl(e.target.value)}
              placeholder="可接强推理模型，每天仅跑 1 次"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>深度反思模型名</span>
            <input
              type="text"
              className={styles.input}
              value={memDeepModel}
              onChange={(e) => setMemDeepModel(e.target.value)}
              placeholder="留空复用快思考模型"
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>
              深度反思 Key {settings?.memory_deep_api_key_configured ? `(${settings.memory_deep_api_key_hint})` : ''}
            </span>
            <input
              type="password"
              className={styles.input}
              value={memDeepKey}
              onChange={(e) => setMemDeepKey(e.target.value)}
              placeholder="留空复用默认 Key"
              autoComplete="off"
            />
          </label>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>
              主动开口意愿阈值（当前 {proactiveThreshold.toFixed(2)} · 越低越积极，越高越克制）
            </span>
            <input
              type="range"
              min={0.1}
              max={0.95}
              step={0.05}
              value={proactiveThreshold}
              onChange={(e) => setProactiveThreshold(Number(e.target.value))}
              style={{ width: '100%', accentColor: 'var(--hud-accent)' }}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Sleep-Time 夜间深度整理时刻</span>
            <input
              type="time"
              className={styles.input}
              value={sleepConsolidateTime}
              onChange={(e) => setSleepConsolidateTime(e.target.value)}
            />
          </label>
        </div>

        <div className={styles.chipRow}>
          <button
            type="button"
            className={styles.chip}
            data-active={proactiveVoiceOn}
            aria-pressed={proactiveVoiceOn}
            onClick={() => setProactiveVoiceOn((v) => !v)}
          >
            {proactiveVoiceOn ? '●' : '○'} 预判达标时主动语音开口
          </button>
          <button
            type="button"
            className={styles.chip}
            data-active={ttsWarmupOnBoot}
            aria-pressed={ttsWarmupOnBoot}
            onClick={() => setTtsWarmupOnBoot((v) => !v)}
          >
            {ttsWarmupOnBoot ? '●' : '○'} 启动后闲时自动预热高频金句
          </button>
        </div>
      </section>

      {/* 2. 云端推送与 OTA 自动更新 */}
      <section className={styles.section} aria-label="云端推送与 OTA 自动更新">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>
            云端推送与免安装 OTA 更新（v{settings?.app_version || '0.3.0'}）
          </h3>
          <span
            className={`${styles.badge} ${
              cloudStatus?.connected
                ? styles.badgeOk
                : cloudPushUrl.trim()
                  ? styles.badgeWarn
                  : styles.badgeWarn
            }`}
          >
            {cloudStatus?.connected
              ? 'SSE 实时推送在线'
              : cloudPushUrl.trim()
                ? '待连接 / 重连中'
                : '未配置云端地址'}
          </span>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>
              云端推送服务地址（自建 VPS / Cloudflare / 局域网）
            </span>
            <input
              type="url"
              className={styles.input}
              value={cloudPushUrl}
              onChange={(e) => setCloudPushUrl(e.target.value)}
              placeholder="https://push.yourdomain.com 或 http://127.0.0.1:18880"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.label}>
              自定义更新清单 URL（可选，支持 GitHub Releases latest.json）
            </span>
            <input
              type="url"
              className={styles.input}
              value={updateManifestUrl}
              onChange={(e) => setUpdateManifestUrl(e.target.value)}
              placeholder="留空默认使用 <推送服务地址>/updates/latest.json"
            />
          </label>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>
              访问令牌 Token（可选，私有部署防公开下载，写 .env 不回显）
            </span>
            <input
              type="password"
              className={styles.input}
              value={cloudPushToken}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setCloudPushToken(e.target.value);
                if (e.target.value) setClearCloudToken(false);
              }}
              placeholder={
                settings?.cloud_push_token_configured
                  ? `已保存 ${settings.cloud_push_token_hint}（留空保持不变）`
                  : '公开源可留空，私有服务端填入 CLOUD_CLIENT_TOKEN'
              }
            />
          </label>

          <div className={styles.field}>
            <span className={styles.label}>实时推送通道开关</span>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.chip}
                data-active={cloudPushEnabled}
                aria-pressed={cloudPushEnabled}
                onClick={() => setCloudPushEnabled((v) => !v)}
              >
                {cloudPushEnabled ? '● 已开启 SSE 实时推送' : '○ 已暂停实时推送'}
              </button>
              {settings?.cloud_push_token_configured && (
                <button
                  type="button"
                  className={styles.chip}
                  data-active={clearCloudToken}
                  aria-pressed={clearCloudToken}
                  onClick={() => setClearCloudToken((v) => !v)}
                >
                  {clearCloudToken ? '保存时将清除 Token' : '清除 Token'}
                </button>
              )}
            </div>
          </div>
        </div>

        <div className={styles.rowBetween}>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={checkingUpdate}
              onClick={() => void handleCheckUpdate()}
            >
              <RefreshIcon size={12} />
              <span>{checkingUpdate ? '检查中…' : '立即检查更新'}</span>
            </button>

            {updateCheckRes?.has_update && inDesktop && (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() =>
                  void installDesktopUpdate(updateCheckRes.manifest_url)
                }
              >
                一键升级至 v{updateCheckRes.latest_version}
              </button>
            )}

            <button
              type="button"
              className={styles.btnGhost}
              disabled={testingPush}
              onClick={() => void handleTestCloudPush('message')}
            >
              测试云端消息
            </button>
            <button
              type="button"
              className={styles.btnGhost}
              disabled={testingPush}
              onClick={() => void handleTestCloudPush('release_available')}
            >
              模拟新版弹窗
            </button>
          </div>
          <span className={styles.itemMeta}>
            Ed25519 签名校验 · 自动替换重启
          </span>
        </div>

        {cloudStatus?.last_error && (
          <p className={styles.itemMeta}>最近通道提示：{cloudStatus.last_error}</p>
        )}
      </section>

      {/* 3. 基础称呼、城市与语音预算 */}
      <section className={styles.section} aria-label="身份与语音预算">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>身份、天气城市与语音预算</h3>
          <button
            type="button"
            className={styles.btnGhost}
            onClick={() => void loadAll()}
          >
            <RefreshIcon size={12} />
            <span>同步</span>
          </button>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>称呼</span>
            <input
              type="text"
              className={styles.input}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="先生"
            />
          </label>

          <label className={styles.field}>
            <span className={styles.label}>天气与生活默认城市</span>
            <select
              className={styles.select}
              value={city}
              onChange={(e) => setCity(e.target.value)}
            >
              {(settings?.available_cities ?? ['昆明', '北京', '上海']).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>
            TTS 播报语速（固定 male-qn-jingying · 当前 {ttsSpeed.toFixed(2)}×）
          </span>
          <input
            type="range"
            min={0.85}
            max={1.15}
            step={0.05}
            value={ttsSpeed}
            onChange={(e) => setTtsSpeed(Number(e.target.value))}
            style={{ width: '100%', accentColor: 'var(--hud-accent)' }}
          />
        </label>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>TTS 日字数上限</span>
            <input
              type="number"
              min={0}
              max={500000}
              className={styles.input}
              value={ttsDaily}
              onChange={(e) => setTtsDaily(Number(e.target.value))}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>TTS 月字数上限</span>
            <input
              type="number"
              min={0}
              max={5000000}
              className={styles.input}
              value={ttsMonthly}
              onChange={(e) => setTtsMonthly(Number(e.target.value))}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>Codex 日调用上限</span>
            <input
              type="number"
              min={0}
              max={200}
              className={styles.input}
              value={codexDaily}
              onChange={(e) => setCodexDaily(Number(e.target.value))}
            />
          </label>
        </div>

        {cost && (
          <div className={styles.progressBlock}>
            <div className={styles.rowBetween}>
              <span className={styles.itemMeta}>
                今日 TTS：{cost.today.tts} / {cost.limits.ttsDaily} 字 · CLI：{cost.today.cli} 次
              </span>
              <span
                className={`${styles.badge} ${
                  cost.warning ? styles.badgeWarn : styles.badgeOk
                }`}
              >
                {voice?.ttsLabel ?? (cost.warning ? '接近预算上限' : '通道正常')}
              </span>
            </div>
            <div className={styles.progressTrack} aria-hidden="true">
              <div
                className={`${styles.progressFill} ${
                  cost.warning ? styles.progressFillThink : styles.progressFillOk
                }`}
                style={{ width: `${pct(cost.today.tts, cost.limits.ttsDaily)}%` }}
              />
            </div>
          </div>
        )}
      </section>

      {/* 3. 主动提醒与免打扰节律 */}
      <section className={styles.section} aria-label="主动提醒与免打扰">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>主动提醒与免打扰节律</h3>
          <span className={styles.sectionMeta}>实时生效</span>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>免打扰开始</span>
            <input
              type="time"
              className={styles.input}
              value={dndStart}
              onChange={(e) => setDndStart(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>免打扰结束</span>
            <input
              type="time"
              className={styles.input}
              value={dndEnd}
              onChange={(e) => setDndEnd(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>晚睡提醒时间</span>
            <input
              type="time"
              className={styles.input}
              value={sleepAt}
              onChange={(e) => setSleepAt(e.target.value)}
            />
          </label>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>久坐阈值（分钟）</span>
            <input
              type="number"
              min={1}
              max={240}
              className={styles.input}
              value={sedentaryMin}
              onChange={(e) => setSedentaryMin(Number(e.target.value))}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>同类冷却（分钟）</span>
            <input
              type="number"
              min={1}
              max={240}
              className={styles.input}
              value={cooldownMin}
              onChange={(e) => setCooldownMin(Number(e.target.value))}
            />
          </label>
        </div>

        <div className={styles.chipRow} role="group" aria-label="提醒类别开关">
          <button
            type="button"
            className={styles.chip}
            data-active={sedentaryOn}
            aria-pressed={sedentaryOn}
            onClick={() => setSedentaryOn((v) => !v)}
          >
            {sedentaryOn ? '●' : '○'} 久坐提醒
          </button>
          <button
            type="button"
            className={styles.chip}
            data-active={sleepOn}
            aria-pressed={sleepOn}
            onClick={() => setSleepOn((v) => !v)}
          >
            {sleepOn ? '●' : '○'} 晚睡提醒
          </button>
          <button
            type="button"
            className={styles.chip}
            data-active={waterOn}
            aria-pressed={waterOn}
            onClick={() => setWaterOn((v) => !v)}
          >
            {waterOn ? '●' : '○'} 饮水提醒
          </button>
          <button
            type="button"
            className={styles.chip}
            data-active={scheduleOn}
            aria-pressed={scheduleOn}
            onClick={() => setScheduleOn((v) => !v)}
          >
            {scheduleOn ? '●' : '○'} 日程提醒
          </button>
        </div>
      </section>

      {/* 3.5 实时联网搜索与回答全息意境可视化（v0.4.0） */}
      <section className={styles.section} aria-label="实时联网搜索与全息可视化">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>实时联网搜索与回答全息可视化</h3>
          <span className={styles.sectionMeta}>
            {webSearchStatus?.providers?.length
              ? `引擎：${webSearchStatus.providers.join(' / ')}`
              : '默认免 Key 国内多引擎'}
          </span>
        </div>

        <div className={styles.chipRow}>
          <button
            type="button"
            className={styles.chip}
            data-active={webSearchOn}
            aria-pressed={webSearchOn}
            onClick={() => setWebSearchOn((v) => !v)}
          >
            {webSearchOn ? '● 实时联网搜索（已开启）' : '○ 实时联网搜索（已暂停）'}
          </button>
          <button
            type="button"
            className={styles.chip}
            data-active={visualAiImageOn}
            aria-pressed={visualAiImageOn}
            onClick={() => setVisualAiImageOn((v) => !v)}
          >
            {visualAiImageOn ? '● Tier 3 意境配图（已开启）' : '○ Tier 3 意境配图（仅全息矢量）'}
          </button>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>
              博查搜索 Key（可选{settings?.bocha_api_key_configured ? ` · 已配置 ${settings.bocha_api_key_hint}` : ''}）
            </span>
            <input
              type="password"
              className={styles.input}
              placeholder="留空走内置免 Key 国内多引擎"
              value={bochaKey}
              onChange={(e) => setBochaKey(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>自建 SearXNG 地址（可选）</span>
            <input
              type="url"
              className={styles.input}
              placeholder="如 http://your-vps:8080"
              value={searxngUrl}
              onChange={(e) => setSearxngUrl(e.target.value)}
            />
          </label>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>生图接口地址（Tier 3）</span>
            <input
              type="url"
              className={styles.input}
              placeholder="https://api.tken.lol/v1/images/generations"
              value={visualImageUrl}
              onChange={(e) => setVisualImageUrl(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>生图模型</span>
            <input
              type="text"
              className={styles.input}
              value={visualImageModel}
              onChange={(e) => setVisualImageModel(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>
              生图 Key{settings?.visual_image_api_key_configured ? ` · ${settings.visual_image_api_key_hint}` : ''}
            </span>
            <input
              type="password"
              className={styles.input}
              placeholder="留空保持当前配置"
              value={visualImageKey}
              onChange={(e) => setVisualImageKey(e.target.value)}
            />
          </label>
        </div>
      </section>

      {/* 3.6 全息声学系统与全自动记忆训练策略（v0.5.0） */}
      <section className={styles.section} aria-label="全息声学与记忆训练策略">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>全息声学音效（Tone.js + uisfx）与记忆自动训练</h3>
          <span className={styles.sectionMeta}>TTS 播报时自动闪避 -10 dB</span>
        </div>

        <div className={styles.chipRow}>
          <button
            type="button"
            className={styles.chip}
            data-active={sfxEnabled}
            aria-pressed={sfxEnabled}
            onClick={() => {
              const next = !sfxEnabled;
              setSfxEnabled(next);
              soundEngine.setPreferences({ enabled: next });
              if (next) {
                void soundEngine.unlock().then(() => soundEngine.play('toggle_on'));
              }
            }}
          >
            {sfxEnabled ? '● 界面与开屏音效（已开启）' : '○ 界面与开屏音效（已关闭）'}
          </button>
          <button
            type="button"
            className={styles.chip}
            data-active={memAutoTrain}
            aria-pressed={memAutoTrain}
            onClick={() => {
              soundEngine.play(memAutoTrain ? 'toggle_off' : 'toggle_on');
              setMemAutoTrain((v) => !v);
            }}
          >
            {memAutoTrain ? '● 记忆全自动巡检训练（已开启）' : '○ 记忆全自动巡检训练（已暂停）'}
          </button>
        </div>

        <div className={styles.grid3}>
          <label className={styles.field}>
            <span className={styles.label}>声学音色主题</span>
            <select
              className={styles.select}
              value={sfxTheme}
              onChange={(e) => {
                const next = e.target.value as SfxTheme;
                setSfxTheme(next);
                soundEngine.setPreferences({ theme: next });
                if (next !== 'off') {
                  void soundEngine.unlock().then(() => soundEngine.play('select'));
                }
              }}
            >
              <option value="tassel_holo">流苏全息（默认 · 电影级开屏 + 全息微响）</option>
              <option value="crystal_minimal">极简冰晶（清澈玻璃微触）</option>
              <option value="alerts_only">仅关键提示（开屏 / 记忆 / 提醒）</option>
              <option value="off">全部静默</option>
            </select>
          </label>

          <label className={styles.field}>
            <span className={styles.label}>
              音效音量（{Math.round(sfxVolume * 100)}%）
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.04}
              value={sfxVolume}
              onChange={(e) => {
                const next = Number(e.target.value);
                setSfxVolume(next);
                soundEngine.setPreferences({ volume: next });
              }}
              style={{ width: '100%', accentColor: 'var(--hud-accent)' }}
            />
          </label>

          <label className={styles.field}>
            <span className={styles.label}>记忆自动训练强度</span>
            <select
              className={styles.select}
              value={memTrainIntensity}
              onChange={(e) =>
                setMemTrainIntensity(e.target.value as 'high' | 'balanced' | 'eco')
              }
            >
              <option value="high">高强度全检（推荐 · 10 轮 + 对抗盲区自愈）</option>
              <option value="balanced">均衡模式（5 轮 + 数据蒸馏）</option>
              <option value="eco">轻量化（3 轮在线增量）</option>
            </select>
          </label>
        </div>

        <div className={styles.rowBetween}>
          <label className={styles.field} style={{ maxWidth: '180px' }}>
            <span className={styles.label}>巡检训练周期（分钟）</span>
            <input
              type="number"
              min={5}
              max={720}
              className={styles.input}
              value={memTrainIntervalMin}
              onChange={(e) => setMemTrainIntervalMin(Number(e.target.value))}
            />
          </label>

          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.play('globe_wake'));
              }}
            >
              试听流苏和弦
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => {
                void soundEngine.unlock().then(() => soundEngine.play('memory_saved'));
              }}
            >
              试听突触记忆音
            </button>
            {onReplayBootRitual && (
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={() => {
                  void soundEngine.unlock();
                  onReplayBootRitual();
                }}
              >
                重播开屏仪式（含全套音效）
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 4. 系统管家安全白名单与开机自启 */}
      <section className={styles.section} aria-label="软件白名单与开机自启">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>管家软件白名单与自启</h3>
          <span className={styles.sectionMeta}>
            已授权 {allowedApps.length} 项
          </span>
        </div>

        <div className={styles.chipRow} role="group" aria-label="允许启停的软件白名单">
          {(settings?.available_apps ?? []).map((app) => {
            const active = allowedApps.includes(app.id);
            return (
              <button
                key={app.id}
                type="button"
                className={styles.chip}
                data-active={active}
                aria-pressed={active}
                onClick={() => toggleAllowedApp(app.id)}
              >
                {active ? '✓' : '+'} {app.label}
              </button>
            );
          })}
        </div>

        <div className={styles.rowBetween}>
          <button
            type="button"
            className={styles.chip}
            data-active={autostart}
            aria-pressed={autostart}
            onClick={() => setAutostart((v) => !v)}
          >
            {autostart ? '● 开机自动启动（已开启）' : '○ 开机自动启动（未开启）'}
          </button>
          <span className={styles.itemMeta}>
            {settings?.autostart_supported
              ? '写入当前用户系统启动项（macOS LaunchAgents / Windows Run）'
              : '当前平台仅保存偏好'}
          </span>
        </div>

        <div className={styles.rowBetween}>
          <div className={styles.row}>
            <span className={styles.itemMeta}>
              数据目录：{settings?.data_dir || 'data/'}
            </span>
            {inDesktop && (
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() => void openDesktopDataDir()}
              >
                {desktopPlatform === 'windows'
                  ? '在资源管理器中打开'
                  : desktopPlatform === 'macos'
                    ? '在 Finder 打开'
                    : '打开数据目录'}
              </button>
            )}
          </div>
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={saving}
          >
            {saving ? '保存中…' : '保存全部设置'}
          </button>
        </div>
      </section>
    </form>
  );
}

function MobileSync() {
  const [url,setUrl] = useState(getApiBaseUrl);
  const [error,setError] = useState('');
  return <section className={styles.section}>
    <label className={styles.field}>移动端远端大脑地址
      <input className={styles.input} type="url" value={url} placeholder="https://…" onChange={e=>setUrl(e.target.value)} />
    </label>
    <div className={styles.row}>
      <button type="button" className={styles.btnSecondary} onClick={()=>{
        try { setCustomApiBaseUrl(url); location.reload(); }
        catch { setError('请填写有效的 HTTP 或 HTTPS 服务地址'); }
      }}>保存并重新连接</button>
      <button type="button" className={styles.btnSecondary} onClick={()=>window.dispatchEvent(new Event('dongchen-check-mobile'))}>立即检查移动端远程更新</button>
    </div>
    {error && <div role="alert">{error}</div>}
  </section>;
}

const betaCounts = {recall_episodes:'召回样本',training_runs:'训练轮次',diagnostic_issues:'自检异常',dialogue_samples:'对话样本',log_lines:'日志行数'} as const;
function BetaSection() {
  const [status,setStatus] = useState<BetaTelemetryStatus>();
  const [tester,setTester] = useState('');
  const [note,setNote] = useState('');
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  useEffect(()=>{
    let active = true;
    const refresh = (first=false) => fetchBetaTelemetryStatus().then(s=>{
      if (!active) return;
      setStatus(s);
      if (first) setTester(s.tester_id);
      else setTester(old => old || s.tester_id);
    }).catch(()=>{if (active) setNotice('暂时无法读取内测状态，请检查服务连接。');});
    void refresh(true);
    const timer = window.setInterval(()=>void refresh(),30000);
    return ()=>{active=false; clearInterval(timer);};
  },[]);
  async function run(action:'save'|'export'|'submit', patch:SettingsPatchPayload={}) {
    if (!status || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const id = tester.trim() || status.tester_id;
      if (action==='save' || id!==status.tester_id) await updateSettings({...patch,beta_tester_id:id});
      const opts = {includeChat:status.include_chat, includeLogs:status.include_logs};
      if (action==='export') {
        const bundle = await exportBetaTelemetryBundle(opts);
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(bundle,null,2)],{type:'application/json'}));
        link.download = `dongchen-beta-training-${id}.json`;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),10000);
        setNotice('训练包已生成。');
      } else if (action==='submit') {
        const result = await submitBetaTelemetry({...opts,note:note.trim() || undefined});
        if (!result.ok) throw new Error(result.error || '请检查云端回传配置');
        setNotice(`提交成功 · ${result.submission_id} · ${result.bytes_sent} 字节`);
      } else setNotice('内测设置已保存');
      const next = await fetchBetaTelemetryStatus();
      setStatus(next);
      setTester(next.tester_id);
    } catch (err) { setNotice(`操作未完成：${err instanceof Error ? err.message : '请检查连接后重试'}`); }
    finally { setBusy(false); }
  }
  return <section className={styles.section}>
    <h3 className={styles.sectionTitle}>内测训练数据与日志回传</h3>
    {status && <>
      <label className={styles.field}>beta_tester_id
        <input className={styles.input} disabled={busy} value={tester} onChange={e=>setTester(e.target.value)} />
      </label>
      <div className={styles.row}>
        <button className={styles.btnSecondary} type="button" disabled={busy} onClick={()=>void run('save')}>保存测试编号</button>
        {(Object.keys(betaCounts) as (keyof typeof betaCounts)[]).map(k=><span key={k} className={styles.badge}>{betaCounts[k]} {status.counts[k]}</span>)}
      </div>
      <p className={styles.itemMeta}>上次提交时间：{status.last_submitted_at || '暂无'} · 提交编号：{status.last_submission_id || '暂无'}</p>
      <div className={styles.row}>{([['enabled','beta_telemetry_enabled','开启定时自动回传'],['include_chat','beta_include_chat','包含脱敏对话样本'],['include_logs','beta_include_logs','包含脱敏诊断日志']] as const).map(([key,field,label])=>
        <button key={key} type="button" disabled={busy} className={styles.chip} aria-pressed={status[key]} data-active={status[key]} onClick={()=>void run('save',{[field]:!status[key]})}>{label}</button>)}</div>
      <label className={styles.field}>内测备注<input className={styles.input} placeholder="问题说明（选填）" value={note} onChange={e=>setNote(e.target.value)} /></label>
      <div className={styles.row}>
        <button type="button" className={styles.btnSecondary} disabled={busy} onClick={()=>void run('export')}>导出本地训练包 (JSON)</button>
        <button type="button" className={styles.btnPrimary} disabled={busy} onClick={()=>void run('submit')}>立即提交至云端服务器</button>
      </div>
    </>}
    <div role="status">{notice || status?.last_error}</div>
  </section>;
}
