import { useEffect, useRef } from 'react';
import { evaluateWakeRipple } from './wakeRipple';
import styles from './BootGlobeEmblem.module.css';

interface BootGlobeEmblemProps {
  /** 每次递增触发一次唤醒涟漪 */
  wakeSignal: number;
  /** 进入 HUD 过场时放大浮现 */
  handoffActive?: boolean;
  /** 当前是否处于播报中（轻量呼吸浮动） */
  speaking?: boolean;
}

interface DotPoint {
  x: number;
  y: number;
  z: number;
  phase: number;
  land: boolean;
}

function createEmblemPoints(): DotPoint[] {
  const pts: DotPoint[] = [];
  const rings = 18;
  for (let r = 1; r < rings; r++) {
    const lat = (0.5 - r / rings) * Math.PI;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const cols = Math.max(6, Math.round(34 * cosLat));
    for (let c = 0; c < cols; c++) {
      const lon = (c / cols) * Math.PI * 2;
      const x = cosLat * Math.sin(lon);
      const y = sinLat;
      const z = cosLat * Math.cos(lon);
      const wave =
        Math.sin(lon * 2.1 + lat * 1.8) * 0.5 +
        Math.cos(lon * 3.4 - lat * 2.6) * 0.5;
      pts.push({
        x,
        y,
        z,
        phase: lat * 3.2 - lon * 2.0,
        land: wave > 0.08
      });
    }
  }
  return pts;
}

const EMBLEM_POINTS = createEmblemPoints();

/**
 * 开机简报段微型灰度方块地球仪徽章（Canvas 2D）
 * 与 HUD 居中 2.5D 地球仪保持同一几何语言；唤醒时呈现涟漪，切入 HUD 时衔接放大浮现。
 */
export function BootGlobeEmblem({
  wakeSignal,
  handoffActive = false,
  speaking = false
}: BootGlobeEmblemProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wakeStartRef = useRef<number>(-1);
  const speakingRef = useRef(speaking);

  useEffect(() => {
    speakingRef.current = speaking;
  }, [speaking]);

  useEffect(() => {
    if (wakeSignal > 0) {
      wakeStartRef.current = performance.now();
    }
  }, [wakeSignal]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = mq.matches;
    const onMqChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
    };
    mq.addEventListener('change', onMqChange);

    const sizeCss = 88;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(sizeCss * dpr);
    canvas.height = Math.round(sizeCss * dpr);

    let rafId = 0;
    let destroyed = false;
    let prev = performance.now();
    let yaw = -0.8;
    let speakEnv = 0;

    const draw = (now: number) => {
      rafId = 0;
      if (destroyed) return;
      const dt = Math.min(0.05, Math.max(0, (now - prev) / 1000));
      prev = now;

      const targetSpeak = !reduced && speakingRef.current ? 1 : 0;
      speakEnv += (targetSpeak - speakEnv) * Math.min(1, dt * 6.5);
      if (!reduced) {
        yaw = (yaw + dt * (0.28 + speakEnv * 0.22)) % (Math.PI * 2);
      }

      const wake =
        wakeStartRef.current >= 0 && !reduced
          ? evaluateWakeRipple(now - wakeStartRef.current)
          : { active: false, progress: 0, envelope: 0 };

      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const R = w * 0.36;

      ctx.clearRect(0, 0, w, h);

      // 柔和球体底影（浅色模式下保持克制灰阶雕塑感）
      const sphereGrad = ctx.createRadialGradient(
        cx - R * 0.32,
        cy - R * 0.32,
        R * 0.1,
        cx,
        cy,
        R * 1.06
      );
      sphereGrad.addColorStop(0, '#eef2f7');
      sphereGrad.addColorStop(0.68, '#d7dfe9');
      sphereGrad.addColorStop(1, '#bcc7d6');
      ctx.fillStyle = sphereGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fill();

      // 唤醒涟漪外环
      if (wake.active) {
        const rr = R * (0.95 + wake.progress * 0.42);
        const grad = ctx.createRadialGradient(cx, cy, Math.max(1, rr - 8 * dpr), cx, cy, rr + 8 * dpr);
        grad.addColorStop(0, 'rgba(12, 89, 196, 0)');
        grad.addColorStop(0.5, `rgba(12, 89, 196, ${(0.28 * wake.envelope).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(12, 89, 196, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, rr + 8 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }

      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const pitch = 0.24;
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      for (let i = 0; i < EMBLEM_POINTS.length; i++) {
        const p = EMBLEM_POINTS[i];
        const x1 = cosY * p.x + sinY * p.z;
        const z1 = -sinY * p.x + cosY * p.z;
        const y2 = cosP * p.y - sinP * z1;
        const z2 = sinP * p.y + cosP * z1;
        if (z2 <= 0.04) continue;

        let radial = 1.0 + (p.land ? 0.03 : 0);
        if (!reduced && speakEnv > 0.01) {
          const wave = Math.sin(p.phase - now * 0.0042) * 0.5 + 0.5;
          radial += speakEnv * (p.land ? 0.055 : 0.02) * wave;
        }
        if (wake.active) {
          const distFromFront = 1 - Math.max(0, Math.min(1, z2));
          const delta = distFromFront - wake.progress * 1.05;
          const bump = Math.exp(-(delta * delta) / 0.045) * wake.envelope;
          radial += bump * 0.09;
        }

        const sx = cx + x1 * R * radial;
        const sy = cy - y2 * R * radial;
        const tileHalf = (p.land ? 1.85 : 1.15) * dpr * (0.65 + 0.35 * z2);
        const shade = p.land
          ? Math.round(52 + (1 - z2) * 58)
          : Math.round(138 + (1 - z2) * 42);
        ctx.fillStyle = `rgba(${shade}, ${shade + 8}, ${shade + 18}, ${(0.35 + 0.65 * z2).toFixed(2)})`;
        ctx.beginPath();
        ctx.roundRect(sx - tileHalf, sy - tileHalf, tileHalf * 2, tileHalf * 2, tileHalf * 0.5);
        ctx.fill();
      }

      if (!reduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      mq.removeEventListener('change', onMqChange);
    };
  }, []);

  return (
    <div
      className={styles.emblem}
      data-handoff={handoffActive}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className={styles.canvas} />
    </div>
  );
}
