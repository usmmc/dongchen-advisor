import { useCallback, useEffect, useState } from 'react';
import {
  createHealthCheckin,
  deleteHealthCheckin,
  fetchHealthSummary
} from '../../services/api';
import type {
  HealthCheckinRecord,
  HealthKind,
  HealthSummaryResponse
} from '../../types/dongchen';
import { PlusIcon, UndoIcon } from '../Icons';
import styles from './Panels.module.css';

interface HealthPanelProps {
  refreshKey: number;
}

const RECENT_STORAGE_KEY = 'dongchen_recent_health_checkins';

const KIND_LABELS: Record<HealthKind, { label: string; unit: string }> = {
  water: { label: '喝水', unit: '杯' },
  exercise: { label: '运动', unit: '分钟' },
  stretch: { label: '久坐活动', unit: '次' },
  sleep: { label: '作息睡眠', unit: '小时' }
};

function loadRecentCheckins(): HealthCheckinRecord[] {
  try {
    const raw = window.sessionStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as HealthCheckinRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveRecentCheckins(items: HealthCheckinRecord[]): void {
  try {
    window.sessionStorage.setItem(
      RECENT_STORAGE_KEY,
      JSON.stringify(items.slice(0, 12))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function HealthPanel({ refreshKey }: HealthPanelProps) {
  const [summary, setSummary] = useState<HealthSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKind, setBusyKind] = useState<HealthKind | null>(null);
  const [undoBusyId, setUndoBusyId] = useState<number | null>(null);
  const [recentLogs, setRecentLogs] = useState<HealthCheckinRecord[]>(() =>
    loadRecentCheckins()
  );
  const [customDate, setCustomDate] = useState('');
  const [notice, setNotice] = useState<{
    level: 'ok' | 'error';
    text: string;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchHealthSummary(7);
      setSummary(res);
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? err.message : '读取健康统计失败'
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshKey]);

  const handleCheckin = async (kind: HealthKind, value: number) => {
    if (busyKind) return;
    setBusyKind(kind);
    setNotice(null);
    try {
      const record = await createHealthCheckin({
        kind,
        value,
        date: customDate.trim() || undefined
      });
      setRecentLogs((prev) => {
        const next = [record, ...prev.filter((r) => r.id !== record.id)].slice(
          0,
          10
        );
        saveRecentCheckins(next);
        return next;
      });
      await loadSummary();
      const meta = KIND_LABELS[kind];
      setNotice({
        level: 'ok',
        text: `已打卡：${meta.label} +${value} ${meta.unit}（可随时在下方撤销）。`
      });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `打卡失败：${err.message}` : '打卡失败'
      });
    } finally {
      setBusyKind(null);
    }
  };

  const handleUndo = async (id: number) => {
    if (undoBusyId !== null) return;
    setUndoBusyId(id);
    setNotice(null);
    try {
      await deleteHealthCheckin(id);
      setRecentLogs((prev) => {
        const next = prev.filter((item) => item.id !== id);
        saveRecentCheckins(next);
        return next;
      });
      await loadSummary();
      setNotice({ level: 'ok', text: '已撤销该次健康打卡记录。' });
    } catch (err: unknown) {
      setNotice({
        level: 'error',
        text: err instanceof Error ? `撤销失败：${err.message}` : '撤销失败'
      });
    } finally {
      setUndoBusyId(null);
    }
  };

  const today = summary?.today;
  const targets = summary?.targets ?? { water: 8, exercise: 30, stretch: 4 };
  const pct = (val: number, target: number) =>
    Math.min(100, Math.round((val / Math.max(1, target)) * 100));

  return (
    <div className={styles.panelStack} data-panel="health">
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

      {/* 1. 今日目标进度 */}
      <section className={styles.section} aria-label="今日健康进度">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>
            今日健康进度（{today?.date ?? '加载中'}）
          </h3>
          <span className={styles.sectionMeta}>本地 SQLite 记录</span>
        </div>

        {loading && !today ? (
          <div className={styles.emptyState}>正在加载健康打卡数据…</div>
        ) : (
          <>
            <div className={styles.progressBlock}>
              <div className={styles.rowBetween}>
                <span className={styles.label}>喝水</span>
                <span className={styles.trendNumbers} data-metric="water">
                  {today?.water ?? 0} / {targets.water} 杯
                </span>
              </div>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-label="今日喝水进度"
                aria-valuenow={today?.water ?? 0}
                aria-valuemax={targets.water}
              >
                <div
                  className={styles.progressFill}
                  style={{ width: `${pct(today?.water ?? 0, targets.water)}%` }}
                />
              </div>
            </div>

            <div className={styles.progressBlock}>
              <div className={styles.rowBetween}>
                <span className={styles.label}>运动时长</span>
                <span className={styles.trendNumbers} data-metric="exercise">
                  {today?.exercise ?? 0} / {targets.exercise} 分钟
                </span>
              </div>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-label="今日运动进度"
                aria-valuenow={today?.exercise ?? 0}
                aria-valuemax={targets.exercise}
              >
                <div
                  className={`${styles.progressFill} ${styles.progressFillOk}`}
                  style={{
                    width: `${pct(today?.exercise ?? 0, targets.exercise)}%`
                  }}
                />
              </div>
            </div>

            <div className={styles.progressBlock}>
              <div className={styles.rowBetween}>
                <span className={styles.label}>久坐活动</span>
                <span className={styles.trendNumbers} data-metric="stretch">
                  {today?.stretch ?? 0} / {targets.stretch} 次
                </span>
              </div>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-label="今日久坐活动进度"
                aria-valuenow={today?.stretch ?? 0}
                aria-valuemax={targets.stretch}
              >
                <div
                  className={`${styles.progressFill} ${styles.progressFillThink}`}
                  style={{
                    width: `${pct(today?.stretch ?? 0, targets.stretch)}%`
                  }}
                />
              </div>
            </div>

            {/* 快捷一键打卡 */}
            <div className={styles.row}>
              <button
                type="button"
                className={styles.btnPrimary}
                disabled={busyKind !== null}
                onClick={() => void handleCheckin('water', 1)}
              >
                <PlusIcon size={12} />
                <span>{busyKind === 'water' ? '打卡中…' : '喝水 +1'}</span>
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busyKind !== null}
                onClick={() => void handleCheckin('exercise', 15)}
              >
                <PlusIcon size={12} />
                <span>运动 +15 分</span>
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busyKind !== null}
                onClick={() => void handleCheckin('stretch', 1)}
              >
                <PlusIcon size={12} />
                <span>活动 +1</span>
              </button>
              <button
                type="button"
                className={styles.btnSecondary}
                disabled={busyKind !== null}
                onClick={() => void handleCheckin('sleep', 8)}
              >
                <span>记录睡眠 8h</span>
              </button>
            </div>

            <div className={styles.rowBetween}>
              <label className={styles.label} htmlFor="health-backfill-date">
                补录日期（留空为今天）
              </label>
              <input
                id="health-backfill-date"
                type="date"
                className={styles.input}
                style={{ width: '150px', flex: '0 0 auto' }}
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
              />
            </div>
          </>
        )}
      </section>

      {/* 2. 最近打卡与一键撤销 */}
      <section className={styles.section} aria-label="最近打卡与撤销">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>最近打卡（可撤销误点）</h3>
          <span className={styles.sectionMeta}>{recentLogs.length} 条</span>
        </div>

        {recentLogs.length === 0 ? (
          <div className={styles.emptyState}>
            本次尚未点击打卡。也可以直接在底部输入框对东辰说“刚喝了一杯水”自动入库。
          </div>
        ) : (
          <div className={styles.list}>
            {recentLogs.map((log) => {
              const meta = KIND_LABELS[log.kind] ?? {
                label: log.kind,
                unit: ''
              };
              return (
                <div
                  key={log.id}
                  className={styles.itemCard}
                  data-checkin-id={log.id}
                >
                  <div className={styles.rowBetween}>
                    <div className={styles.row}>
                      <span className={`${styles.badge} ${styles.badgeOk}`}>
                        {meta.label} +{log.value} {meta.unit}
                      </span>
                      <span className={styles.itemMeta}>
                        {log.created_at.replace('T', ' ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      className={styles.btnGhost}
                      disabled={undoBusyId === log.id}
                      onClick={() => void handleUndo(log.id)}
                    >
                      <UndoIcon size={12} />
                      <span>{undoBusyId === log.id ? '撤销中…' : '撤销'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. 7 日简明趋势 */}
      <section className={styles.section} aria-label="7 日健康趋势">
        <div className={styles.sectionHeader}>
          <h3 className={styles.sectionTitle}>近 7 日健康趋势</h3>
          <span className={styles.sectionMeta}>水 / 动 / 伸</span>
        </div>

        {!summary || summary.daily.length === 0 ? (
          <div className={styles.emptyState}>暂无近 7 日历史趋势数据。</div>
        ) : (
          <div className={styles.list}>
            {[...summary.daily].reverse().map((day) => {
              const score = Math.round(
                (pct(day.water, targets.water) +
                  pct(day.exercise, targets.exercise) +
                  pct(day.stretch, targets.stretch)) /
                  3
              );
              return (
                <div key={day.date} className={styles.trendRow}>
                  <span className={styles.trendDate}>{day.date.slice(5)}</span>
                  <div className={styles.progressTrack} aria-hidden="true">
                    <div
                      className={`${styles.progressFill} ${
                        score >= 70 ? styles.progressFillOk : ''
                      }`}
                      style={{ width: `${score}%` }}
                    />
                  </div>
                  <span className={styles.trendNumbers}>
                    {day.water}杯 · {day.exercise}分 · {day.stretch}次
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
