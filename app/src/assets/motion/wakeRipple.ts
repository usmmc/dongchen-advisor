import { clamp01, easeOutQuart, MOTION_DURATIONS } from './curves';

/**
 * 唤醒东辰：地球仪外围涟漪叠加层（Canvas 2D 轻量光波素材）
 * 与 WebGL 球面方块径向涟漪共享同一起始时间戳与时长，
 * 在唤醒瞬间从球心向外荡开两层柔和克制的灰度银光波纹，并在结束后自动停止循环（零常驻消耗）。
 */

export interface WakeRippleState {
  active: boolean;
  /** 0 -> 1 归一化进度 */
  progress: number;
  /** 涟漪强度包络（快速起峰，平滑衰减） */
  envelope: number;
}

export function evaluateWakeRipple(elapsedMs: number): WakeRippleState {
  const duration = MOTION_DURATIONS.wakeRippleMs;
  if (elapsedMs < 0 || elapsedMs >= duration) {
    return { active: false, progress: 0, envelope: 0 };
  }
  const t = clamp01(elapsedMs / duration);
  const progress = easeOutQuart(t);
  const attack = clamp01(t / 0.14);
  const decay = Math.pow(1 - t, 1.55);
  return {
    active: true,
    progress,
    envelope: attack * decay
  };
}

export interface WakeOverlayController {
  trigger: () => void;
  destroy: () => void;
}

export function mountWakeRippleOverlay(
  canvas: HTMLCanvasElement,
  container: HTMLElement
): WakeOverlayController {
  const ctx = canvas.getContext('2d');
  let rafId = 0;
  let startTime = -1;
  let destroyed = false;

  const syncSize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.max(1, Math.round(container.clientWidth * dpr));
    const h = Math.max(1, Math.round(container.clientHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  };

  syncSize();
  const ro = new ResizeObserver(syncSize);
  ro.observe(container);

  const clear = () => {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const drawFrame = (now: number) => {
    rafId = 0;
    if (destroyed || !ctx || startTime < 0) return;

    const elapsed = now - startTime;
    const state = evaluateWakeRipple(elapsed);
    clear();

    if (!state.active) {
      startTime = -1;
      return;
    }

    const w = canvas.width;
    const h = canvas.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const baseRadius = Math.min(w, h) * 0.36;

    // 主银白涟漪环（无生硬实线，用径向渐变形成柔和光带）
    const r1 = baseRadius * (0.72 + state.progress * 0.62);
    const band1 = Math.max(14, baseRadius * 0.16);
    const g1 = ctx.createRadialGradient(cx, cy, Math.max(1, r1 - band1), cx, cy, r1 + band1);
    const a1 = 0.24 * state.envelope;
    g1.addColorStop(0, 'rgba(216, 232, 255, 0)');
    g1.addColorStop(0.5, `rgba(216, 232, 255, ${a1.toFixed(4)})`);
    g1.addColorStop(1, 'rgba(130, 196, 255, 0)');
    ctx.fillStyle = g1;
    ctx.beginPath();
    ctx.arc(cx, cy, r1 + band1, 0, Math.PI * 2);
    ctx.fill();

    // 滞后二次余波（赋予呼吸层次感）
    const delayed = evaluateWakeRipple(elapsed - 190);
    if (delayed.active) {
      const r2 = baseRadius * (0.64 + delayed.progress * 0.58);
      const band2 = Math.max(12, baseRadius * 0.13);
      const g2 = ctx.createRadialGradient(cx, cy, Math.max(1, r2 - band2), cx, cy, r2 + band2);
      const a2 = 0.16 * delayed.envelope;
      g2.addColorStop(0, 'rgba(156, 212, 255, 0)');
      g2.addColorStop(0.5, `rgba(156, 212, 255, ${a2.toFixed(4)})`);
      g2.addColorStop(1, 'rgba(156, 212, 255, 0)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.arc(cx, cy, r2 + band2, 0, Math.PI * 2);
      ctx.fill();
    }

    rafId = requestAnimationFrame(drawFrame);
  };

  return {
    trigger() {
      if (destroyed) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        clear();
        return;
      }
      startTime = performance.now();
      if (!rafId) {
        rafId = requestAnimationFrame(drawFrame);
      }
    },
    destroy() {
      destroyed = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      ro.disconnect();
      clear();
    }
  };
}
