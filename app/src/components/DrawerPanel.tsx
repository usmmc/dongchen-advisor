import { TASSEL_SILVER_ART } from '../assets/art';
import type { DockSide } from '../lib/arcGeometry';
import type {
  DrawerModuleTab,
  SystemHealthResponse,
  TaskProgressEvent
} from '../types/dongchen';
import { CloseIcon } from './Icons';
import { HealthPanel } from './panels/HealthPanel';
import { MemoryPanel } from './panels/MemoryPanel';
import { NewsPanel } from './panels/NewsPanel';
import { SysAdminPanel } from './panels/SysAdminPanel';
import styles from './DrawerPanel.module.css';

interface DrawerPanelProps {
  activeTab: DrawerModuleTab;
  dockSide: DockSide;
  dockExposedWidth: number;
  exiting: boolean;
  health: SystemHealthResponse | null;
  latestTaskProgress: TaskProgressEvent | null;
  memoryRefreshKey: number;
  healthRefreshKey: number;
  onSelectTab: (tab: DrawerModuleTab) => void;
  onClose: () => void;
  onReplayBriefing: () => void;
}

const TAB_META: Record<
  DrawerModuleTab,
  { label: string; title: string; subtitle: string }
> = {
  memory: {
    label: '记忆',
    title: '东辰记忆档案与画像',
    subtitle: 'NEURAL ARCHIVE · 长期记忆与偏好突触'
  },
  news: {
    label: '资讯',
    title: '资讯订阅与今日简报',
    subtitle: 'NEURAL FEED · 实时信源与主题枝干'
  },
  health: {
    label: '健康',
    title: '健康生活与每日打卡',
    subtitle: 'VITAL PULSE · 作息节律与七日趋势'
  },
  sysadmin: {
    label: '管家',
    title: '系统管家与受控办事',
    subtitle: 'CORE STEWARD · 遥测、白名单与可回滚整理'
  }
};

export function DrawerPanel({
  activeTab,
  dockSide,
  dockExposedWidth,
  exiting,
  health,
  latestTaskProgress,
  memoryRefreshKey,
  healthRefreshKey,
  onClose,
  onReplayBriefing
}: DrawerPanelProps) {
  const currentMeta = TAB_META[activeTab];

  // 球体贴左时，右侧一整块空白展开侧边栏；球体贴右时，左侧一整块空白展开侧边栏
  const clearance = Math.round(dockExposedWidth + 24);
  const sideStyle =
    dockSide === 'left'
      ? { left: `${clearance}px`, right: '42px' }
      : { left: '44px', right: `${clearance}px` };

  return (
    <aside
      className={styles.workspace}
      data-drawer="stage3"
      data-dock-side={dockSide}
      data-active-tab={activeTab}
      data-exiting={exiting}
      role="dialog"
      aria-modal="false"
      aria-label={currentMeta.title}
      style={sideStyle}
    >
      {/* Nano Banana 高清「流苏白银」神经网络主干枝干背景，自半屏巨球边缘自然生长延展 */}
      <img
        src={TASSEL_SILVER_ART.neuralBranchTrunk}
        alt=""
        aria-hidden="true"
        className={styles.neuralTrunkArt}
      />

      {/* 大标题星核区（无框仅文字 + 高清星芒主节点 + 流苏银丝底线） */}
      <header className={styles.somaHeader}>
        <div className={styles.somaTitleRow}>
          <div className={styles.somaIdentity}>
            <img
              src={TASSEL_SILVER_ART.starNodeHd}
              alt=""
              aria-hidden="true"
              className={styles.somaStar}
            />
            <div className={styles.somaTextGroup}>
              <span className={styles.somaEyebrow}>{currentMeta.subtitle}</span>
              <h2 className={styles.somaTitle}>{currentMeta.title}</h2>
            </div>
          </div>

          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="收起侧边栏并返回居中地球仪"
          >
            <span className={styles.closeGlyph}>
              <span>返回球心</span>
              <CloseIcon size={14} />
            </span>
          </button>
        </div>

        {/* 流苏白银发光分界丝 */}
        <div className={styles.somaFilamentWrap} aria-hidden="true">
          <img
            src={TASSEL_SILVER_ART.arcSilverRim}
            alt=""
            className={styles.somaFilamentArt}
          />
        </div>
      </header>

      {/* 无框纯文字神经网络分支内容区 */}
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
