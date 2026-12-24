import { useState } from 'react';
import { deleteMemory } from '../../services/api';
import type { MemoryCategory, MemoryItem } from '../../types/dongchen';
import { BookmarkIcon, UndoIcon } from '../Icons';
import styles from './Cards.module.css';

interface MemoryNoticeBarProps {
  memories: MemoryItem[];
  onMemoryUndone?: (id: number) => void;
}

const CATEGORY_LABELS: Record<MemoryCategory, string> = {
  preference: '偏好',
  taboo: '忌口',
  date: '日期',
  event: '事件',
  fact: '事实'
};

export function MemoryNoticeBar({
  memories,
  onMemoryUndone
}: MemoryNoticeBarProps) {
  const [undoneIds, setUndoneIds] = useState<number[]>([]);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  if (memories.length === 0) return null;

  const handleUndo = async (id: number) => {
    if (busyId !== null) return;
    setBusyId(id);
    setErrorText(null);
    try {
      await deleteMemory(id);
      setUndoneIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
      onMemoryUndone?.(id);
    } catch (err: unknown) {
      setErrorText(
        err instanceof Error ? `撤销失败：${err.message}` : '撤销记忆失败，请稍后重试'
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className={styles.memoryNotice}
      data-card-kind="memory-notice"
      role="status"
      aria-label="东辰自动记住的长期信息"
    >
      <div className={styles.memoryNoticeHead}>
        <BookmarkIcon size={12} />
        <span>东辰记住了：</span>
      </div>
      {memories.map((item) => {
        const isUndone = undoneIds.includes(item.id);
        return (
          <div key={item.id} className={styles.memoryNoticeItem}>
            <div className={styles.memoryNoticeText}>
              <span className={`${styles.pill} ${styles.pillAccent}`}>
                {CATEGORY_LABELS[item.category] ?? item.category}
              </span>
              <span
                className={`${styles.memoryNoticeContent} ${
                  isUndone ? styles.memoryUndone : ''
                }`}
              >
                {item.content}
              </span>
            </div>
            {isUndone ? (
              <span className={styles.cardSub}>已撤销</span>
            ) : (
              <button
                type="button"
                className={styles.undoBtn}
                disabled={busyId === item.id}
                onClick={() => void handleUndo(item.id)}
                aria-label={`撤销记忆：${item.content}`}
              >
                <UndoIcon size={11} />
                <span>{busyId === item.id ? '撤销中…' : '撤销'}</span>
              </button>
            )}
          </div>
        );
      })}
      {errorText && <p className={styles.taskError}>{errorText}</p>}
    </div>
  );
}
