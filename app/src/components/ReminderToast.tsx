import { useEffect, useState } from 'react';
import { MOTION_DURATIONS, prefersReducedMotion } from '../assets/motion/curves';
import type { ReminderActionType, ReminderEvent } from '../types/dongchen';
import { BellIcon, CloseIcon } from './Icons';
import styles from './ReminderToast.module.css';

interface ReminderToastProps {
  reminder: ReminderEvent;
  onAction: (id: string, action: ReminderActionType) => Promise<void>;
  onDismiss: () => void;
}

const ACTION_FEEDBACK: Record<ReminderActionType, string> = {
  ack: '已确认，本次不再打扰。',
  snooze: '已推迟 30 分钟后再次提醒。',
  mute_today: '今日已静音此类提醒。'
};

function formatReminderTime(raw: string): string {
  if (/^\d{2}:\d{2}/.test(raw)) return raw.slice(0, 5);
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

export function ReminderToast({ reminder, onAction, onDismiss }: ReminderToastProps) {
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    setExiting(false);
    setFeedback(null);
    setErrorMsg(null);
  }, [reminder.id]);

  const beginDismiss = () => {
    if (exiting) return;
    if (prefersReducedMotion()) {
      onDismiss();
      return;
    }
    setExiting(true);
    window.setTimeout(() => {
      onDismiss();
    }, MOTION_DURATIONS.panelExitMs);
  };

  const handleClick = async (action: ReminderActionType) => {
    if (submitting || exiting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onAction(reminder.id, action);
      setFeedback(ACTION_FEEDBACK[action]);
      window.setTimeout(() => {
        beginDismiss();
      }, 820);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? `提交失败：${err.message}，请稍后重试。`
          : '无法连接提醒服务，请确认后端正在运行。'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <aside
      className={styles.toast}
      data-exiting={exiting}
      role="status"
      aria-live="polite"
      aria-label={`主动提醒：${reminder.title}`}
    >
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <span className={styles.iconBadge}>
            <BellIcon size={14} />
          </span>
          <strong className={styles.title}>{reminder.title}</strong>
          <span className={styles.time}>{formatReminderTime(reminder.createdAt)}</span>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={beginDismiss}
          aria-label="关闭提醒卡片"
        >
          <CloseIcon size={14} />
        </button>
      </div>

      <p className={styles.message}>{reminder.message}</p>

      {errorMsg && (
        <div className={styles.errorBox} role="alert">
          {errorMsg}
        </div>
      )}

      {feedback ? (
        <div className={styles.feedback}>{feedback}</div>
      ) : (
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.primaryAction}
            onClick={() => handleClick('ack')}
            disabled={submitting}
          >
            知道了
          </button>
          <button
            type="button"
            className={styles.secondaryAction}
            onClick={() => handleClick('snooze')}
            disabled={submitting}
          >
            推迟 30 分钟
          </button>
          <button
            type="button"
            className={styles.secondaryAction}
            onClick={() => handleClick('mute_today')}
            disabled={submitting}
          >
            今日不再提醒
          </button>
        </div>
      )}
    </aside>
  );
}
