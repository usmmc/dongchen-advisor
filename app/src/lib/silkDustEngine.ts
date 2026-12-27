import type { AssistantState } from '../types/dongchen';
import type { DockSide } from './arcGeometry';

/**
 * 东辰 · 飘渺丝绸白色粉末粒子引擎（严格从左往右层流漂移）
 *
 * 美术设计原则：
 * - 非随机星点/杂乱飘散，而是 5 条相互交叠的相干丝绸缎带流场（后景 3 条主丝带 + 前景 2 条轻纱微丝），
 *   所有白色/铂银微粉粒子严格沿 +X 方向从左向右平滑飘动；
 * - 丝带具备真实丝绸的轻柔扭转（宽度沿波峰收束为致密银白粉脊、波谷舒展为半透轻纱），
 *   并在掠过居中 2.5D 地球仪外缘时产生柔和流线偏折；
 * - 预烘焙离屏柔焦粉末贴图，单帧 Canvas 2D 零分配绘制，桌面端稳态 60 FPS；
 * - 完整尊重 prefers-reduced-motion（开启时渲染静谧定格丝绸构图并停止循环）与页面切后台自动暂停。
 */

export interface SilkDustAnchor {
  cx: number;
  cy: number;
  globeRadius: number;
}

export interface SilkDustDock {
  side: DockSide;
  clearLeft: number;
  clearRight: number;
  clearTop?: number;
  clearBottom?: number;
}

export interface SilkDustController {
  setThrottled?: (throttled: boolean) => void;
  setDocked: (dock: SilkDustDock | null) => void;
  setAnchor: (anchor: SilkDustAnchor) => void;
  setState: (state: AssistantState) => void;
  triggerWakeGust: () => void;
  setTransitioning: (active: boolean) => void;
  destroy: () => void;
}

interface SilkRibbon {
  /** 基准垂直位置比例（相对视口高度） */
  yRatio: number;
  /** 从左到右的轻微倾角抬升比例（负值代表自左下向右上轻扬） */
  slopeRatio: number;
  /** 丝带主波幅（相对视口高度） */
  amp1: number;
  /** 丝带次波幅（相对视口高度） */
  amp2: number;
  /** 主波空间频率（周期数 / 屏宽） */
  freq1: number;
  /** 次波空间频率 */
  freq2: number;
  /** 波峰向右行进角速度 */
  waveSpeed1: number;
  waveSpeed2: number;
  /** 丝带扭转半宽（px 基准，随高度自适应） */
  halfWidthRatio: number;
  /** 丝带扭转频率与行进速度（营造丝绸翻折的致密亮脊与轻纱宽幅） */
  twistFreq: number;
  twistSpeed: number;
  phase1: number;
  phase2: number;
  twistPhase: number;
  /** 基准透明度与粒子流速度倍率 */
  alphaScale: number;
  flowSpeed: number;
  /** 丝绸轻纱核心底雾透明度 */
  veilAlpha: number;
}

interface PowderGrain {
  ribbonIdx: number;
  /** 沿屏幕横向归一化进度 u ∈ [-0.08, 1.08]，严格递增（左 → 右） */
  u: number;
  /** 丝带法向偏移 v ∈ [-1.6, 1.6]，高斯集中于丝带粉脊 */
  v: number;
  /** 纵向细微起伏相位 */
  ripplePhase: number;
  /** 粒子自身速度微差（保持层流一致性，不散乱） */
  speedJitter: number;
  /** 粒子半径（px） */
  size: number;
  /** 粒子基准亮度 */
  alpha: number;
  /** 贴图索引：0 锐利白粉微粒，1 柔和银白粉末，2 微晕柔雾粉点 */
  spriteIdx: 0 | 1 | 2;
  /** 闪烁相位（极克制的丝质微光呼吸） */
  shimmerPhase: number;
  shimmerRate: number;
}

const BACK_RIBBONS: SilkRibbon[] = [
  {
    yRatio: 0.34,
    slopeRatio: -0.055,
    amp1: 0.052,
    amp2: 0.022,
    freq1: 1.05,
    freq2: 2.15,
    waveSpeed1: 0.36,
    waveSpeed2: 0.58,
    halfWidthRatio: 0.072,
    twistFreq: 1.45,
    twistSpeed: 0.42,
    phase1: 0.3,
    phase2: 1.7,
    twistPhase: 0.5,
    alphaScale: 0.88,
    flowSpeed: 0.036,
    veilAlpha: 0.042
  },
  {
    yRatio: 0.52,
    slopeRatio: -0.03,
    amp1: 0.064,
    amp2: 0.026,
    freq1: 0.92,
    freq2: 1.88,
    waveSpeed1: 0.31,
    waveSpeed2: 0.52,
    halfWidthRatio: 0.088,
    twistFreq: 1.28,
    twistSpeed: 0.35,
    phase1: 2.15,
    phase2: 0.65,
    twistPhase: 1.9,
    alphaScale: 1.0,
    flowSpeed: 0.042,
    veilAlpha: 0.05
  },
  {
    yRatio: 0.69,
    slopeRatio: -0.045,
    amp1: 0.048,
    amp2: 0.02,
    freq1: 1.15,
    freq2: 2.35,
    waveSpeed1: 0.28,
    waveSpeed2: 0.47,
    halfWidthRatio: 0.068,
    twistFreq: 1.62,
    twistSpeed: 0.38,
    phase1: 4.1,
    phase2: 2.8,
    twistPhase: 3.1,
    alphaScale: 0.82,
    flowSpeed: 0.032,
    veilAlpha: 0.036
  }
];

const FRONT_RIBBONS: SilkRibbon[] = [
  {
    yRatio: 0.56,
    slopeRatio: -0.068,
    amp1: 0.042,
    amp2: 0.017,
    freq1: 0.86,
    freq2: 1.75,
    waveSpeed1: 0.44,
    waveSpeed2: 0.68,
    halfWidthRatio: 0.052,
    twistFreq: 1.38,
    twistSpeed: 0.48,
    phase1: 1.15,
    phase2: 3.4,
    twistPhase: 2.4,
    alphaScale: 0.62,
    flowSpeed: 0.054,
    veilAlpha: 0.022
  },
  {
    yRatio: 0.44,
    slopeRatio: -0.035,
    amp1: 0.034,
    amp2: 0.014,
    freq1: 1.24,
    freq2: 2.48,
    waveSpeed1: 0.39,
    waveSpeed2: 0.61,
    halfWidthRatio: 0.04,
    twistFreq: 1.72,
    twistSpeed: 0.44,
    phase1: 3.65,
    phase2: 0.9,
    twistPhase: 0.85,
    alphaScale: 0.48,
    flowSpeed: 0.048,
    veilAlpha: 0.016
  }
];

/** 确定性伪随机（保证每次打开构图优雅一致、分布均匀） */
function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 近似高斯分布，使微粉自然聚集于丝绸缎带粉脊并向边缘羽化 */
function gaussianSpread(rand: () => number): number {
  const sum = rand() + rand() + rand() + rand() - 2;
  return sum * 0.72;
}

function createPowderSprite(
  radius: number,
  coreColor: string,
  midColor: string,
  outerStop: number
): HTMLCanvasElement {
  const size = Math.max(8, Math.ceil(radius * 2 + 4));
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const half = size / 2;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, coreColor);
  grad.addColorStop(outerStop, midColor);
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

function evaluateRibbonSpine(
  ribbon: SilkRibbon,
  u: number,
  t: number,
  height: number
): { y: number; halfW: number; ridgeBoost: number } {
  const twoPi = Math.PI * 2;
  const wave1 = Math.sin(u * ribbon.freq1 * twoPi - t * ribbon.waveSpeed1 + ribbon.phase1);
  const wave2 = Math.sin(u * ribbon.freq2 * twoPi - t * ribbon.waveSpeed2 + ribbon.phase2);
  const slopeOffset = (u - 0.5) * ribbon.slopeRatio * height;
  const y =
    height * ribbon.yRatio +
    slopeOffset +
    (wave1 * ribbon.amp1 + wave2 * ribbon.amp2) * height;

  // 丝绸翻折因子：pinch 接近 0 时丝带收窄为高密粉脊，接近 1 时舒展为薄纱
  const twistCos = Math.cos(
    u * ribbon.twistFreq * twoPi - t * ribbon.twistSpeed + ribbon.twistPhase
  );
  const pinch = 0.24 + 0.76 * Math.abs(twistCos);
  const halfW = Math.max(14, height * ribbon.halfWidthRatio * pinch);
  const ridgeBoost = 1.0 + (1.0 - pinch) * 0.65;
  return { y, halfW, ridgeBoost };
}

function edgeEnvelope(u: number): number {
  const fadeIn = Math.min(1, Math.max(0, (u + 0.06) / 0.18));
  const fadeOut = Math.min(1, Math.max(0, (1.06 - u) / 0.18));
  const sIn = fadeIn * fadeIn * (3 - 2 * fadeIn);
  const sOut = fadeOut * fadeOut * (3 - 2 * fadeOut);
  return sIn * sOut;
}

export function mountSilkDust(
  canvas: HTMLCanvasElement,
  layer: 'back' | 'front',
  initialAnchor: SilkDustAnchor,
  initialState: AssistantState = 'idle'
): SilkDustController {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) {
    return {
      setDocked: () => {},
      setAnchor: () => {},
      setState: () => {},
      triggerWakeGust: () => {},
      setTransitioning: () => {},
      destroy: () => {}
    };
  }

  const ribbons = layer === 'back' ? BACK_RIBBONS : FRONT_RIBBONS;
  const baseCount = layer === 'back' ? 1180 : 380;
  const rand = createRng(layer === 'back' ? 20261224 : 91827364);

  const sprites: [HTMLCanvasElement, HTMLCanvasElement, HTMLCanvasElement] = [
    createPowderSprite(4, 'rgba(255, 255, 255, 1)', 'rgba(236, 243, 255, 0.56)', 0.4),
    createPowderSprite(7, 'rgba(246, 250, 255, 0.92)', 'rgba(218, 231, 250, 0.32)', 0.44),
    createPowderSprite(14, 'rgba(236, 244, 255, 0.52)', 'rgba(202, 218, 244, 0.14)', 0.48)
  ];

  const grains: PowderGrain[] = [];
  for (let i = 0; i < baseCount; i++) {
    const ribbonIdx = i % ribbons.length;
    const v = gaussianSpread(rand);
    const isSoftPuff = rand() < 0.12;
    const isFineCrisp = !isSoftPuff && rand() < 0.62;
    const spriteIdx: 0 | 1 | 2 = isSoftPuff ? 2 : isFineCrisp ? 0 : 1;
    const size =
      spriteIdx === 0
        ? 0.65 + rand() * 1.05
        : spriteIdx === 1
          ? 1.25 + rand() * 1.35
          : 2.6 + rand() * 2.6;

    // 越靠近丝带粉脊，粒子越晶莹细腻；远离粉脊则化作轻盈粉雾
    const spineProximity = Math.exp(-(v * v) * 1.45);
    const alpha =
      (spriteIdx === 2 ? 0.14 + rand() * 0.18 : 0.24 + rand() * 0.56) *
      (0.32 + 0.68 * spineProximity);

    grains.push({
      ribbonIdx,
      u: -0.06 + rand() * 1.12,
      v,
      ripplePhase: rand() * Math.PI * 2,
      speedJitter: 0.84 + rand() * 0.34,
      size,
      alpha,
      spriteIdx,
      shimmerPhase: rand() * Math.PI * 2,
      shimmerRate: 0.8 + rand() * 1.5
    });
  }

  let anchor: SilkDustAnchor = { ...initialAnchor };
  let assistantState: AssistantState = initialState;
  let width = 1280;
  let height = 720;
  let dpr = 1;
  let simTime = layer === 'back' ? 12.4 : 26.8;
  let wakeGust = 0;
  let speedMultiplier = 1;
  let rafId: number | null = null;
  let lastFrameMs = 0;
  let destroyed = false;
  let transitioning = false;

  const mediaReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = mediaReduced.matches;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(320, Math.round(rect.width || window.innerWidth));
    height = Math.max(320, Math.round(rect.height || window.innerHeight));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const drawSilkVeils = (t: number) => {
    const samples = 52;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let r = 0; r < ribbons.length; r++) {
      const ribbon = ribbons[r];
      const baseVeil = ribbon.veilAlpha * (1 + wakeGust * 0.45);
      if (baseVeil <= 0.002) continue;

      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const x = u * width;
        const spine = evaluateRibbonSpine(ribbon, u, t, height);
        const y = applyGlobeDeflection(x, spine.y, anchor, layer);
        pts.push([x, y]);
      }

      const traceSpine = () => {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i];
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      };

      // 四阶同心高斯羽化薄纱（由极薄宽雾渐收至晶莹丝脊，彻底消除生硬描边边界）
      const passes: Array<[number, number]> = [
        [height * ribbon.halfWidthRatio * 0.95, baseVeil * 0.16],
        [height * ribbon.halfWidthRatio * 0.56, baseVeil * 0.26],
        [height * ribbon.halfWidthRatio * 0.28, baseVeil * 0.36],
        [Math.max(1.8, height * ribbon.halfWidthRatio * 0.08), baseVeil * 0.62]
      ];

      for (let pIdx = 0; pIdx < passes.length; pIdx++) {
        const [lw, alpha] = passes[pIdx];
        const grad = ctx.createLinearGradient(0, 0, width, 0);
        grad.addColorStop(0, 'rgba(232, 240, 255, 0)');
        grad.addColorStop(0.16, `rgba(232, 240, 255, ${(alpha * 0.6).toFixed(4)})`);
        grad.addColorStop(0.5, `rgba(246, 250, 255, ${alpha.toFixed(4)})`);
        grad.addColorStop(0.84, `rgba(232, 240, 255, ${(alpha * 0.6).toFixed(4)})`);
        grad.addColorStop(1, 'rgba(232, 240, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = lw;
        traceSpine();
        ctx.stroke();
      }
    }

    ctx.restore();
  };

  let dockBounds: SilkDustDock | null = null;
  let dockTarget = 0;
  let dockFade = 0;
  const renderFrame = (dt: number) => {
    const targetSpeed =
      assistantState === 'speaking'
        ? 1.32
        : assistantState === 'thinking'
          ? 1.24
          : assistantState === 'listening'
            ? 0.78
            : 1.0;

    speedMultiplier += (targetSpeed - speedMultiplier) * Math.min(1, dt * 3.5);
    wakeGust = Math.max(0, wakeGust - dt * 0.85);
    const activeSpeed = speedMultiplier + wakeGust * 0.85;

    if (!reducedMotion) {
      simTime += dt * activeSpeed;
    }

    ctx.clearRect(0, 0, width, height);

    // 1. 极克制的丝绸轻纱底晕，建立绵延飘渺的织物感
    drawSilkVeils(simTime);

    // 2. 白色粉末微粒（严格从左往右层流滑行）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const compactScale = width <= 1180 ? 0.78 : 1;
    const countToDraw = Math.round(grains.length * compactScale);

    for (let i = 0; i < countToDraw; i++) {
      const p = grains[i];
      const ribbon = ribbons[p.ribbonIdx];

      if (!reducedMotion) {
        p.u += ribbon.flowSpeed * p.speedJitter * activeSpeed * dt;
        if (p.u > 1.08) {
          p.u -= 1.16;
        }
      }

      const env = edgeEnvelope(p.u);
      if (env <= 0.005) continue;

      const x = p.u * width;
      const spine = evaluateRibbonSpine(ribbon, p.u, simTime, height);

      // 法向微幅丝缕波动（与行进方向同相，保持丝绸织纹连贯）
      const strandWave =
        Math.sin(p.u * 14.0 - simTime * 1.45 + p.ripplePhase) * 3.4;
      let y = spine.y + p.v * spine.halfW + strandWave;
      y = applyGlobeDeflection(x, y, anchor, layer);

      if (y < -20 || y > height + 20) continue;

      // 前景丝带在球体正中略作柔和透明避让，突出 2.5D 方块细节，仅轻拂球体边缘
      let globeFade = 1;
      if (layer === 'front') {
        const dx = x - anchor.cx;
        const dy = y - anchor.cy;
        const dist = Math.hypot(dx, dy);
        const coreR = anchor.globeRadius * 0.72;
        const rimR = anchor.globeRadius * 1.18;
        if (dist < rimR) {
          const k = Math.max(0, (dist - coreR) / Math.max(1, rimR - coreR));
          globeFade = 0.24 + 0.76 * (k * k);
        }
      }

      const shimmer =
        0.78 + 0.22 * Math.sin(simTime * p.shimmerRate + p.shimmerPhase);
      const finalAlpha = Math.min(
        0.92,
        p.alpha * ribbon.alphaScale * spine.ridgeBoost * env * shimmer * globeFade * (1 + wakeGust * 0.28)
      );

      if (finalAlpha <= 0.015) continue;

      const sprite = sprites[p.spriteIdx];
      const drawDiameter = p.size * (p.spriteIdx === 2 ? 3.2 : 2.5);
      ctx.globalAlpha = finalAlpha;
      ctx.drawImage(
        sprite,
        x - drawDiameter * 0.5,
        y - drawDiameter * 0.5,
        drawDiameter,
        drawDiameter
      );
    }

    ctx.restore();

    // Mask the composited layer once, including the soft edges of each sprite.
    dockFade += (dockTarget - dockFade) * (reducedMotion ? 1 : 1 - Math.exp(-10 * dt));
    if (Math.abs(dockTarget - dockFade) < 0.005) dockFade = dockTarget;
    if (dockBounds && dockFade && width > 0) {
      const vertical = dockBounds.side === 'top' || dockBounds.side === 'bottom';
      const axisSize = vertical ? height : width;
      const mask = vertical ? ctx.createLinearGradient(0, 0, 0, height) : ctx.createLinearGradient(0, 0, width, 0);
      const outer = `rgba(0,0,0,${1 - dockFade * 0.15})`;
      const inner = `rgba(0,0,0,${1 - dockFade * 0.78})`;
      const stop = (x: number, color: string) => mask.addColorStop(Math.max(0, Math.min(1, x / axisSize)), color);
      if (vertical) {
        const start = dockBounds.clearTop ?? 0, end = dockBounds.clearBottom ?? height;
        stop(Math.max(0, start - 24), outer); stop(start, inner); stop(end, inner); stop(Math.min(height, end + 24), outer);
      } else {
        const { clearLeft, clearRight } = dockBounds;
        stop(Math.max(0, clearLeft - 24), outer); stop(clearLeft, inner); stop(clearRight, inner); stop(Math.min(width, clearRight + 24), outer);
      }
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = mask;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  };

  let throttled = false;
  let skipNext = false;
  const loop = (now: number) => {
    if (destroyed) return;
    if (document.hidden) {
      rafId = null;
      return;
    }
    if (transitioning) { rafId = window.requestAnimationFrame(loop); return; }
    // Keep lastFrameMs at the last rendered frame so dt includes skipped time.
    if (throttled && skipNext) {
      skipNext = false;
      rafId = window.requestAnimationFrame(loop);
      return;
    }
    skipNext = throttled;
    const dt = lastFrameMs === 0 ? 0.016 : Math.min(0.05, Math.max(0.001, (now - lastFrameMs) / 1000));
    lastFrameMs = now;
    renderFrame(dt);
    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(loop);
    } else {
      rafId = null;
    }
  };

  const start = () => {
    if (destroyed) return;
    if (rafId !== null) return;
    lastFrameMs = 0;
    if (reducedMotion) {
      renderFrame(0);
    } else {
      rafId = window.requestAnimationFrame(loop);
    }
  };

  const stop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };

  const handleResize = () => {
    resize();
    if (reducedMotion) {
      renderFrame(0);
    }
  };

  const handleVisibility = () => {
    if (document.hidden) {
      stop();
    } else {
      start();
    }
  };

  const handleReducedChange = (e: MediaQueryListEvent) => {
    reducedMotion = e.matches;
    stop();
    start();
  };

  resize();
  start();

  window.addEventListener('resize', handleResize);
  document.addEventListener('visibilitychange', handleVisibility);
  mediaReduced.addEventListener('change', handleReducedChange);

  return {
    setThrottled(value) {
      if (throttled === value) return;
      throttled = value;
      skipNext = false;
    },
    setDocked: (dock) => {
      if (destroyed) return;
      if (dock) dockBounds = { ...dock };
      dockTarget = dock ? 1 : 0;
      if (reducedMotion) renderFrame(0);
    },
    setAnchor: (next) => {
      anchor = { ...next };
      if (reducedMotion) renderFrame(0);
    },
    setState: (next) => {
      assistantState = next;
    },
    setTransitioning: (active) => {
      if (transitioning && !active) lastFrameMs = 0;
      transitioning = active;
      if (!active && !rafId && !destroyed && !document.hidden && !reducedMotion) {
        rafId = window.requestAnimationFrame(loop);
      }
    },
    triggerWakeGust: () => {
      if (!reducedMotion) {
        wakeGust = 1.0;
      }
    },
    destroy: () => {
      destroyed = true;
      stop();
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      mediaReduced.removeEventListener('change', handleReducedChange);
    }
  };
}

/**
 * 丝绸流经居中 2.5D 地球仪附近时的柔和势流绕行偏折，
 * 让白色粉末流像轻纱一样优雅绕过球体轮廓，同时保持严格自左向右流动。
 */
function applyGlobeDeflection(
  x: number,
  y: number,
  anchor: SilkDustAnchor,
  layer: 'back' | 'front'
): number {
  const dx = x - anchor.cx;
  const dy = y - anchor.cy;
  const influenceR = anchor.globeRadius * (layer === 'back' ? 1.55 : 1.32);
  const distSq = dx * dx + dy * dy;
  const maxSq = influenceR * influenceR;
  if (distSq >= maxSq || distSq < 1) return y;

  const dist = Math.sqrt(distSq);
  const falloff = 1 - dist / influenceR;
  const smooth = falloff * falloff * (3 - 2 * falloff);
  const strength = layer === 'back' ? 22 : 12;
  const sign = dy >= 0 ? 1 : -1;
  // 靠近赤道平缓绕向南北外缘，避免在球心处突兀折角
  const verticalFactor = Math.min(1, Math.abs(dy) / Math.max(24, anchor.globeRadius * 0.42) + 0.25);
  return y + sign * smooth * strength * verticalFactor;
}
