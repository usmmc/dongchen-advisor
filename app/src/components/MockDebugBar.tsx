import { useState } from 'react';
import type { AssistantState } from '../types/dongchen';
import { BellIcon, RefreshIcon, SlidersIcon } from './Icons';
import styles from './MockDebugBar.module.css';

interface MockDebugBarProps {
  assistantState: AssistantState;
  onChangeState: (next: AssistantState) => void;
  onReplayBoot: () => void;
  onTriggerReminder: () => void;
  onTriggerWake?: () => void;
}

const STATES: Array<{ id: AssistantState; label: string }> = [
  { id: 'idle', label: '待机' },
  { id: 'listening', label: '聆听' },
  { id: 'thinking', label: '思考' },
  { id: 'speaking', label: '播报' }
];

export function MockDebugBar({
  assistantState,
  onChangeState,
  onReplayBoot,
  onTriggerReminder,
  onTriggerWake
}: MockDebugBarProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className={styles.root} aria-label="Mock 演示调试条">
      <button
        type="button"
        className={styles.toggleBtn}
        data-active={expanded}
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-controls="mock-debug-panel"
      >
        <SlidersIcon size={14} />
        <span>{expanded ? '收起演示' : '演示控制'}</span>
      </button>

      {expanded && (
        <div id="mock-debug-panel" className={styles.panel}>
          <div className={styles.group}>
            <span className={styles.groupLabel}>核心地球仪状态</span>
            <div className={styles.stateRow} role="group" aria-label="切换地球仪状态">
              {STATES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={styles.stateOption}
                  data-active={assistantState === item.id}
                  aria-pressed={assistantState === item.id}
                  onClick={() => onChangeState(item.id)}
                >
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className={styles.group}>
            <span className={styles.groupLabel}>场景演练</span>
            <div className={styles.actionRow}>
              <button
                type="button"
                className={styles.actionBtn}
                onClick={onReplayBoot}
              >
                <RefreshIcon size={14} />
                <span>重播开机</span>
              </button>
              <button
                type="button"
                className={styles.actionBtn}
                onClick={onTriggerReminder}
              >
                <BellIcon size={14} />
                <span>模拟提醒</span>
              </button>
              {onTriggerWake && (
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={onTriggerWake}
                >
                  <span>唤醒涟漪</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
