export type BootAct = 'singularity' | 'assembly' | 'diagnostic' | 'lockin' | 'done';

export interface DiagnosticStation {
  id: string;
  code: string;
  label: string;
  detail: string;
  status: 'pending' | 'scanning' | 'ok' | 'warn' | 'error';
}

export interface BootChoreographyState {
  act: BootAct;
  progress: number;
  /** Canvas radians, clockwise from the positive X axis. */
  sweepAngleRad: number;
  astrolabeOpacity: number;
  astrolabeScale: number;
  astrolabeRotationDeg: number;
  haloUnfurlProgress: number;
  hudRevealProgress: number;
  sealVisible: boolean;
  stations: Array<DiagnosticStation & {
    x: number; y: number; anchorX: number; anchorY: number; align: 'left' | 'right';
  }>;
}

export interface BootChoreographyController {
  updateStations: (stations: DiagnosticStation[]) => void;
  updateLayout: (cx: number, cy: number, globeRadius: number, width: number, height: number) => void;
  skip: () => void;
  replay: () => void;
  destroy: () => void;
}

export interface BootLayout {
  cx: number; cy: number; globeRadius: number; width: number; height: number;
}

export interface BootCallbacks {
  onFrame?: (state: BootChoreographyState) => void;
  onGlobeAssemble?: () => void;
  onLockIn?: () => void;
  onComplete?: () => void;
}

const TAU = Math.PI * 2;
const startAngle = -TAU / 6;
const unit = (v: number) => Math.min(1, Math.max(0, v));
function ease(value: number) {
  const p = unit(value);
  return p * p * (3 - 2 * p);
}
const defaults: DiagnosticStation[] = [
  ['CORE', '本地算力与硬件遥测'], ['LINK', '网络与服务连接'], ['MODEL', '推理引擎'],
  ['VOICE', '语音通道'], ['MEMORY', '记忆索引'], ['TOOLS', '工具与执行环境']
].map(([id, label], i) => ({ id, label, code: `0${i + 1} // ${id}`, detail: '', status: 'pending' }));

function position(layout: BootLayout, data: DiagnosticStation[]): BootChoreographyState['stations'] {
  const { cx, cy, width, height, globeRadius: r } = layout;
  const clearance = Math.min(196, width * 0.21);
  const orbit = Math.max(r * 1.38 + 1, Math.min(r * 1.76, cx - clearance, width - cx - clearance,
    (Math.min(cy, height - cy) - 42) / Math.sin(TAU / 6)));
  return defaults.map((fallback, i) => {
    const angle = startAngle + i * TAU / 6;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    return {
      ...(data[i] ?? fallback), x: cx + orbit * dx, y: cy + orbit * dy,
      anchorX: cx + r * dx, anchorY: cy + r * dy, align: dx > 0 ? 'left' : 'right'
    };
  });
}

const silk = '#c4e3fa', ice = '#f7fdff';
function ring(c: CanvasRenderingContext2D, r: number, from = 0, to = TAU) {
  c.beginPath();
  c.arc(0, 0, r, from, to);
  c.stroke();
}
function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}

function singularity(c: CanvasRenderingContext2D, layout: BootLayout, t: number) {
  const { width, height, cx, cy, globeRadius: r } = layout;
  if (t < 0.78) {
    const p = t / 0.78;
    const pitch = Math.log((1 + Math.sqrt(5)) / 2) / (Math.PI / 2);
    c.globalAlpha = 0.8 * (1 - ease((p - 0.9) * 10));
    c.beginPath();
    for (let i = 0; i < 220; i++) {
      const x = (i & 1 ? width : 0) - cx, y = (i & 2 ? height : 0) - cy;
      const seed = (i * 0.61803398875) % 1;
      const angle = Math.atan2(y, x) + (seed - 0.5) * 0.52;
      const distance = Math.hypot(x, y);
      const turn = (4 + 8 * seed) * p * p - Math.log(Math.max(0.001, 1 - p)) / pitch;
      for (let j = 0; j < 5; j++) {
        const a = turn - j * (0.008 + seed * 0.014);
        const d = distance * Math.exp(-pitch * a);
        const px = d * Math.cos(angle + a), py = d * Math.sin(angle + a);
        if (j === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
    }
    c.stroke();
    for (let i = 1; i <= 5; i++) ring(c, r * i * (1 - p) ** 2);
  } else {
    const p = unit((t - 0.78) / 0.56);
    const radius = r * (0.32 + p);
    const flash = c.createRadialGradient(0, 0, 0, 0, 0, radius);
    flash.addColorStop(0, ice);
    flash.addColorStop(0.18, '#d9f3ffbb');
    flash.addColorStop(1, '#c2eaff00');
    c.globalAlpha = (1 - p) ** 4;
    c.fillStyle = flash;
    dot(c, 0, 0, radius);
    c.globalAlpha = (1 - p) ** 2;
    for (const k of [1.4, 1.8, 2]) ring(c, r * k * (1 - (1 - p) ** 3));
  }
}

function dials(c: CanvasRenderingContext2D, state: BootChoreographyState, radius: number) {
  c.save();
  c.scale(state.astrolabeScale, state.astrolabeScale);
  for (const direction of [-1, 1]) {
    c.save();
    c.rotate(direction * state.astrolabeRotationDeg * TAU / 360);
    const r = radius * (1.24 + direction * 0.065);
    c.globalAlpha = state.astrolabeOpacity * 0.66;
    c.setLineDash([1, 4]);
    ring(c, r - 4);
    c.setLineDash([]);
    c.beginPath();
    for (let i = 0; i < 120; i++) {
      c.moveTo(r, 0);
      if (i % 10 === 0) {
        c.lineTo(r + 5, -2); c.lineTo(r + 10, 0); c.lineTo(r + 5, 2); c.closePath();
      } else c.lineTo(r + (i % 5 ? 2 : 5), 0);
      c.rotate(TAU / 120);
    }
    c.stroke();
    c.restore();
  }
  const end = state.haloUnfurlProgress * TAU - Math.PI / 2;
  const r = radius * 1.115;
  c.globalAlpha = state.astrolabeOpacity;
  ring(c, r, -Math.PI / 2, end);
  if (state.haloUnfurlProgress < 1) {
    c.strokeStyle = c.fillStyle = ice;
    c.lineWidth = 2;
    ring(c, r, Math.max(-Math.PI / 2, end - 0.26), end);
    dot(c, Math.cos(end) * r, Math.sin(end) * r, 2.6);
  }
  c.restore();
}

function radar(c: CanvasRenderingContext2D, r: number, angle: number, opacity: number) {
  c.save();
  c.globalAlpha = opacity * 0.3;
  for (let i = -3; i <= 3; i++) {
    const y = r * i / 4;
    c.beginPath();
    c.ellipse(0, y, Math.sqrt(r * r - y * y), r * 0.09, 0, 0, Math.PI);
    c.stroke();
  }
  c.rotate(angle);
  const step = TAU * 85 / 360 / 40;
  c.fillStyle = silk;
  for (let i = 0; i < 40; i++) {
    const strength = (1 - i / 40) ** 2 * opacity;
    c.globalAlpha = strength * 0.24;
    c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, r * 1.36, -step * 1.04, 0); c.fill();
    c.globalAlpha = strength;
    c.beginPath(); c.moveTo(i ? r * 1.32 : 0, 0); c.lineTo(r * 1.38, 0); c.stroke();
    c.rotate(-step);
  }
  c.restore();
}

function filaments(c: CanvasRenderingContext2D, state: BootChoreographyState, elapsed: number, fade: number) {
  state.stations.forEach((s, i) => {
    const age = elapsed - i * 0.38;
    if (age < 0) return;
    const dx = s.x - s.anchorX, dy = s.y - s.anchorY;
    const color = s.status === 'warn' ? '#ffd398' : s.status === 'error' ? '#ff978b' : ice;
    const lock = Math.max(0, 1 - Math.abs(age - 0.3) / 0.18);
    c.save();
    c.translate(s.anchorX, s.anchorY);
    c.rotate(Math.atan2(dy, dx));
    const length = Math.hypot(dx, dy);
    c.globalAlpha = fade * ease(age / 0.2);
    c.strokeStyle = lock ? color : silk;
    c.beginPath(); c.moveTo(0, 0);
    c.bezierCurveTo(length / 3, 18, length * 2 / 3, -18, length, 0);
    c.stroke();
    c.fillStyle = color;
    const p = elapsed >= 3.1 ? 1 - ease((elapsed - 3.1) / 0.52) : (age / 0.3) % 1;
    dot(c, length * p, 54 * p * (1 - p) * (1 - 2 * p), elapsed >= 3.1 ? 3 : 1.8);
    c.translate(length, 0);
    dot(c, 0, 0, 2 + lock * 2);
    ring(c, 5 + lock * 5);
    c.restore();
  });
}

export function mountBootCanvas(canvas: HTMLCanvasElement, initialLayout: BootLayout,
  callbacks: BootCallbacks = {}): BootChoreographyController {
  const ctx = canvas.getContext('2d');
  const media = window.matchMedia('(prefers-reduced-motion: reduce)');
  let layout = initialLayout;
  let data = defaults;
  let stations = position(layout, data);
  let start = 0, raf = 0, generation = 0;
  let assembled = false, locked = false, done = false, destroyed = false;

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(layout.width * dpr);
    canvas.height = Math.round(layout.height * dpr);
    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function sample(t: number): BootChoreographyState {
    const act = t < 0.85 ? 'singularity' : t < 2.55 ? 'assembly' : t < 5.65 ? 'diagnostic' : t < 6.45 ? 'lockin' : 'done';
    const assembly = unit((t - 0.85) / 1.7);
    const elapsed = Math.min(3.1, Math.max(0, t - 2.55));
    // Constant first six crossings, then accelerate continuously to exactly two turns.
    const turns = elapsed / 2.28 + (2 - 3.1 / 2.28) * unit((elapsed - 1.9) / 1.2) ** 2;
    return {
      act, progress: unit(t / 6.45), sweepAngleRad: startAngle + turns * TAU,
      astrolabeOpacity: ease(assembly * 4) * (1 - ease((t - 5.65) / 0.8)),
      astrolabeScale: 0.48 + 0.52 * (1 - (1 - assembly) ** 3),
      astrolabeRotationDeg: 90 * ease(assembly) + elapsed * 14,
      haloUnfurlProgress: ease(assembly), hudRevealProgress: ease((t - 5.65) / 0.8),
      sealVisible: act === 'lockin',
      stations: stations.map((s, i) => {
        const age = t - 2.55 - i * 0.38;
        if (act === 'done') return s;
        if (age < 0) return { ...s, status: 'pending' };
        if (age < 0.3) return { ...s, status: 'scanning' };
        return s;
      })
    };
  }

  function clear() {
    ctx?.clearRect(0, 0, layout.width + 1, layout.height + 1);
  }

  function finish() {
    if (destroyed || done) return;
    done = true;
    const token = ++generation;
    cancelAnimationFrame(raf);
    clear();
    callbacks.onFrame?.(sample(6.45));
    if (generation === token) callbacks.onComplete?.();
  }

  function frame(now: number) {
    if (destroyed || done || !ctx) return;
    const token = generation;
    const t = Math.max(0, (now - start) / 1000);
    if (!assembled && t >= 0.8) {
      assembled = true;
      callbacks.onGlobeAssemble?.();
      if (token !== generation) return;
    }
    if (!locked && t >= 5.65) {
      locked = true;
      callbacks.onLockIn?.();
      if (token !== generation) return;
    }
    if (t >= 6.45) return finish();
    const state = sample(t);
    const { cx, cy, globeRadius: r } = layout;
    clear();
    ctx.save();
    ctx.strokeStyle = silk;
    ctx.lineWidth = 0.8;
    ctx.translate(cx, cy);
    if (t < 1.34) singularity(ctx, layout, t);
    if (t >= 0.85) dials(ctx, state, r);
    if (state.act === 'diagnostic') radar(ctx, r, state.sweepAngleRad, ease((5.65 - t) / 0.2));
    ctx.restore();
    if (t >= 2.55) filaments(ctx, state, t - 2.55, state.astrolabeOpacity);
    callbacks.onFrame?.(state);
    if (token === generation) raf = requestAnimationFrame(frame);
  }

  function replay() {
    if (destroyed) return;
    generation++;
    cancelAnimationFrame(raf);
    assembled = locked = done = false;
    if (media.matches || !ctx) return finish();
    clear();
    start = performance.now();
    raf = requestAnimationFrame(frame);
  }
  function motionChanged() {
    if (media.matches) finish();
  }
  media.addEventListener('change', motionChanged);
  resize();
  replay();
  return {
    updateStations(next) {
      if (destroyed) return;
      data = next;
      stations = position(layout, data);
    },
    updateLayout(cx, cy, globeRadius, width, height) {
      if (destroyed) return;
      layout = { cx, cy, globeRadius, width, height };
      stations = position(layout, data);
      resize();
    },
    skip: finish, replay,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      generation++;
      cancelAnimationFrame(raf);
      media.removeEventListener('change', motionChanged);
      clear();
    }
  };
}
