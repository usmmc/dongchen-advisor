import type {
  DrawerModuleTab,
  SystemHealthResponse,
  TaskProgressEvent
} from '../types/dongchen';
import {
  BookmarkIcon,
  CloseIcon,
  HeartIcon,
  NewspaperIcon,
  ShieldIcon
} from './Icons';
import { HealthPanel } from './panels/HealthPanel';
import { MemoryPanel } from './panels/MemoryPanel';
import { NewsPanel } from './panels/NewsPanel';
import { SysAdminPanel } from './panels/SysAdminPanel';
import styles from './DrawerPanel.module.css';

interface DrawerPanelProps {
  activeTab: DrawerModuleTab;
  exiting: boolean;
  health: SystemHealthResponse | null;
  latestTaskProgress: TaskProgressEvent | null;
  memoryRefreshKey: number;
  healthRefreshKey: number;
  onSelectTab: (tab: DrawerModuleTab) => void;
  onClose: () => void;
  onReplayBriefing: () => void;
}

const TAB_ITEMS: Array<{
  id: DrawerModuleTab;
  label: string;
  title: string;
}> = [
  { id: 'memory', label: '记忆', title: '东辰记忆档案与画像' },
  { id: 'news', label: '资讯', title: '资讯订阅与今日简报' },
  { id: 'health', label: '健康', title: '健康生活与每日打卡' },
  { id: 'sysadmin', label: '管家', title: '系统管家与受控办事' }
];

export function DrawerPanel({
  activeTab,
  exiting,
  health,
  latestTaskProgress,
  memoryRefreshKey,
  healthRefreshKey,
  onSelectTab,
  onClose,
  onReplayBriefing
}: DrawerPanelProps) {
  const currentMeta =
    TAB_ITEMS.find((item) => item.id === activeTab) ?? TAB_ITEMS[0];

  return (
    <aside
      className={styles.drawer}
      data-drawer="stage3"
      data-active-tab={activeTab}
      data-exiting={exiting}
      role="dialog"
      aria-modal="false"
      aria-label={currentMeta.title}
    >
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <span className={styles.titleDot} aria-hidden="true" />
          <h2 className={styles.title}>{currentMeta.title}</h2>
        </div>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="关闭功能抽屉"
        >
          <CloseIcon size={15} />
        </button>
      </div>

      <div className={styles.tabBar} role="tablist" aria-label="功能模块切换">
        {TAB_ITEMS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            data-active={activeTab === tab.id}
            data-tab-id={tab.id}
            className={styles.tabBtn}
            onClick={() => onSelectTab(tab.id)}
          >
            {tab.id === 'memory' && <BookmarkIcon size={12} />}
            {tab.id === 'news' && <NewspaperIcon size={12} />}
            {tab.id === 'health' && <HeartIcon size={12} />}
            {tab.id === 'sysadmin' && <ShieldIcon size={12} />}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      <div className={styles.body} role="tabpanel">
        {activeTab === 'memory' && (
          <MemoryPanel refreshKey={memoryRefreshKey} />
        )}
        {activeTab === 'news' && (
          <NewsPanel onReplayBriefing={onReplayBriefing} />
        )}
        {activeTab === 'health' && (
          <HealthPanel refreshKey={healthRefreshKey} />
        )}
        {activeTab === 'sysadmin' && (
          <SysAdminPanel
            health={health}
            latestTaskProgress={latestTaskProgress}
          />
        )}
      </div>
    </aside>
  );
}
