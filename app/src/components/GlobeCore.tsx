import { useEffect, useRef } from 'react';
import { TASSEL_SILVER_ART } from '../assets/art';
import {
  mountWakeRippleOverlay,
  type WakeOverlayController
} from '../assets/motion/wakeRipple';
import type { DockSide } from '../lib/arcGeometry';
import { mountGlobe, type GlobeController } from '../lib/globeEngine';
import type { AssistantState } from '../types/dongchen';
import { VolumeIcon } from './Icons';
import styles from './GlobeCore.module.css';

interface GlobeCoreProps {
  state: AssistantState;
  /** 居中态球心视口坐标与舞台尺寸（由 arcGeometry 统一计算） */
  cx: number;
  cy: number;
  stageSize: number;
  globeRadius: number;
  /** 半屏贴边态：点击选项后迅速放大并贴靠被点击按钮所在一侧，仅露出一半饱满球体 */
  dockSide?: DockSide | null;
  dockCx?: number;
  dockScale?: number;
  /** 每次递增触发一次地球仪方块唤醒涟漪 */
  wakeSignal?: number;
  /** 是否在地球仪表面显示一次性「唤醒东辰」音频解锁悬浮提示 */
  showWakePrompt?: boolean;
  /** 浏览器拦截自动播放时的强调提示文案 */
  wakeBlocked?: boolean;
  onWakeClick?: () => void;
  /** 可选向父级暴露复位与唤醒方法 */
  onReady?: (controls: { resetView: () => void; triggerWake: () => void }) => void;
}

const STATE_COPY: Record<AssistantState, { label: string; hint: string }> = {
  idle: { label: '待机缓转', hint: '拖拽旋转 · 滚轮缩放 · 双击复位' },
  listening: { label: '聆听微聚', hint: '正在专注接收您的语音输入' },
  thinking: { label: '思考流动', hint: '正在检索与整理方案' },
  speaking: { label: '播报浮动', hint: '正在播报核心结论并同步字幕' }
};

export function GlobeCore({
  state,
  cx,
  cy,
  stageSize,
  globeRadius,
  dockSide = null,
  dockCx,
  dockScale = 1,
  wakeSignal = 0,
  showWakePrompt = false,
  wakeBlocked = false,
  onWakeClick,
  onReady
}: GlobeCoreProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rippleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<GlobeController | null>(null);
  const rippleRef = useRef<WakeOverlayController | null>(null);

  useEffect(() => {
    if (!canvasRef.current || !stageRef.current) return;
    const ctrl = mountGlobe(canvasRef.current, stageRef.current, state);
    controllerRef.current = ctrl;

    let rippleCtrl: WakeOverlayController | null = null;
    if (rippleCanvasRef.current) {
      rippleCtrl = mountWakeRippleOverlay(rippleCanvasRef.current, stageRef.current);
      rippleRef.current = rippleCtrl;
    }

    onReady?.({
      resetView: () => ctrl.resetView(),
      triggerWake: () => {
        ctrl.triggerWakeRipple();
        rippleCtrl?.trigger();
      }
    });

    return () => {
      ctrl.destroy();
      rippleCtrl?.destroy();
      controllerRef.current = null;
      rippleRef.current = null;
    };
    // Mount once; state and wake updates flow imperatively
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    controllerRef.current?.setState(state);
  }, [state]);

  useEffect(() => {
    controllerRef.current?.setDocked(dockSide !== null);
  }, [dockSide]);

  useEffect(() => {
    if (wakeSignal > 0) {
      controllerRef.current?.triggerWakeRipple();
      rippleRef.current?.trigger();
    }
  }, [wakeSignal]);

  const info = STATE_COPY[state];
  const promptOffsetY = Math.round(globeRadius * 0.44);
  const isDocked = dockSide !== null;
  const activeCx = isDocked && typeof dockCx === 'number' ? dockCx : cx;
  const activeScale = isDocked ? dockScale : 1;

  return (
    <section
      className={styles.stageRoot}
      data-state={state}
      data-docked={isDocked}
      data-dock-side={dockSide ?? 'center'}
      aria-label={`东辰核心状态：${info.label}`}
    >
      <div
        className={styles.stage}
        ref={stageRef}
        style={{
          left: `${activeCx}px`,
          top: `${cy}px`,
          width: `${stageSize}px`,
          height: `${stageSize}px`,
          transform: `translate(-50%, -50%) scale(${activeScale})`
        }}
      >
        <div className={styles.ambientHalo} aria-hidden="true" />
        {/* Nano Banana 高清「流苏白银」环绕星环微晕（半屏贴边放大时同步缩放） */}
        <div className={styles.silverAuraRing} aria-hidden="true">
          <img
            src={TASSEL_SILVER_ART.arcSilverRim}
            alt=""
            className={styles.auraArcTop}
          />
          <img
            src={TASSEL_SILVER_ART.arcSilverRim}
            alt=""
            className={styles.auraArcBottom}
          />
        </div>
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          role="img"
          aria-label={`2.5D 灰度旋转地球仪，当前状态：${info.label}（双击可复位视角）`}
        />
        <canvas
          ref={rippleCanvasRef}
          className={styles.rippleCanvas}
          aria-hidden="true"
        />

        {!isDocked && showWakePrompt && onWakeClick && (
          <div
            className={styles.wakeOverlay}
            style={{ transform: `translate(-50%, ${promptOffsetY}px)` }}
          >
            <button
              type="button"
              className={styles.wakePromptBtn}
              data-blocked={wakeBlocked}
              onClick={onWakeClick}
              aria-label="唤醒东辰并解锁浏览器音频播放"
            >
              <VolumeIcon size={14} />
              <span>{wakeBlocked ? '点击唤醒东辰 · 解锁语音播报' : '唤醒东辰 · 解锁音频'}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
