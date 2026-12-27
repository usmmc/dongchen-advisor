import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { soundEngine } from '../../lib/soundEngine';
import {
  clearAllMemories,
  createMemory,
  deleteMemory,
  exportMemories,
  fetchMemories,
  fetchMemoryForest,
  fetchMemoryTrainingStatus,
  fetchProfile,
  rollbackMemoryWeights,
  submitAnticipationFeedback,
  testMemoryRecall,
  triggerMemoryTrainingRun,
  triggerSleepConsolidation,
  updateMemory,
  updateProfile,
  wipeMemoryNeuron
} from '../../services/api';
import type {
  MemoryCategory,
  MemoryForestResponse,
  MemoryItem,
  MemoryRecallResponse,
  MemoryTrainingStatusResponse,
  UserProfile
} from '../../types/dongchen';
import {
  DownloadIcon,
  EditIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon
} from '../Icons';
import styles from './Panels.module.css';

interface MemoryPanelProps {
  refreshKey: number;
}

const CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
  { value: 'preference', label: '偏好' },
  { value: 'taboo', label: '忌口' },
  { value: 'date', label: '日期' },
  { value: 'event', label: '事件' },
  { value: 'fact', label: '事实' }
];

const CATEGORY_LABEL_MAP: Record<MemoryCategory, string> = {
  preference: '偏好',
  taboo: '忌口',
  date: '日期',
  event: '事件',
  fact: '事实'
};

function parseTags(raw: string): string[] {
  return raw
    .split(/[,，、\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function MemoryPanel({ refreshKey }: MemoryPanelProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [nickname, setNickname] = useState('');
  const [city, setCity] = useState('');
  const [dietaryText, setDietaryText] = useState('');
  const [taboosText, setTaboosText] = useState('');
  const [routinesText, setRoutinesText] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [forest, setForest] = useState<MemoryForestResponse | null>(null);
  const [trainingStatus, setTrainingStatus] =
    useState<MemoryTrainingStatusResponse | null>(null);
  const [trainingNow, setTrainingNow] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);
  const [recallQuery, setRecallQuery] = useState('');
  const [recallResult, setRecallResult] = useState<MemoryRecallResponse | null>(null);
  const [recalling, setRecalling] = useState(false);
  const [consolidating, setConsolidating] = useState(false);
  const [showDormant, setShowDormant] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MemoryCategory | ''>('');

  const [newCategory, setNewCategory] = useState<MemoryCategory>('preference');
  const [newContent, setNewContent] = useState('');
  const [newImportance, setNewImportance] = useState(3);
  const [newTags, setNewTags] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editCategory, setEditCategory] = useState<MemoryCategory>('fact');
  const [editContent, setEditContent] = useState('');
  const [editImportance, setEditImportance] = useState(3);

  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const [notice, setNotice] = useState<{
    level: 'ok' | 'error';
    text: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prof, mems, forestData, trainData] = await Promise.all([
        fetchProfile(),
        fetchMemories({ category: categoryFilter, q: searchQuery }),
        fetchMemoryForest().catch(() => null),
        fetchMemoryTrainingStatus().catch(() => null)
      ]);
      setProfile(prof);
      setNickname(prof.nickname ?? '');
      setCity(prof.city ?? '');
      setDietaryText((prof.dietary_preferences ?? []).join('、'));
      setTaboosText((prof.taboos ?? []).join('、'));
      setRoutinesText((prof.routines ?? []).join('、'));
      setMemories(mems);
      setForest(forestData);
      setTrainingStatus(trainData);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '加载记忆档案失败'
      });
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, searchQuery]);

  const handleRunHighIntensityTraining = async () => {
    if (trainingNow) return;
    setTrainingNow(true);
    setNotice(null);
    soundEngine.play('select');
    try {
      const run = await triggerMemoryTrainingRun({ intensity: 'high' });
      const [latestForest, latestTrain, latestMems] = await Promise.all([
        fetchMemoryForest().catch(() => null),
        fetchMemoryTrainingStatus().catch(() => null),
        fetchMemories({ category: categoryFilter, q: searchQuery }).catch(() => null)
      ]);
      if (latestForest) setForest(latestForest);
      if (latestTrain) setTrainingStatus(latestTrain);
      if (latestMems) setMemories(latestMems);
      soundEngine.play('training_done');
      setNotice({
        level: 'ok',
        text:
          run.summary ||
          `高强度全自动训练完成：发现隐患 ${run.issues_found} 项 · 自动修复 ${run.issues_fixed} 项 · ${run.promoted ? `权重已晋升至 v${run.weight_version ?? ''}` : '保持当前最优权重'}`
      });
    } catch (err: unknown) {
      soundEngine.play('error');
      setNotice({
        level: 'error',
        text: err instanceof Error ? `高强度记忆训练失败：${err.message}` : '高强度记忆训练失败'
      });
    } finally {
      setTrainingNow(false);
    }
  };

  const handleRollbackWeights = async (version?: number) => {
    if (rollingBack) return;
    setRollingBack(true);
    setNotice(null);
    try {
      const res = await rollbackMemoryWeights(version ? { version } : undefined);
      const latestTrain = await fetchMemoryTrainingStatus().catch(() => null);
      if (latestTrain) setTrainingStatus(latestTrain);
      soundEngine.play('select');
      setNotice({
        level: 'ok',
        text:
          res.message ||
          `已原子回滚至学习权重 v${res.active_weight_version ?? version ?? 1}。`
      });
    } catch (err: unknown) {
      soundEngine.play('error');
      setNotice({
        level: 'error',
        text: err instanceof Error ? `权重回滚失败：${err.message}` : '权重回滚失败'
      });
    } finally {
      setRollingBack(false);
    }
  };

  const handleRunSleepConsolidation = async () => {
    if (consolidating) return;
    setConsolidating(true);
    setNotice(null);
    try {
      const report = await triggerSleepConsolidation();
      const latest = await fetchMemoryForest().catch(() => null);
      if (latest) setForest(latest);
      setNotice({
        level: 'ok',
        text: `Sleep-Time 整理完成：补齐向量 ${report.backfilled} · 衰减 ${report.decayed} · 习惯 ${report.habits_updated} · 新增预判 ${report.anticipations_created}${report.split_trees.length > 0 ? ` · 新分裂子树 ${report.split_trees.join(', ')}` : ''}`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `夜间整理执行失败：${err.message}` : '夜间整理执行失败'
      });
    } finally {
      setConsolidating(false);
    }
  };

  const handleRecallTest = async (e: FormEvent) => {
    e.preventDefault();
    const q = recallQuery.trim();
    if (!q || recalling) return;
    setRecalling(true);
    setNotice(null);
    try {
      const res = await testMemoryRecall(q);
      setRecallResult(res);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `指向器召回测试失败：${err.message}` : '指向器召回测试失败'
      });
    } finally {
      setRecalling(false);
    }
  };

  const handleAnticipationFeedback = async (
    triggerId: string,
    feedback: 'accepted' | 'dismissed'
  ) => {
    try {
      await submitAnticipationFeedback(triggerId, feedback);
      const latest = await fetchMemoryForest().catch(() => null);
      if (latest) setForest(latest);
      setNotice({
        level: 'ok',
        text:
          feedback === 'accepted'
            ? '已采纳该预判，东辰将适当降低同类提醒的打扰成本权重。'
            : '已记录忽略反馈，东辰将自动调高同类打扰阈值，减少打扰。'
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `提交反馈失败：${err.message}` : '提交反馈失败'
      });
    }
  };

  const handleWipeDormantNeuron = async (neuronId: string) => {
    try {
      await wipeMemoryNeuron(neuronId);
      const latest = await fetchMemoryForest().catch(() => null);
      if (latest) setForest(latest);
      setNotice({ level: 'ok', text: '已彻底抹除该休眠神经元及其关联纤维。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `彻底抹除失败：${err.message}` : '彻底抹除失败'
      });
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    setNotice(null);
    try {
      const updated = await updateProfile({
        nickname: nickname.trim() || null,
        city: city.trim() || null,
        dietary_preferences: parseTags(dietaryText),
        taboos: parseTags(taboosText),
        routines: parseTags(routinesText)
      });
      setProfile(updated);
      setNotice({ level: 'ok', text: '已保存用户画像与偏好设置。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `保存失败：${err.message}` : '保存画像失败'
      });
    } finally {
      setProfileSaving(false);
    }
  };

  const handleAddMemory = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newContent.trim();
    if (!trimmed || adding) return;
    setAdding(true);
    setNotice(null);
    try {
      const created = await createMemory({
        category: newCategory,
        content: trimmed,
        importance: newImportance,
        tags: parseTags(newTags),
        source: 'manual'
      });
      setMemories((prev) => [created, ...prev]);
      setNewContent('');
      setNewTags('');
      setNotice({ level: 'ok', text: `已添加记忆：「${created.content}」` });
      void fetchMemoryForest().then((latest) => setForest(latest)).catch(() => {});
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `添加失败：${err.message}` : '添加记忆失败'
      });
    } finally {
      setAdding(false);
    }
  };

  const startEdit = (item: MemoryItem) => {
    setEditingId(item.id);
    setEditCategory(item.category);
    setEditContent(item.content);
    setEditImportance(item.importance);
  };

  const handleSaveEdit = async (id: number) => {
    const trimmed = editContent.trim();
    if (!trimmed) return;
    setNotice(null);
    try {
      const updated = await updateMemory(id, {
        category: editCategory,
        content: trimmed,
        importance: editImportance
      });
      setMemories((prev) => prev.map((m) => (m.id === id ? updated : m)));
      setEditingId(null);
      setNotice({ level: 'ok', text: '已更新该条记忆。' });
      void fetchMemoryForest().then((latest) => setForest(latest)).catch(() => {});
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `更新失败：${err.message}` : '更新记忆失败'
      });
    }
  };

  const handleDeleteMemory = async (id: number) => {
    setNotice(null);
    try {
      await deleteMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
      setNotice({ level: 'ok', text: '已删除该条记忆，后续对话不再引用。' });
      void fetchMemoryForest().then((latest) => setForest(latest)).catch(() => {});
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `删除失败：${err.message}` : '删除记忆失败'
      });
    }
  };

  const handleClearAll = async () => {
    setClearing(true);
    setNotice(null);
    try {
      await clearAllMemories();
      setMemories([]);
      setConfirmClear(false);
      setNotice({ level: 'ok', text: '已清空全部长期记忆条目。' });
      void fetchMemoryForest().then((latest) => setForest(latest)).catch(() => {});
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `清空失败：${err.message}` : '清空记忆失败'
      });
    } finally {
      setClearing(false);
    }
  };

  const handleExportJson = async () => {
    setNotice(null);
    try {
      const data = await exportMemories();
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dongchen-memories-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice({
        level: 'ok',
        text: `已导出画像与 ${data.memories.length} 条记忆 JSON。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `导出失败：${err.message}` : '导出 JSON 失败'
      });
    }
  };

  return (
    <div className={styles.panelStack} data-panel="memory">
      {notice && (
        <div
          className={`${styles.statusBar} ${
            notice.level === 'ok' ? styles.statusOk : styles.statusError
          }`}
          role={notice.level === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}

      {/* 0. 神经时态认知记忆森林 & 主动预判雷达 */}
      {forest && (
        <section className={styles.section} aria-label="神经时态记忆森林与主动预判雷达">
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>神经时态记忆森林 · 预判雷达</h3>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={consolidating}
              onClick={() => void handleRunSleepConsolidation()}
            >
              <RefreshIcon size={12} />
              <span>{consolidating ? 'Sleep-Time 整理中…' : '立即 Sleep-Time 整理'}</span>
            </button>
          </div>

          <div className={styles.chipRow}>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              记忆树 {forest.trees.length} 棵
            </span>
            <span className={`${styles.badge} ${styles.badgeOk}`}>
              活跃神经元 {forest.summary.active_neurons}
            </span>
            <span className={styles.badge}>
              休眠连锁端 {forest.summary.dormant_neurons}
            </span>
            <span className={styles.badge}>
              神经纤维 {forest.summary.total_fibers}
            </span>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              A-MEM 预热 {forest.summary.primed_capsules}
            </span>
            <span className={`${styles.badge} ${styles.badgeWarn}`}>
              待触发预判 {forest.summary.pending_triggers}
            </span>
          </div>

          {/* 领域记忆树分布 */}
          <div className={styles.chipRow}>
            {forest.trees.map((tree) => (
              <span key={tree.id} className={styles.badge}>
                {tree.name} · {tree.neuron_count} 节点 (v{tree.tree_version})
              </span>
            ))}
          </div>

          {/* 主动预判触发队列（带采纳/忽略闭环反馈） */}
          {forest.anticipations.length > 0 && (
            <div className={styles.list}>
              {forest.anticipations.slice(0, 4).map((item) => (
                <article key={item.id} className={styles.itemCard}>
                  <div className={styles.rowBetween}>
                    <div className={styles.row}>
                      <span
                        className={`${styles.badge} ${
                          item.should_speak ? styles.badgeOk : styles.badgeWarn
                        }`}
                      >
                        {item.should_speak ? '主动开口达标' : '静默预判'} · 意愿{' '}
                        {item.willingness.toFixed(2)}
                      </span>
                      <span className={styles.itemMeta}>{item.title}</span>
                    </div>
                    <div className={styles.row}>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() => void handleAnticipationFeedback(item.id, 'accepted')}
                      >
                        采纳
                      </button>
                      <button
                        type="button"
                        className={styles.btnGhost}
                        onClick={() => void handleAnticipationFeedback(item.id, 'dismissed')}
                      >
                        忽略
                      </button>
                    </div>
                  </div>
                  <p className={styles.itemText}>{item.spoken_prompt}</p>
                </article>
              ))}
            </div>
          )}

          {/* 指向器多跳联想 & 连锁唤醒快速测试 */}
          <form className={styles.row} onSubmit={(e) => void handleRecallTest(e)}>
            <input
              type="text"
              className={styles.input}
              placeholder="测试指向器联想或连锁唤醒（例：以前喝冰美式 / 下周去杭州）"
              value={recallQuery}
              onChange={(e) => setRecallQuery(e.target.value)}
            />
            <button
              type="submit"
              className={styles.btnSecondary}
              disabled={!recallQuery.trim() || recalling}
            >
              <SearchIcon size={12} />
              <span>{recalling ? '检索中…' : '联想实测'}</span>
            </button>
          </form>

          {recallResult && (
            <div className={styles.itemCard}>
              <div className={styles.rowBetween}>
                <span className={styles.itemMeta}>
                  意图路由：{recallResult.intent} · 耗时 {recallResult.latency_ms} ms ·{' '}
                  {recallResult.primed_hit ? '命中 A-MEM 预热捷径 O(1)' : '实时指向器 PPR 召回'}
                </span>
                <span className={styles.itemMeta}>
                  活跃 {recallResult.active_memories.length} · 连锁唤醒 {recallResult.dormant_chain.length}
                </span>
              </div>
              {recallResult.active_memories.slice(0, 4).map((m) => (
                <p key={m.id} className={styles.itemText}>
                  • [{m.category}] {m.content}
                </p>
              ))}
              {recallResult.dormant_chain.length > 0 && (
                <div className={styles.chipRow}>
                  {recallResult.dormant_chain.map((d) => (
                    <span key={d.id} className={`${styles.badge} ${styles.badgeWarn}`}>
                      连锁唤醒（已失效）：{d.content}
                      {d.superseded_by_content ? ` → 已被「${d.superseded_by_content}」替代` : ''}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Zep 双时态休眠连锁端列表（可随时彻底遗忘） */}
          {forest.dormant_neurons.length > 0 && (
            <div>
              <button
                type="button"
                className={styles.btnGhost}
                onClick={() => setShowDormant((v) => !v)}
              >
                {showDormant
                  ? `收起休眠连锁旧记忆（${forest.dormant_neurons.length}）`
                  : `查看休眠连锁旧记忆（${forest.dormant_neurons.length} 条，平时不干扰现状）`}
              </button>
              {showDormant && (
                <div className={styles.list}>
                  {forest.dormant_neurons.map((d) => (
                    <article key={d.id} className={styles.itemCard}>
                      <div className={styles.rowBetween}>
                        <span className={`${styles.badge} ${styles.badgeWarn}`}>
                          已失效 · 连锁端
                        </span>
                        <button
                          type="button"
                          className={styles.btnGhost}
                          onClick={() => void handleWipeDormantNeuron(d.id)}
                        >
                          <TrashIcon size={12} />
                          <span>彻底遗忘</span>
                        </button>
                      </div>
                      <p className={styles.itemText}>{d.content}</p>
                      {d.superseded_by_content && (
                        <span className={styles.itemMeta}>
                          已被现行记忆替代：{d.superseded_by_content}
                        </span>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* 0.5 全自动高强度记忆训练 · 问题自检与自愈引擎 */}
      {trainingStatus && (
        <section className={styles.section} aria-label="全自动高强度记忆训练与问题自检">
          <div className={styles.sectionHeader}>
            <h3 className={styles.sectionTitle}>全自动高强度训练 · 记忆体检与优化</h3>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={trainingNow}
                onClick={() => void handleRunHighIntensityTraining()}
              >
                <RefreshIcon size={12} />
                <span>{trainingNow ? '高强度体检训练中…' : '立即高强度训练与体检'}</span>
              </button>
              {trainingStatus.active_weight_version > 1 && (
                <button
                  type="button"
                  className={styles.btnGhost}
                  disabled={rollingBack}
                  onClick={() => void handleRollbackWeights()}
                >
                  {rollingBack ? '回滚中…' : '回滚上一版权重'}
                </button>
              )}
            </div>
          </div>

          <div className={styles.chipRow}>
            <span
              className={`${styles.badge} ${
                trainingStatus.auto_train_enabled ? styles.badgeOk : styles.badgeWarn
              }`}
            >
              {trainingStatus.auto_train_enabled
                ? `全自动 ${trainingStatus.intensity.toUpperCase()} · 每 ${trainingStatus.interval_min} 分钟`
                : '自动训练已暂停'}
            </span>
            <span className={`${styles.badge} ${styles.badgeAccent}`}>
              当前学习权重 v{trainingStatus.active_weight_version}
            </span>
            <span className={styles.badge}>
              已发现/自愈隐患 {trainingStatus.total_issues_fixed ?? 0}/
              {trainingStatus.total_issues_found ?? 0}
            </span>
            {typeof trainingStatus.latest_metrics?.recall_at_5 === 'number' && (
              <span className={`${styles.badge} ${styles.badgeOk}`}>
                Recall@5 {(trainingStatus.latest_metrics.recall_at_5 * 100).toFixed(1)}%
              </span>
            )}
            {typeof trainingStatus.latest_metrics?.mrr === 'number' && (
              <span className={styles.badge}>
                MRR {(trainingStatus.latest_metrics.mrr * 100).toFixed(1)}%
              </span>
            )}
            {typeof trainingStatus.latest_metrics?.implicit_slot_acc === 'number' && (
              <span className={`${styles.badge} ${styles.badgeAccent}`}>
                隐式联想 {(trainingStatus.latest_metrics.implicit_slot_acc * 100).toFixed(1)}%
              </span>
            )}
            {typeof trainingStatus.latest_metrics?.taboo_safety_rate === 'number' && (
              <span className={`${styles.badge} ${styles.badgeOk}`}>
                忌口安全 {(trainingStatus.latest_metrics.taboo_safety_rate * 100).toFixed(0)}%
              </span>
            )}
          </div>

          {trainingStatus.recent_issues.length > 0 && (
            <div className={styles.list}>
              {trainingStatus.recent_issues.slice(0, 4).map((iss) => (
                <article key={iss.id} className={styles.itemCard}>
                  <div className={styles.rowBetween}>
                    <div className={styles.row}>
                      <span
                        className={`${styles.badge} ${
                          iss.status === 'fixed' || iss.status === 'resolved'
                            ? styles.badgeOk
                            : styles.badgeWarn
                        }`}
                      >
                        {iss.status === 'fixed' || iss.status === 'resolved' ? '已自动修复' : '待优化'} ·{' '}
                        {iss.issue_type}
                      </span>
                      <span className={styles.itemMeta}>{iss.description}</span>
                    </div>
                  </div>
                  {iss.fix_action && <p className={styles.itemText}>优化措施：{iss.fix_action}</p>}
                </article>
              ))}
            </div>
          )}

          {trainingStatus.recent_runs.length > 0 && (
            <div className={styles.itemCard}>
              <div className={styles.rowBetween}>
                <span className={styles.itemMeta}>
                  最近训练（{trainingStatus.recent_runs[0].mode} ·{' '}
                  {trainingStatus.recent_runs[0].epochs} 轮）
                </span>
                <span className={styles.itemMeta}>
                  {trainingStatus.recent_runs[0].promoted
                    ? `影子评估通过 → v${trainingStatus.recent_runs[0].weight_version ?? trainingStatus.active_weight_version}`
                    : '影子门禁保持原权重'}
                </span>
              </div>
              {trainingStatus.recent_runs[0].summary && (
                <p className={styles.itemText}>{trainingStatus.recent_runs[0].summary}</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* 1. 用户画像编辑 */}
      <form className={styles.section} onSubmit={handleSaveProfile}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>用户画像与偏好</h3>
          <span className={styles.sectionMeta}>
            {profile?.city ? `常驻 ${profile.city}` : '本地 SQLite 持久化'}
          </span>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>称呼</span>
            <input
              type="text"
              className={styles.input}
              placeholder="默认：先生"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>常驻城市</span>
            <input
              type="text"
              className={styles.input}
              placeholder="默认：昆明"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </label>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>忌口（顿号或逗号分隔）</span>
          <input
            type="text"
            className={styles.input}
            placeholder="例如：香菜、不吃辣、戒糖"
            value={taboosText}
            onChange={(e) => setTaboosText(e.target.value)}
          />
        </label>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>饮食偏好</span>
            <input
              type="text"
              className={styles.input}
              placeholder="例如：清淡、米线、咖啡"
              value={dietaryText}
              onChange={(e) => setDietaryText(e.target.value)}
            />
          </label>
          <label className={styles.field}>
            <span className={styles.label}>作息习惯</span>
            <input
              type="text"
              className={styles.input}
              placeholder="例如：23:30 休息、午休 20 分钟"
              value={routinesText}
              onChange={(e) => setRoutinesText(e.target.value)}
            />
          </label>
        </div>

        <div className={styles.rowBetween}>
          <span className={styles.sectionMeta}>偏好和忌口将自动带入陪聊与推荐</span>
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={profileSaving}
          >
            {profileSaving ? '保存中…' : '保存偏好'}
          </button>
        </div>
      </form>

      {/* 2. 手动添加一条记忆 */}
      <form className={styles.section} onSubmit={handleAddMemory}>
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>新增长期记忆</h3>
          <span className={styles.sectionMeta}>随时可编辑或删除</span>
        </div>

        <div className={styles.grid2}>
          <label className={styles.field}>
            <span className={styles.label}>分类</span>
            <select
              className={styles.select}
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.field}>
            <span className={styles.label}>重要度（1–5）</span>
            <select
              className={styles.select}
              value={newImportance}
              onChange={(e) => setNewImportance(Number(e.target.value))}
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {n} 级{n === 5 ? '（核心）' : n === 3 ? '（常规）' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className={styles.field}>
          <span className={styles.label}>记忆内容</span>
          <input
            type="text"
            className={styles.input}
            placeholder="例如：不吃香菜、下周五朋友生日"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
          />
        </label>

        <div className={styles.row}>
          <input
            type="text"
            className={styles.input}
            placeholder="可选标签（逗号分隔）"
            value={newTags}
            onChange={(e) => setNewTags(e.target.value)}
            aria-label="记忆标签"
          />
          <button
            type="submit"
            className={styles.btnPrimary}
            disabled={!newContent.trim() || adding}
          >
            <PlusIcon size={13} />
            <span>{adding ? '添加中…' : '添加记忆'}</span>
          </button>
        </div>
      </form>

      {/* 3. 检索与管理记忆列表 */}
      <section className={styles.section} aria-label="记忆条目列表">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>
            已存记忆（{memories.length} 条）
          </h3>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => void handleExportJson()}
            >
              <DownloadIcon size={12} />
              <span>导出 JSON</span>
            </button>
            {memories.length > 0 && !confirmClear && (
              <button
                type="button"
                className={styles.btnDanger}
                onClick={() => setConfirmClear(true)}
              >
                <TrashIcon size={12} />
                <span>清空记忆</span>
              </button>
            )}
          </div>
        </div>

        {confirmClear && (
          <div className={styles.confirmBox} role="alert">
            <span>确认清空全部长期记忆？此操作不可撤销（用户画像会保留）。</span>
            <div className={styles.row}>
              <button
                type="button"
                className={styles.btnDanger}
                disabled={clearing}
                onClick={() => void handleClearAll()}
              >
                {clearing ? '清空中…' : '确认清空全部记忆'}
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={() => setConfirmClear(false)}
              >
                取消
              </button>
            </div>
          </div>
        )}

        <div className={styles.row}>
          <div className={styles.field}>
            <label className="sr-only" htmlFor="memory-search-input">
              搜索记忆关键词
            </label>
            <input
              id="memory-search-input"
              type="search"
              className={styles.input}
              placeholder="搜索记忆关键词…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={styles.btnSecondary}
            onClick={() => void loadData()}
            aria-label="刷新记忆列表"
          >
            <SearchIcon size={13} />
            <span>筛选</span>
          </button>
        </div>

        <div className={styles.chipRow} role="group" aria-label="按分类筛选记忆">
          <button
            type="button"
            className={styles.chip}
            data-active={categoryFilter === ''}
            onClick={() => setCategoryFilter('')}
          >
            全部
          </button>
          {CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={styles.chip}
              data-active={categoryFilter === opt.value}
              onClick={() => setCategoryFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className={styles.emptyState}>正在读取本地记忆库…</div>
        ) : memories.length === 0 ? (
          <div className={styles.emptyState}>
            暂无匹配的记忆条目。你可以和东辰自然聊天（例如“我不吃香菜”），或在上方手动新增。
          </div>
        ) : (
          <div className={styles.list}>
            {memories.map((item) => {
              const isEditing = editingId === item.id;
              return (
                <article
                  key={item.id}
                  className={styles.itemCard}
                  data-memory-id={item.id}
                >
                  {isEditing ? (
                    <>
                      <div className={styles.grid2}>
                        <select
                          className={styles.select}
                          value={editCategory}
                          onChange={(e) =>
                            setEditCategory(e.target.value as MemoryCategory)
                          }
                          aria-label="编辑记忆分类"
                        >
                          {CATEGORY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <select
                          className={styles.select}
                          value={editImportance}
                          onChange={(e) =>
                            setEditImportance(Number(e.target.value))
                          }
                          aria-label="编辑记忆重要度"
                        >
                          {[5, 4, 3, 2, 1].map((n) => (
                            <option key={n} value={n}>
                              重要度 {n}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        className={styles.input}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        aria-label="编辑记忆内容"
                      />
                      <div className={styles.row}>
                        <button
                          type="button"
                          className={styles.btnPrimary}
                          onClick={() => void handleSaveEdit(item.id)}
                        >
                          保存修改
                        </button>
                        <button
                          type="button"
                          className={styles.btnSecondary}
                          onClick={() => setEditingId(null)}
                        >
                          取消
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className={styles.rowBetween}>
                        <div className={styles.row}>
                          <span
                            className={`${styles.badge} ${
                              item.category === 'taboo'
                                ? styles.badgeDanger
                                : styles.badgeAccent
                            }`}
                          >
                            {CATEGORY_LABEL_MAP[item.category] ?? item.category}
                          </span>
                          <span className={styles.itemMeta}>
                            重要度 {item.importance} ·{' '}
                            {item.source === 'auto' ? '对话自动记下' : '手动添加'}
                          </span>
                        </div>
                        <div className={styles.row}>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => startEdit(item)}
                            aria-label={`编辑记忆：${item.content}`}
                          >
                            <EditIcon size={12} />
                            <span>编辑</span>
                          </button>
                          <button
                            type="button"
                            className={styles.btnGhost}
                            onClick={() => void handleDeleteMemory(item.id)}
                            aria-label={`删除记忆：${item.content}`}
                          >
                            <TrashIcon size={12} />
                            <span>删除</span>
                          </button>
                        </div>
                      </div>
                      <p className={styles.itemText}>{item.content}</p>
                      {item.tags.length > 0 && (
                        <div className={styles.chipRow}>
                          {item.tags.map((tag) => (
                            <span key={tag} className={styles.badge}>
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
