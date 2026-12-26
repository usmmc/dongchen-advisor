import type { DockSide } from './arcGeometry';

type Point = { x: number; y: number };
export interface NeuralAnchorPoint extends Point {
  id: string;
  kind: 'soma' | 'section';
  active?: boolean;
  hovered?: boolean;
}

/** Positions and clip bounds are canvas-local CSS pixels. */
export interface NeuralVeinScene {
  dockSide: DockSide;
  dockCx: number;
  dockCy?: number;
  cy: number;
  giantRadius: number;
  origin: Point;
  feederOrigins?: Point[];
  corridorX: number;
  corridorY?: number;
  clipTop: number;
  clipBottom: number;
  clipLeft?: number;
  clipRight?: number;
  anchors: NeuralAnchorPoint[];
}

export interface NeuralVeinController {
  updateScene: (scene: NeuralVeinScene) => void;
  triggerSynapseBurst: (anchorId?: string) => void;
  destroy: () => void;
}

function finitePoint(p: Point) {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function phase(id: string) {
  let n = 17;
  for (let i = 0; i < id.length; i++) n = Math.imul(n, 31) + id.charCodeAt(i);
  return (n >>> 0) / 4294967296;
}

// Sample the centerline once per scene. Distance, rather than Bezier t, controls packet speed.
class Route {
  points: Point[] = [];
  distances: number[] = [];
  length = 0;

  add(p: Point) {
    if (!finitePoint(p)) return;
    const prev = this.points[this.points.length - 1];
    if (prev) {
      const d = Math.hypot(p.x - prev.x, p.y - prev.y);
      if (!d || !Number.isFinite(this.length + d)) return;
      this.length += d;
    }
    this.points.push(p);
    this.distances.push(this.length);
  }

  curve(a: Point, b: Point, c: Point, d: Point) {
    for (let i = 0; i <= 32; i++) {
      const t = i / 32, u = 1 - t;
      const interpolate = (v: number, w: number, x: number, y: number) =>
        u ** 3 * v + 3 * u * u * t * w + 3 * u * t * t * x + t ** 3 * y;
      this.add({ x: interpolate(a.x, b.x, c.x, d.x), y: interpolate(a.y, b.y, c.y, d.y) });
    }
  }

  at(distance: number) {
    let lo = 0, hi = this.points.length - 1;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.distances[mid] < distance) lo = mid;
      else hi = mid;
    }
    const a = this.points[lo], b = this.points[hi];
    const t = (distance - this.distances[lo]) / (this.distances[hi] - this.distances[lo] || 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
}

interface Signal { id: string; route: Route; seed: number; alpha: number }
const tau = 2 * Math.PI;

function buildNetwork(ctx: CanvasRenderingContext2D, scene: NeuralVeinScene): Signal[] {
  if (scene.dockSide === 'top' || scene.dockSide === 'bottom') return buildHorizontalNetwork(ctx, scene);
  const { origin, corridorX, clipTop, clipBottom, giantRadius, cy, dockCx } = scene;
  if (![corridorX, giantRadius, cy, dockCx].every(Number.isFinite)) return [];
  const dir = scene.dockSide === 'left' ? 1 : -1;
  const signals: Signal[] = [];
  const spine = (y: number, strand = 0): Point => {
    const anchorDistance = Math.min(...scene.anchors.map(a => Math.abs(y - a.y)));
    const taper = 0.35 + 0.65 * (1 - Math.exp(-anchorDistance / 48));
    const separation = taper + (1 - taper) * Math.exp(-(((y - origin.y) / 48) ** 2));
    return {
      x: corridorX + dir * (6.5 * Math.sin(y / 78) + 2.8 * Math.sin(y / 31)
        + strand * 4.5 * separation * Math.cos(y / 18)), y
    };
  };
  function filament(path: Path2D, width: number, alpha: number) {
    const pass = (size: number, color: string, gain: number) => {
      ctx.globalAlpha = alpha * gain;
      ctx.lineWidth = size;
      ctx.strokeStyle = color;
      ctx.stroke(path);
    };
    pass(width * 8, 'rgb(128,188,255)', 0.045);
    pass(width * 4, 'rgb(128,188,255)', 0.11);
    pass(width, 'rgb(226,238,255)', 0.68);
    pass(width * 0.34, 'white', 0.94);
  }
  function ring(p: Point, radius: number, alpha: number) {
    const circle = new Path2D();
    circle.arc(p.x, p.y, radius, 0, tau);
    filament(circle, 0.9, alpha);
    ctx.fillStyle = '#e0f4ff';
    ctx.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6);
  }
  const visible = scene.anchors.map(a => {
    const edge = Math.min(a.y - clipTop, clipBottom - a.y);
    const t = a.kind === 'soma' ? 1 : Math.max(0, Math.min(1, edge / 30));
    return { a, fade: t * t * (3 - 2 * t) };
  }).filter(item => item.fade > 0);
  if (!visible.length) return signals;

  // Bend toward the equator along the local rim tangent before joining the braid.
  const joinY = origin.y + Math.max(-54, Math.min(54, (cy - origin.y) * 0.38));
  const root = new Route();
  function grow(p: Point, strand: number, feeder: boolean) {
    const end = spine(joinY, strand);
    const dy = joinY - p.y;
    const slope = (cy - p.y) / Math.max(giantRadius * 0.35, Math.abs(p.x - dockCx), 1);
    const dx = Math.max(0, dir * (end.x - p.x));
    const b = { x: p.x + dir * Math.min(dx * 0.65, dx * 0.22 + slope * dy * 0.28),
      y: p.y + dy * 0.32 + strand * 8 - 9 };
    const c = { x: end.x - dir * dx * 0.12, y: end.y - dy * 0.48 + strand * 4 + 7 };
    const path = new Path2D();
    path.moveTo(p.x, p.y);
    path.bezierCurveTo(b.x, b.y, c.x, c.y, end.x, end.y);
    filament(path, feeder ? 0.65 : strand ? 0.8 : 1.65, feeder ? 0.26 : strand ? 0.44 : 0.86);
    if (!feeder && !strand) root.curve(p, b, c, end);
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const p of scene.feederOrigins ?? []) grow(p, 0, true);
  const forks = visible.map(({ a, fade }) => {
    const seed = phase(a.id);
    const dy = a.y - joinY;
    const lead = 26 + 14 * seed;
    const y = a.y - Math.tanh(dy / 38) * lead;
    return { a, fade, seed, fork: spine(y) };
  });
  const ends = forks.flatMap(({ a, fork }) => [a.y, fork.y]);
  const top = Math.min(joinY, ...ends), bottom = Math.max(joinY, ...ends);
  if (![top, bottom, bottom - top].every(Number.isFinite)) return signals;
  const segments = Math.min(300, Math.ceil((bottom - top) / 18));
  for (const strand of [-1, 1, 0]) {
    grow(origin, strand, false);
    const path = new Path2D();
    path.moveTo(spine(top, strand).x, top);
    // Cubic Hermite interpolation keeps adjacent braid segments tangent-continuous.
    const slope = (y: number) => (spine(y + 1, strand).x - spine(y - 1, strand).x) / 2;
    for (let i = 0; i < segments; i++) {
      const y = top + i * 18;
      const a = spine(y, strand);
      const b = spine(i + 1 === segments ? bottom : Math.min(bottom, y + 18), strand);
      const k = (b.y - y) / 3;
      path.bezierCurveTo(a.x + slope(y) * k, y + k, b.x - slope(b.y) * k, b.y - k, b.x, b.y);
    }
    filament(path, strand ? 0.72 : 1.35, strand ? 0.45 : 0.78);
  }
  // Keep even the fading tips inside the corridor and on the rim side of every anchor.
  const hairLeft = Math.max(Math.min(origin.x, corridorX - 15),
    dir < 0 ? Math.max(...visible.map(({ a }) => a.x)) + 1 : -Infinity);
  const hairRight = Math.min(Math.max(origin.x, corridorX + 15),
    dir > 0 ? Math.min(...visible.map(({ a }) => a.x)) - 1 : Infinity);
  if (hairRight > hairLeft && bottom > top) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(hairLeft, clipTop, hairRight - hairLeft, Math.max(0, clipBottom - clipTop));
    ctx.clip();
    for (let i = 0; i < 3; i++) {
      const y = top + (bottom - top) * (0.22 + i * 0.27);
      const start = spine(y);
      const endY = Math.min(bottom, y + 22 + i * 7);
      const endX = Math.max(hairLeft, Math.min(hairRight, start.x + (i % 2 ? -1 : 1) * (8 + i * 2)));
      const taper = ctx.createLinearGradient(start.x, y, endX, endY);
      taper.addColorStop(0, 'rgba(221,236,255,0.28)');
      taper.addColorStop(1, 'rgba(128,188,255,0)');
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = taper;
      ctx.lineWidth = 0.38;
      ctx.beginPath();
      ctx.moveTo(start.x, y);
      ctx.bezierCurveTo(start.x, y + 12, endX, endY - 10, endX, endY);
      ctx.stroke();
    }
    ctx.restore();
  }
  for (const { a, fade, seed, fork } of forks) {
    const hot = a.active || a.hovered || a.kind === 'soma';
    const alpha = fade * (hot ? 1 : 0.62);
    const dx = a.x - fork.x, dy = a.y - fork.y;
    const route = new Route();
    for (const p of root.points) route.add(p);
    const steps = Math.min(300, Math.ceil(Math.abs(fork.y - joinY) / 6));
    for (let i = 1; i <= steps; i++) route.add(spine(joinY + (fork.y - joinY) * i / steps));
    const tangent = (spine(fork.y + 1).x - spine(fork.y - 1).x) / 2;
    for (const strand of [-1, 1, 0]) {
      const wave = strand * (6 + 3 * Math.sin(seed * tau));
      const rise = dy * 0.64 + wave * 0.35 + (dy === 0 ? 9 : 0);
      const b = { x: fork.x + tangent * rise, y: fork.y + rise };
      const c = { x: a.x - dir * Math.abs(dx) * 0.45, y: a.y };
      const path = new Path2D();
      path.moveTo(fork.x, fork.y);
      path.bezierCurveTo(b.x, b.y, c.x, c.y, a.x, a.y);
      filament(path, strand ? 0.56 : hot ? 1.55 : 1.1, strand ? alpha * 0.56 : alpha);
      if (!strand) route.curve(fork, b, c, a);
    }
    if (dir * dx > 8) {
      for (const sign of [-1, 1]) {
        const x = fork.x + dir * Math.min(Math.abs(dx) * 0.65, 14 + seed * 11);
        const y = fork.y + sign * (13 + seed * 9);
        const taper = ctx.createLinearGradient(fork.x, fork.y, x, y);
        taper.addColorStop(0, '#ddecff');
        taper.addColorStop(1, 'rgba(128,188,255,0)');
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = taper;
        ctx.lineWidth = 0.64;
        ctx.beginPath();
        ctx.moveTo(fork.x, fork.y);
        ctx.bezierCurveTo(fork.x, y, x, fork.y, x, y);
        ctx.stroke();
      }
    }
    ring(fork, 1.8, alpha);
    ring(a, a.kind === 'soma' ? 5 : hot ? 3.8 : 2.8, alpha);
    signals.push({ id: a.id, route, seed, alpha });
  }
  ctx.globalAlpha = 1;
  return signals;
}

function buildHorizontalNetwork(ctx: CanvasRenderingContext2D, scene: NeuralVeinScene): Signal[] {
  const { origin, anchors, clipTop, clipBottom } = scene;
  const bottom = scene.dockSide === 'bottom';
  const vDir = bottom ? -1 : 1;
  const corridorY = scene.corridorY ?? scene.cy;
  const signals: Signal[] = [];
  const visible = anchors.map(a => {
    const edge = Math.min(a.y - clipTop, clipBottom - a.y);
    return { a, fade: a.kind === 'soma' ? 1 : Math.max(0, Math.min(1, edge / 30)) };
  }).filter(item => item.fade > 0);
  if (!visible.length) return signals;
  const left = Math.max(scene.clipLeft ?? 0, Math.min(origin.x, ...anchors.map(a => a.x)));
  const right = Math.min(scene.clipRight ?? Number.MAX_SAFE_INTEGER, Math.max(origin.x, ...anchors.map(a => a.x)));
  if (![left, right, corridorY, right - left].every(Number.isFinite) || right < left) return signals;
  const spine = (x: number, strand = 0): Point => ({
    x,
    y: corridorY + vDir * (5.5 * Math.sin(x / 88) + 2.4 * Math.sin(x / 35)
      + strand * 4 * Math.cos(x / 20))
  });
  const route = new Route();
  const draw = (p: Path2D, width: number, alpha: number) => {
    for (const [gain, color, mul] of [[8, 'rgb(128,188,255)', 0.045], [4, 'rgb(128,188,255)', 0.11],
      [1, 'rgb(226,238,255)', 0.68], [0.34, 'white', 0.94]] as const) {
      ctx.globalAlpha = alpha * mul;
      ctx.lineWidth = width * gain;
      ctx.strokeStyle = color;
      ctx.stroke(p);
    }
  };
  ctx.lineCap = ctx.lineJoin = 'round';
  const rootEnd = spine(Math.max(left, Math.min(right, origin.x)));
  for (const p of [origin, ...(scene.feederOrigins ?? [])]) {
    const end = spine(Math.max(left, Math.min(right, p.x)));
    const delta = end.y - p.y;
    const path = new Path2D();
    path.moveTo(p.x, p.y);
    path.bezierCurveTo(p.x + (end.x - p.x) * 0.25, p.y + delta * 0.48,
      end.x - (end.x - p.x) * 0.2, end.y - delta * 0.28, end.x, end.y);
    draw(path, p === origin ? 1.35 : 0.65, p === origin ? 0.8 : 0.25);
    if (p === origin) route.curve(p, { x: p.x + (end.x-p.x)*0.25, y:p.y+delta*0.48 },
      { x:end.x-(end.x-p.x)*0.2,y:end.y-delta*0.28 }, end);
  }
  const forks = visible.map(({ a, fade }) => {
    const seed = phase(a.id);
    const x = a.x - Math.tanh((a.x - rootEnd.x) / 60) * (24 + 12 * seed);
    const forkX = Math.max(left, Math.min(right, x));
    return { a, fade, seed, fork: spine(forkX) };
  });
  const stops = [...new Set([...forks.map(({ fork }) => fork.x), right])].sort((a, b) => a - b);
  for (const strand of [-1, 1, 0]) {
    const path = new Path2D();
    let start = spine(left, strand);
    path.moveTo(start.x, start.y);
    for (const stop of stops) {
      if (!Number.isFinite(stop) || stop <= start.x) continue;
      const segments = Math.min(300, Math.ceil((stop - start.x) / 18));
      for (let i = 1; i <= segments; i++) {
        const end = spine(i === segments ? stop : Math.min(stop, start.x + 18), strand);
        const handle = (end.x - start.x) / 3;
        path.bezierCurveTo(start.x + handle, start.y, end.x - handle, end.y, end.x, end.y);
        start = end;
      }
    }
    draw(path, strand ? 0.72 : 1.35, strand ? 0.45 : 0.78);
  }
  function ring(p: Point, radius: number, alpha: number) {
    const circle = new Path2D();
    circle.arc(p.x, p.y, radius, 0, tau);
    draw(circle, 0.9, alpha);
    ctx.fillStyle = '#e0f4ff';
    ctx.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6);
  }
  for (const { a, fade, seed, fork } of forks) {
    const hot = a.active || a.hovered || a.kind === 'soma';
    const b = { x: fork.x + (a.x - fork.x) * 0.68, y: fork.y };
    const c = { x: a.x, y: a.y - vDir * Math.abs(a.y - fork.y) * 0.42 };
    for (const strand of [-1, 1, 0]) {
      const branch = new Path2D();
      branch.moveTo(fork.x, fork.y);
      branch.bezierCurveTo(b.x + strand * 8, b.y, c.x, c.y + strand * vDir * 6, a.x, a.y);
      draw(branch, strand ? 0.65 : hot ? 1.45 : 1, fade * (strand ? 0.36 : 0.72));
    }
    ring(fork, 1.8, fade);
    ring(a, a.kind === 'soma' ? 5 : hot ? 3.8 : 2.8, fade);
    const signalRoute = new Route();
    for (const p of route.points) signalRoute.add(p);
    const steps = Math.min(240, Math.ceil(Math.abs(fork.x - rootEnd.x) / 6));
    for (let i = 1; i <= steps; i++) {
      signalRoute.add(spine(rootEnd.x + ((fork.x - rootEnd.x) * i) / steps));
    }
    signalRoute.curve(fork, b, c, a);
    signals.push({ id:a.id, route:signalRoute, seed, alpha:fade*0.72 });
  }
  ctx.globalAlpha = 1;
  return signals;
}

export function mountNeuralVein(canvas: HTMLCanvasElement, initialScene: NeuralVeinScene): NeuralVeinController {
  const surface = canvas.getContext('2d');
  if (!surface) return { updateScene() {}, triggerSynapseBurst() {}, destroy() {} };
  const ctx = surface;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let scene = initialScene;
  let frame: number | null = null;
  let destroyed = false, dirty = true;
  let clock = 0, last = 0, dpr = 0;
  let burst: { start: number; id?: string } | null = null;
  let signals: Signal[] = [];
  // Cache only the occupied horizontal strip, not a second full-screen bitmap.
  const layer = document.createElement('canvas');
  let offset = 0, layerSpan = 0;
  function rebuild() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    dirty = false;
    signals = [];
    const anchors = scene.anchors.filter(finitePoint);
    const feederOrigins = scene.feederOrigins?.filter(finitePoint);
    if (!w || !h || !anchors.length || !finitePoint(scene.origin) ||
        ![scene.clipTop, scene.clipBottom].every(Number.isFinite)) {
      layer.width = 0;
      return;
    }
    const xs = [scene.origin.x, ...(feederOrigins ?? []).map(p => p.x), ...anchors.map(a => a.x),
      scene.dockSide === 'left' || scene.dockSide === 'right' ? scene.corridorX : (scene.clipLeft ?? 0),
      scene.dockSide === 'left' || scene.dockSide === 'right' ? (scene.clipRight ?? canvas.clientWidth) : canvas.clientWidth].filter(Number.isFinite);
    if (!xs.length) return;
    offset = Math.max(0, Math.floor((Math.min(...xs) - 24) * dpr));
    const end = Math.min(w, Math.ceil((Math.max(...xs) + 24) * dpr));
    if (end <= offset) return;
    const width = Math.min(4096, end - offset), height = Math.min(4096, h);
    if (layer.width !== width) layer.width = width;
    if (layer.height !== height) layer.height = height;
    const scaleX = width / (end - offset), scaleY = height / h;
    const base = layer.getContext('2d');
    if (!base) return;
    layerSpan = end - offset;
    base.setTransform(dpr * scaleX, 0, 0, dpr * scaleY, -offset * scaleX, 0);
    base.clearRect(offset / dpr, 0, layerSpan / dpr, h / dpr);
    signals = buildNetwork(base, { ...scene, anchors, feederOrigins });
  }
  function packet(signal: Signal, distance: number, gain: number) {
    const { route, alpha } = signal;
    if (!route.points.length || !Number.isFinite(distance)) return;
    for (let i = 7; i >= 0; i--) {
      const s = distance - i * 2.2;
      if (s < 0 || s > route.length) continue;
      const p = route.at(s);
      ctx.globalAlpha = Math.min(1, gain * alpha * (1 - i / 8) ** 2);
      ctx.beginPath();
      ctx.arc(p.x, p.y, (1.65 - i * 0.16) * gain, 0, tau);
      ctx.fill();
    }
  }
  function schedule() {
    if (!destroyed && !document.hidden && frame === null) frame = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    frame = null;
    if (destroyed || document.hidden) return;
    if (last) clock += Math.min(50, now - last);
    last = now;
    if (dirty || dpr !== Math.min(2, window.devicePixelRatio || 1)) rebuild();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!canvas.width || !canvas.height || !signals.length) return;
    ctx.drawImage(layer, offset, 0, layerSpan, canvas.height);
    if (motion.matches) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#effaff';
    ctx.shadowColor = '#82caff';
    ctx.shadowBlur = 6 * dpr;
    let bursting = false;
    for (const signal of signals) {
      const cycle = signal.route.length + 440;
      packet(signal, (clock * 0.17 + signal.seed * cycle) % cycle, 1);
      if (burst && (burst.id === undefined || burst.id === signal.id)) {
        const distance = (clock - burst.start) * 0.52;
        packet(signal, distance, 1.45);
        if (distance < signal.route.length + 18) bursting = true;
      }
    }
    if (!bursting) burst = null;
    ctx.restore();
    schedule();
  }
  function refresh() {
    dirty = true;
    schedule();
  }
  function visibility() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    last = 0;
    if (motion.matches) burst = null;
    refresh();
  }
  const observer = new ResizeObserver(refresh);
  observer.observe(canvas);
  window.addEventListener('resize', refresh);
  document.addEventListener('visibilitychange', visibility);
  motion.addEventListener('change', visibility);
  schedule();
  return {
    updateScene(next) {
      scene = next;
      refresh();
    },
    triggerSynapseBurst(id) {
      if (!motion.matches && !destroyed) burst = { start: clock, id };
    },
    destroy() {
      destroyed = true;
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', refresh);
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', visibility);
      layer.width = 0;
      signals = [];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  };
}
