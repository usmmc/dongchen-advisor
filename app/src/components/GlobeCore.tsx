import { useEffect, useRef } from 'react';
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
  /** 居中态球心视口坐标与舞台尺寸 */
  cx: number;
  cy: number;
  stageSize: number;
  globeRadius: number;
  /** 四向贴边态：点击左侧靠右、右侧靠左、上方靠下、下方靠上 */
  dockSide?: DockSide | null;
  dockCx?: number;
  dockCy?: number;
  dockScale?: number;
  /** 每次递增触发一次地球仪方块唤醒涟漪 */
  wakeSignal?: number;
  /** 是否在地球仪表面显示一次性「唤醒东辰」音频解锁悬浮提示 */
  showWakePrompt?: boolean;
  /** 浏览器拦截自动播放时的强调提示文案 */
  wakeBlocked?: boolean;
  onWakeClick?: () => void;
  /** 是否处于奇点爆发前的隐藏态（电影级入场前 0.8 秒隐匿，随后随光爆铸造现身） */
  concealed?: boolean;
  /** 60fps 实时缩放回调（驱动外围环圈与文字零重渲染联动） */
  onZoomFrame?: (liveZoom: number) => void;
  /** 可选向父级暴露复位、唤醒、电影级启动与自检扫描控制 */
  onReady?: (controls: {
    resetView: () => void;
    triggerWake: () => void;
    playCinematicBoot: (durationMs?: number) => void;
    setDiagnosticScan: (active: boolean, sweepAngleRad?: number) => void;
    getZoom: () => number;
  }) => void;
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
  dockCy,
  dockScale = 1,
  wakeSignal = 0,
  showWakePrompt = false,
  wakeBlocked = false,
  concealed = false,
  onWakeClick,
  onZoomFrame,
  onReady
}: GlobeCoreProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rippleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<GlobeController | null>(null);
  const rippleRef = useRef<WakeOverlayController | null>(null);
  const prevDockSideRef = useRef<DockSide | null>(dockSide);
  const onZoomFrameRef = useRef(onZoomFrame);
  onZoomFrameRef.current = onZoomFrame;

  useEffect(() => {
    if (!canvasRef.current || !stageRef.current) return;
    const ctrl = mountGlobe(canvasRef.current, stageRef.current, state, {
      onZoomFrame: (z) => onZoomFrameRef.current?.(z)
    });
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
      },
      playCinematicBoot: (durationMs?: number) => ctrl.playCinematicBoot(durationMs),
      setDiagnosticScan: (active: boolean, sweepAngleRad?: number) =>
        ctrl.setDiagnosticScan(active, sweepAngleRad),
      getZoom: () => ctrl.getZoom()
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

  // 停靠方向或居中↔贴边状态变化时启动无卡顿 GPU 预渲染帧飞行（飞行期间冻结 WebGL 重绘，落地即无缝恢复旋转）
  useEffect(() => {
    if (prevDockSideRef.current !== dockSide) {
      prevDockSideRef.current = dockSide;
      controllerRef.current?.beginDockTransition(dockSide !== null, 470);
    }
  }, [dockSide]);

  useEffect(() => {
    if (wakeSignal > 0) {
      controllerRef.current?.triggerWakeRipple();
      rippleRef.current?.trigger();
    }
  }, [wakeSignal]);

  const info = STATE_COPY[state];
  const promptOffsetY = Math.round(globeRadius * 0.58);
  const isDocked = dockSide !== null;
  const activeCx = isDocked && typeof dockCx === 'number' ? dockCx : cx;
  const activeCy = isDocked && typeof dockCy === 'number' ? dockCy : cy;
  const activeScale = isDocked ? dockScale : 1;

  // 纯 GPU translate3d + scale：绝不改 left/top 触发布局回流
  const tx = (activeCx - stageSize * 0.5).toFixed(1);
  const ty = (activeCy - stageSize * 0.5).toFixed(1);

  return (
    <section
      className={styles.stageRoot}
      data-state={state}
      data-docked={isDocked}
      data-dock-side={dockSide ?? 'center'}
      data-concealed={concealed}
      aria-label={`东辰核心状态：${info.label}`}
    >
      <div
        className={styles.stage}
        ref={stageRef}
        style={{
          width: `${stageSize}px`,
          height: `${stageSize}px`,
          transform: `translate3d(${tx}px, ${ty}px, 0) scale(${activeScale})`
        }}
      >
        <div className={styles.ambientHalo} aria-hidden="true" />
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
