import { useEffect, useState } from 'react';
import { cancelTask, confirmTask, fetchCostSummary } from '../../services/api';
import type {
  CostSummaryResponse,
  TaskProgressEvent,
  TaskRecord,
  TaskStatus
} from '../../types/dongchen';
import { TerminalIcon } from '../Icons';
import styles from './Cards.module.css';

interface TaskConfirmCardProps {
  task: TaskRecord;
  liveProgress?: TaskProgressEvent | null;
  onTaskUpdated?: (updated: TaskRecord) => void;
}

const TOOL_LABELS: Record<string, string> = {
  codex: 'Codex CLI',
  mcode: 'MiniMax Code',
  agy: 'Antigravity CLI'
};

const STATUS_LABELS: Record<TaskStatus, string> = {
  pending_confirmation: '待确认',
  running: '执行中',
  completed: '已完成',
  failed: '执行失败',
  timeout: '已超时终止',
  cancelled: '已取消'
};

function statusPillClass(status: TaskStatus): string {
  if (status === 'completed') return `${styles.pill} ${styles.pillOk}`;
  if (status === 'running' || status === 'pending_confirmation') {
    return `${styles.pill} ${styles.pillWarn}`;
  }
  if (status === 'failed' || status === 'timeout') {
    return `${styles.pill} ${styles.pillDanger}`;
  }
  return styles.pill;
}

export function TaskConfirmCard({
  task,
  liveProgress,
  onTaskUpdated
}: TaskConfirmCardProps) {
  const [record, setRecord] = useState<TaskRecord>(task);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [costSummary, setCostSummary] = useState<CostSummaryResponse | null>(null);

  useEffect(() => {
    setRecord(task);
  }, [task]);

  useEffect(() => {
    let active = true;
    void fetchCostSummary()
      .then((res) => {
        if (active) setCostSummary(res);
      })
      .catch(() => {
        // optional quota display
      });
    return () => {
      active = false;
    };
  }, [record.status]);

  useEffect(() => {
    if (!liveProgress || liveProgress.task_id !== record.id) return;
    setRecord((prev) => ({ ...prev, status: liveProgress.status }));
    setProgressMsg(liveProgress.message);
  }, [liveProgress, record.id]);

  const handleConfirm = async () => {
    if (busy) return;
    setBusy('confirm');
    setErrorText(null);
    setProgressMsg('已确认，正在启动本机受控智能体…');
    setRecord((prev) => ({ ...prev, status: 'running' }));
    try {
      const updated = await confirmTask(record.id, true);
      setRecord(updated);
      setProgressMsg(null);
      onTaskUpdated?.(updated);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '启动任务失败';
      setErrorText(msg);
      setRecord((prev) => ({ ...prev, status: 'failed' }));
    } finally {
      setBusy(null);
    }
  };

  const handleCancel = async () => {
    if (busy) return;
    setBusy('cancel');
    setErrorText(null);
    try {
      const updated =
        record.status === 'pending_confirmation'
          ? await confirmTask(record.id, false)
          : await cancelTask(record.id);
      setRecord(updated);
      setProgressMsg('任务已取消');
      onTaskUpdated?.(updated);
    } catch (err: unknown) {
      setErrorText(err instanceof Error ? err.message : '取消任务失败');
    } finally {
      setBusy(null);
    }
  };

  const quotaHint = (() => {
    if (!costSummary) return '默认超时 120 秒';
    if (record.tool === 'codex') {
      const left = Math.max(
        0,
        costSummary.limits.codexDaily - costSummary.today.codex
      );
      return `今日 Codex 剩余 ${left} / ${costSummary.limits.codexDaily} 次 · 超时 120s`;
    }
    return `今日 CLI 已调用 ${costSummary.today.cli} 次 · 超时 120s`;
  })();

  return (
    <div
      className={styles.taskCard}
      data-card-kind="task-confirm"
      data-task-status={record.status}
      role="region"
      aria-label="办事任务确认与进度卡片"
    >
      <div className={styles.taskTop}>
        <div className={styles.taskTitleRow}>
          <TerminalIcon size={13} />
          <span>拟调用：{TOOL_LABELS[record.tool] ?? record.tool}</span>
        </div>
        <span className={statusPillClass(record.status)}>
          {STATUS_LABELS[record.status]}
        </span>
      </div>

      <p className={styles.taskSummary}>{record.summary}</p>

      <div className={styles.taskMetaRow}>
        <span>{quotaHint}</span>
        <span>任务号 #{record.id.slice(0, 8)}</span>
      </div>

      {progressMsg && record.status === 'running' && (
        <p className={styles.taskProgressNote} role="status">
          实时进度：{progressMsg}
        </p>
      )}

      {record.status === 'pending_confirmation' && (
        <div className={styles.taskActions}>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={busy !== null}
            onClick={() => void handleConfirm()}
          >
            {busy === 'confirm' ? '正在启动…' : '确认执行'}
          </button>
          <button
            type="button"
            className={styles.btnSecondary}
            disabled={busy !== null}
            onClick={() => void handleCancel()}
          >
            取消任务
          </button>
        </div>
      )}

      {record.status === 'running' && (
        <div className={styles.taskActions}>
          <button
            type="button"
            className={styles.btnDanger}
            disabled={busy === 'cancel'}
            onClick={() => void handleCancel()}
          >
            {busy === 'cancel' ? '正在中止…' : '中止任务'}
          </button>
        </div>
      )}

      {record.result && <pre className={styles.taskResult}>{record.result}</pre>}
      {errorText && (
        <p className={styles.taskError} role="alert">
          {errorText}
        </p>
      )}
    </div>
  );
}
