import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TASSEL_SILVER_ART } from '../assets/art';
import {
  type ArcLayoutMetrics,
  type DockSide,
  getDockPose
} from '../lib/arcGeometry';
import type {
  NeuralAnchorPoint,
  NeuralVeinScene
} from '../lib/neuralVeinEngine';
import type {
  DrawerModuleTab,
  ReminderActionType,
  ReminderEvent,
  SystemHealthResponse,
  TaskProgressEvent,
  VoiceTestResponse
} from '../types/dongchen';
import { CloseIcon } from './Icons';
import { NeuralVeinCanvas } from './NeuralVeinCanvas';
import panelStyles from './panels/Panels.module.css';
import styles from './DrawerPanel.module.css';

const HealthPanel = lazy(() =>
  import('./panels/HealthPanel').then((m) => ({ default: m.HealthPanel }))
);
const MemoryPanel = lazy(() =>
  import('./panels/MemoryPanel').then((m) => ({ default: m.MemoryPanel }))
);
const NewsPanel = lazy(() =>
  import('./panels/NewsPanel').then((m) => ({ default: m.NewsPanel }))
);
const SettingsPanel = lazy(() =>
  import('./panels/SettingsPanel').then((m) => ({ default: m.SettingsPanel }))
);
const SysAdminPanel = lazy(() =>
  import('./panels/SysAdminPanel').then((m) => ({ default: m.SysAdminPanel }))
);

export type ExpandedPanelTab = DrawerModuleTab | 'settings' | 'silent';

interface DrawerPanelProps {
  activeTab: ExpandedPanelTab;
  dockSide: DockSide;
  layout: ArcLayoutMetrics;
  activeOrigin: { x: number; y: number };
  feederOrigins: Array<{ x: number; y: number }>;
  exiting: boolean;
  demoMode: boolean;
  health: SystemHealthResponse | null;
  latestTaskProgress: TaskProgressEvent | null;
  memoryRefreshKey: number;
  healthRefreshKey: number;
  silentReminders: ReminderEvent[];
  onSilentReminderAction: (id: string, action: ReminderActionType) => Promise<void>;
  onSettingsSaved?: () => void;
  onAuditionVoice?: (text?: string) => Promise<VoiceTestResponse>;
  onReplayBootRitual?: () => void;
  onClose: () => void;
  onReplayBriefing: () => void;
}

const TAB_META: Record<
  ExpandedPanelTab,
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
  },
  settings: {
    label: '设置',
    title: '系统设置中心',
    subtitle: 'CORE PREFERENCES · 城市、预算、免打扰与白名单'
  },
  silent: {
    label: '静默',
    title: '静默提醒记录',
    subtitle: 'SILENT QUEUE · 免打扰与全屏时段记录'
  }
};

export function DrawerPanel({
  activeTab,
  dockSide,
  layout,
  activeOrigin,
  feederOrigins,
  exiting,
  demoMode,
  health,
  latestTaskProgress,
  memoryRefreshKey,
  healthRefreshKey,
  silentReminders,
  onSilentReminderAction,
  onSettingsSaved,
  onAuditionVoice,
  onReplayBootRitual,
  onClose,
  onReplayBriefing
}: DrawerPanelProps) {
  const currentMeta = TAB_META[activeTab];
  const somaAnchorRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);

  const [measuredAnchors, setMeasuredAnchors] = useState<NeuralAnchorPoint[]>([]);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const [clipBounds, setClipBounds] = useState<{
    top: number;
    bottom: number;
    left: number;
    right: number;
  }>({
    top: 80,
    bottom: Math.max(240, layout.height - 32),
    left: 24,
    right: Math.max(320, layout.width - 24)
  });
  const [burstSignal, setBurstSignal] = useState<{ seq: number; anchorId?: string }>({
    seq: 1
  });

  const pose = useMemo(() => getDockPose(layout, dockSide), [dockSide, layout]);
  const isVerticalDock = dockSide === 'top' || dockSide === 'bottom';

  const sideStyle = {
    left: `${pose.workspace.left}px`,
    right: `${pose.workspace.right}px`,
    top: `${pose.workspace.top}px`,
    bottom: `${pose.workspace.bottom}px`
  };

  // 实时采样大标题星核与每一个 <section> 突触节点的屏幕像素坐标（四向自适应，绝不穿越文字）
  const measureAnchors = useCallback(() => {
    const anchors: NeuralAnchorPoint[] = [];

    // 左右贴边与上贴边（球在上方）均将标题星核接入主干；下贴边（球在下方）避免主脉横穿正文，只锚定底部列星核
    if (dockSide !== 'bottom') {
      const somaEl = somaAnchorRef.current;
      if (somaEl) {
        const r = somaEl.getBoundingClientRect();
        anchors.push({
          id: `${activeTab}:soma`,
          kind: 'soma',
          x: r.left + r.width * 0.5,
          y: r.top + r.height * 0.5,
          active: true
        });
      }
    }

    const bodyEl = bodyRef.current;
    if (bodyEl) {
      const br = bodyEl.getBoundingClientRect();
      const overflowBelow =
        bodyEl.scrollHeight - bodyEl.clientHeight - bodyEl.scrollTop > 18;
      setHasMoreBelow((prev) => (prev === overflowBelow ? prev : overflowBelow));
      setClipBounds((prev) =>
        Math.abs(prev.top - br.top) > 1 ||
        Math.abs(prev.bottom - br.bottom) > 1 ||
        Math.abs(prev.left - br.left) > 1 ||
        Math.abs(prev.right - br.right) > 1
          ? { top: br.top, bottom: br.bottom, left: br.left, right: br.right }
          : prev
      );

      const sections = bodyEl.querySelectorAll<HTMLElement>(
        'section, [data-neural-section="true"]'
      );
      sections.forEach((sec, idx) => {
        const sr = sec.getBoundingClientRect();
        if (sr.height <= 0 || sr.width <= 0) return;
        const headerEl = sec.querySelector<HTMLElement>(
          'h3, h4, [data-neural-title="true"]'
        );
        const hr = headerEl ? headerEl.getBoundingClientRect() : sr;
        const anchorId = `${activeTab}:sec-${idx}`;
        if (sec.dataset.neuralId !== anchorId) {
          sec.dataset.neuralId = anchorId;
        }

        let anchorX: number;
        let anchorY: number;
        if (dockSide === 'left') {
          anchorX = sr.left + 12;
          anchorY = headerEl ? hr.top + hr.height * 0.5 : sr.top + 16;
        } else if (dockSide === 'right') {
          anchorX = sr.right - 12;
          anchorY = headerEl ? hr.top + hr.height * 0.5 : sr.top + 16;
        } else if (dockSide === 'bottom') {
          // 球体在下方：接入每列底缘面向球体的中心星核，绝不穿过上方正文
          anchorX = sr.left + sr.width * 0.5;
          anchorY = Math.min(br.bottom - 10, sr.bottom - 12);
        } else {
          // 球体在上方：接入每列顶缘面向球体的中心星核
          anchorX = sr.left + sr.width * 0.5;
          anchorY = sr.top + 12;
        }

        anchors.push({
          id: anchorId,
          kind: dockSide === 'bottom' && idx === 0 ? 'soma' : 'section',
          x: anchorX,
          y: anchorY,
          active: dockSide === 'bottom' && idx === 0,
          hovered: hoveredIdRef.current === anchorId
        });
      });
    }

    setMeasuredAnchors((prev) => {
      if (
        prev.length === anchors.length &&
        prev.every((p, idx) => {
          const n = anchors[idx];
          return (
            p.id === n.id &&
            p.kind === n.kind &&
            p.active === n.active &&
            p.hovered === n.hovered &&
            Math.abs(p.x - n.x) < 0.6 &&
            Math.abs(p.y - n.y) < 0.6
          );
        })
      ) {
        return prev;
      }
      return anchors;
    });
  }, [activeTab, dockSide]);

  const scheduleMeasure = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      measureAnchors();
    });
  }, [measureAnchors]);

  // 切换标签或贴边方向时重新采样并触发一次突触脉冲波
  useEffect(() => {
    hoveredIdRef.current = null;
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
    scheduleMeasure();
    const t1 = window.setTimeout(scheduleMeasure, 120);
    const t2 = window.setTimeout(scheduleMeasure, 400);
    setBurstSignal((prev) => ({ seq: prev.seq + 1 }));
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [activeTab, dockSide, layout.width, layout.height, scheduleMeasure]);

  // 监听正文区尺寸变化与异步数据加载导致的 DOM 变动
  useEffect(() => {
    const bodyEl = bodyRef.current;
    if (!bodyEl) return;

    const resizeObserver = new ResizeObserver(scheduleMeasure);
    resizeObserver.observe(bodyEl);

    const mutationObserver = new MutationObserver(scheduleMeasure);
    mutationObserver.observe(bodyEl, {
      childList: true,
      subtree: true
    });

    const onScroll = () => scheduleMeasure();
    bodyEl.addEventListener('scroll', onScroll, { passive: true });

    const onPointerOver = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const sec = target?.closest<HTMLElement>(
        'section, [data-neural-section="true"]'
      );
      const nextId = sec?.dataset.neuralId ?? null;
      if (nextId !== hoveredIdRef.current) {
        hoveredIdRef.current = nextId;
        scheduleMeasure();
        if (nextId) {
          setBurstSignal((prev) => ({ seq: prev.seq + 1, anchorId: nextId }));
        }
      }
    };

    const onPointerLeave = () => {
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        scheduleMeasure();
      }
    };

    bodyEl.addEventListener('pointerover', onPointerOver);
    bodyEl.addEventListener('pointerleave', onPointerLeave);

    return () => {
      resizeObserver.disconnect();
      mutationObserver.disconnect();
      bodyEl.removeEventListener('scroll', onScroll);
      bodyEl.removeEventListener('pointerover', onPointerOver);
      bodyEl.removeEventListener('pointerleave', onPointerLeave);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleMeasure]);

  const veinScene: NeuralVeinScene = useMemo(
    () => ({
      dockSide,
      dockCx: pose.cx,
      dockCy: pose.cy,
      cy: pose.cy,
      giantRadius: pose.radius,
      origin: activeOrigin,
      feederOrigins,
      corridorX: isVerticalDock ? pose.cx : pose.corridorAxis,
      corridorY: isVerticalDock ? pose.corridorAxis : pose.cy,
      clipTop: clipBounds.top,
      clipBottom: clipBounds.bottom,
      clipLeft: clipBounds.left,
      clipRight: clipBounds.right,
      anchors: measuredAnchors
    }),
    [
      activeOrigin,
      clipBounds.bottom,
      clipBounds.left,
      clipBounds.right,
      clipBounds.top,
      dockSide,
      feederOrigins,
      isVerticalDock,
      measuredAnchors,
      pose.corridorAxis,
      pose.cx,
      pose.cy,
      pose.radius
    ]
  );

  return (
    <>
      {/* Codex 四向动态有机多股神经脉络画布：自贴边巨球外缘生长并实时锚定每个分支星核 */}
      <NeuralVeinCanvas
        scene={veinScene}
        exiting={exiting}
        burstSignal={burstSignal}
      />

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
        {/* tken.lol 流苏银纱神经轻雾（左右贴边专属） */}
        <img
          src={TASSEL_SILVER_ART.neuralNebulaVeil}
          alt=""
          aria-hidden="true"
          className={styles.neuralVeilArt}
        />

        {/* 大标题星核区 */}
        <header className={styles.somaHeader}>
          <div className={styles.somaTitleRow}>
            <div className={styles.somaIdentity}>
              <div ref={somaAnchorRef} className={styles.somaStarAnchor}>
                <img
                  src={TASSEL_SILVER_ART.synapseCoreNode}
                  alt=""
                  aria-hidden="true"
                  className={styles.somaStar}
                />
              </div>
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

          {/* tken.lol 水平流苏白银主丝线 */}
          <div className={styles.somaFilamentWrap} aria-hidden="true">
            <img
              src={TASSEL_SILVER_ART.somaFilamentBar}
              alt=""
              className={styles.somaFilamentArt}
            />
          </div>
        </header>

        {/* 无框纯文字神经网络分支内容区（二级重面板按需懒加载，显著减轻首屏主包体积） */}
        <div
          ref={bodyRef}
          className={styles.body}
          data-dock-side={dockSide}
          role="tabpanel"
        >
          <Suspense
            fallback={
              <div className={panelStyles.emptyState}>正在展开神经分支模块…</div>
            }
          >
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

            {activeTab === 'settings' && (
              <SettingsPanel
                demoMode={demoMode}
                onSettingsSaved={() => onSettingsSaved?.()}
                onAuditionVoice={onAuditionVoice}
                onReplayBootRitual={onReplayBootRitual}
              />
            )}
          </Suspense>

          {activeTab === 'silent' && (
            <div className={panelStyles.panelStack} data-panel="silent">
              {silentReminders.length === 0 ? (
                <section className={panelStyles.section} aria-label="暂无静默提醒">
                  <div className={panelStyles.sectionHeader}>
                    <h3 className={panelStyles.sectionTitle}>暂无待处理静默提醒</h3>
                    <span className={panelStyles.sectionMeta}>0 条</span>
                  </div>
                  <p className={panelStyles.emptyState}>
                    免打扰或全屏时段收到的提醒会自动暂存于此，不会打断当前操作。
                  </p>
                </section>
              ) : (
                silentReminders.map((item) => (
                  <section
                    key={item.id}
                    className={panelStyles.section}
                    aria-label={item.title}
                  >
                    <div className={panelStyles.sectionHeader}>
                      <h3 className={panelStyles.sectionTitle}>{item.title}</h3>
                      <span className={panelStyles.sectionMeta}>{item.createdAt}</span>
                    </div>
                    <p className={panelStyles.itemText}>{item.message}</p>
                    <div className={panelStyles.row}>
                      <button
                        type="button"
                        className={panelStyles.btnPrimary}
                        onClick={() => void onSilentReminderAction(item.id, 'ack')}
                      >
                        知道了
                      </button>
                      <button
                        type="button"
                        className={panelStyles.btnSecondary}
                        onClick={() => void onSilentReminderAction(item.id, 'snooze')}
                      >
                        推迟 30 分钟
                      </button>
                      <button
                        type="button"
                        className={panelStyles.btnGhost}
                        onClick={() =>
                          void onSilentReminderAction(item.id, 'mute_today')
                        }
                      >
                        今日不再提醒
                      </button>
                    </div>
                  </section>
                ))
              )}
            </div>
          )}
        </div>

        {/* 当正文下方尚有更多分支内容时，显示极克制的流苏向下提示（滚到底部自动隐去） */}
        {hasMoreBelow && (
          <div className={styles.scrollCue} aria-hidden="true">
            <span className={styles.scrollCueLine} />
            <span className={styles.scrollCueText}>向下滚动查看更多分支</span>
            <span className={styles.scrollCueLine} />
          </div>
        )}
      </aside>
    </>
  );
}
