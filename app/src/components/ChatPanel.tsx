import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TASSEL_SILVER_ART } from '../assets/art';
import { prefersReducedMotion } from '../assets/motion/curves';
import {
  type ArcLayoutMetrics,
  computeRightEntryGeometry,
  computeRightHeaderPlacement
} from '../lib/arcGeometry';
import { requestVisualSceneImage } from '../services/api';
import type {
  ChatMessage,
  TaskProgressEvent,
  TaskRecord
} from '../types/dongchen';
import { HoloVisualCard } from './cards/HoloVisualCard';
import { MemoryNoticeBar } from './cards/MemoryNoticeBar';
import { RecommendCard } from './cards/RecommendCard';
import { TaskConfirmCard } from './cards/TaskConfirmCard';
import { CloseIcon, CopyIcon } from './Icons';
import styles from './ChatPanel.module.css';

interface ChatPanelProps {
  messages: ChatMessage[];
  isThinking: boolean;
  layout: ArcLayoutMetrics;
  latestTaskProgress?: TaskProgressEvent | null;
  hidden?: boolean;
  demoMode?: boolean;
  /** 注册 60fps 球体缩放同步回调（零 React 重渲染实时防穿帮避让） */
  registerZoomUpdater?: (fn: ((liveZoom: number) => void) | null) => void;
  onCollapse?: () => void;
  onOpenHealthPanel?: () => void;
  onOpenRightPanel?: () => void;
  onMemoryChanged?: () => void;
  onHealthMutated?: () => void;
  onTaskUpdated?: (msgId: string, updated: TaskRecord) => void;
}

export function ChatPanel({
  messages,
  isThinking,
  layout,
  latestTaskProgress,
  hidden = false,
  demoMode = false,
  registerZoomUpdater,
  onCollapse,
  onOpenHealthPanel,
  onOpenRightPanel,
  onMemoryChanged,
  onHealthMutated,
  onTaskUpdated
}: ChatPanelProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const stackRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const thinkingRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const liveZoomRef = useRef<number>(1.0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // 滚动容器左缘紧贴地球仪右侧上半肩，允许顶部/底部条目自然向内收拢贴合球体弧线
  const containerLeft = Math.round(layout.cx + layout.globeRadius * 0.42);
  const rightPadding = layout.compact ? 14 : 24;

  const updateArcOffsets = useCallback(
    (zoomOverride?: number) => {
      if (typeof zoomOverride === 'number' && Number.isFinite(zoomOverride)) {
        liveZoomRef.current = zoomOverride;
      }
      const zoom = liveZoomRef.current;

      if (headerRef.current) {
        const hdr = computeRightHeaderPlacement(layout, zoom, rightPadding);
        headerRef.current.style.left = `${hdr.left}px`;
        headerRef.current.style.top = `${hdr.top}px`;
        headerRef.current.style.maxWidth = `${Math.max(160, hdr.maxWidth)}px`;
      }

      const listEl = listRef.current;
      if (!listEl) return;

      const applyElement = (el: HTMLElement) => {
        const rect = el.getBoundingClientRect();
        // 使用条目完整垂直包络 [rect.top, rect.bottom] 严防高卡片/多行文本角落切入球体或星环穿帮
        const geo = computeRightEntryGeometry(
          layout,
          zoom,
          rect.top,
          rect.bottom,
          rightPadding
        );
        const tx = Math.max(0, Math.round(geo.leftX - containerLeft));
        el.style.transform = `translate3d(${tx}px, 0, 0)`;
        el.style.width = `${geo.maxWidth}px`;
        el.style.opacity = geo.edgeOpacity.toFixed(3);
      };

      itemRefs.current.forEach((el) => {
        applyElement(el);
      });

      if (thinkingRef.current) {
        applyElement(thinkingRef.current);
      }
    },
    [containerLeft, layout, rightPadding]
  );

  const scheduleUpdate = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      updateArcOffsets();
    });
  }, [updateArcOffsets]);

  useEffect(() => {
    if (!registerZoomUpdater) return;
    registerZoomUpdater((z: number) => {
      updateArcOffsets(z);
    });
    return () => registerZoomUpdater(null);
  }, [registerZoomUpdater, updateArcOffsets]);

  useLayoutEffect(() => {
    updateArcOffsets();
  }, [messages, isThinking, updateArcOffsets]);

  useEffect(() => {
    const stackEl = stackRef.current;
    if (!stackEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => scheduleUpdate());
    ro.observe(stackEl);
    return () => ro.disconnect();
  }, [scheduleUpdate]);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    bottomRef.current?.scrollIntoView({
      behavior: prefersReduced ? 'auto' : 'smooth',
      block: 'end'
    });
    const timer = window.setTimeout(() => {
      updateArcOffsets();
    }, prefersReduced ? 20 : 280);
    return () => window.clearTimeout(timer);
  }, [messages.length, isThinking, updateArcOffsets]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === msg.id ? null : cur));
      }, 1600);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <section
      className={styles.rightArcRegion}
      data-arc="right"
      data-hidden={hidden}
      aria-hidden={hidden}
      aria-label="右半弧对话与行动记录"
    >
      {/* 右半弧漂浮标题（无框无底，沿球体右上肩悬浮并实时跟随球体缩放避让） */}
      <div
        ref={headerRef}
        className={styles.arcHeader}
        style={{
          left: `${layout.rightHeaderLeft}px`,
          top: `${layout.rightHeaderTop}px`
        }}
      >
        <div className={styles.headerMeta}>
          <img
            src={TASSEL_SILVER_ART.starNodeHd}
            alt=""
            aria-hidden="true"
            className={styles.headerStar}
          />
          <h2 className={styles.panelTitle}>对话与行动记录</h2>
          <span className={styles.countTag}>{messages.length} 条</span>
          {onOpenRightPanel && (
            <button
              type="button"
              className={styles.copyBtn}
              onClick={onOpenRightPanel}
              aria-label="在右侧展开模块侧边栏（球体靠左）"
            >
              <span className={styles.copyGlyph}>展开</span>
            </button>
          )}
        </div>
        {onCollapse && (
          <button
            type="button"
            className={styles.collapseBtn}
            onClick={onCollapse}
            aria-label="收起右半弧对话记录"
          >
            <span className={styles.collapseGlyph}>
              <CloseIcon size={13} />
            </span>
          </button>
        )}
      </div>

      {/* 可滚动的弧形错落条目流（文字漂浮，保持水平易读，X 位置沿球体右弧分布） */}
      <div
        ref={listRef}
        className={styles.arcScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        onScroll={scheduleUpdate}
        style={{
          left: `${containerLeft}px`,
          top: `${layout.rightTop}px`,
          height: `${Math.max(180, layout.rightBottom - layout.rightTop)}px`,
          right: `${rightPadding}px`
        }}
      >
        <div ref={stackRef} className={styles.arcStack}>
          {messages.map((msg) => {
            const normalizedCards =
              msg.richCards && msg.richCards.length > 0
                ? msg.richCards
                : msg.cards && msg.cards.length > 0
                  ? msg.cards.map((data) => ({ kind: 'info' as const, data }))
                  : [];

            return (
              <article
                key={msg.id}
                ref={(node) => {
                  if (node) {
                    itemRefs.current.set(msg.id, node);
                  } else {
                    itemRefs.current.delete(msg.id);
                  }
                }}
                className={styles.arcEntry}
                data-role={msg.role}
                style={{ width: `${layout.rightMaxItemWidth}px` }}
              >
                <div className={styles.entrySurface}>
                  <img
                    src={TASSEL_SILVER_ART.starNodeHd}
                    alt=""
                    aria-hidden="true"
                    className={styles.orbitNode}
                  />
                  <div className={styles.entryBody}>
                    <div className={styles.msgMeta}>
                      <span className={styles.author}>
                        {msg.role === 'assistant' ? '东辰' : '先生'}
                      </span>
                      {msg.routeLabel && (
                        <span className={styles.routeTag}>{msg.routeLabel}</span>
                      )}
                      <span className={styles.time}>{msg.timestamp}</span>
                      {msg.role === 'assistant' && (
                        <button
                          type="button"
                          className={styles.copyBtn}
                          onClick={() => handleCopy(msg)}
                          aria-label="复制东辰的这条回复"
                        >
                          <span className={styles.copyGlyph}>
                            <CopyIcon size={12} />
                            <span>{copiedId === msg.id ? '已复制' : '复制'}</span>
                          </span>
                        </button>
                      )}
                    </div>

                    <p className={styles.text}>{msg.text}</p>

                    {msg.role === 'assistant' && msg.visualScene && (
                      <HoloVisualCard
                        scene={msg.visualScene}
                        requestScenicImage={demoMode ? undefined : requestVisualSceneImage}
                        autoGenerateScenic={!demoMode}
                        reducedMotion={prefersReducedMotion()}
                      />
                    )}

                    {normalizedCards.length > 0 && (
                      <RecommendCard
                        cards={normalizedCards}
                        onOpenHealthPanel={onOpenHealthPanel}
                        onHealthMutated={onHealthMutated}
                      />
                    )}

                    {msg.newMemories && msg.newMemories.length > 0 && (
                      <MemoryNoticeBar
                        memories={msg.newMemories}
                        onMemoryUndone={() => onMemoryChanged?.()}
                      />
                    )}

                    {msg.pendingConfirmation && (
                      <TaskConfirmCard
                        task={msg.pendingConfirmation}
                        liveProgress={latestTaskProgress}
                        onTaskUpdated={(updated) => onTaskUpdated?.(msg.id, updated)}
                      />
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          {isThinking && (
            <div
              ref={thinkingRef}
              className={styles.thinkingRow}
              role="status"
              style={{ width: `${layout.rightMaxItemWidth}px` }}
            >
              <span className={styles.thinkingDot} aria-hidden="true" />
              <span>东辰正在整理回复…</span>
            </div>
          )}

          <div ref={bottomRef} className={styles.bottomSentinel} />
        </div>
      </div>
    </section>
  );
}
