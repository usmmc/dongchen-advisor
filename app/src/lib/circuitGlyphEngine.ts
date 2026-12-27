import type { AssistantState } from '../types/dongchen';

export type CircuitDirection = 'top' | 'bottom' | 'left' | 'right';

export interface StraightTraceSpec {
  dir: CircuitDirection;
  axisPos: number;
  startPos: number;
  targetPos: number;
  spanEnd: number;
  delayFrac: number;
}

export interface GlyphTracePlan {
  char: string;
  width: number;
  height: number;
  traces: StraightTraceSpec[];
}

export interface CircuitGlyphOptions {
  font?: string;
  fontSize?: number;
  lineHeight?: number;
  maxWidth?: number;
  maxLines?: number;
  paddingX?: number;
  paddingY?: number;
  letterSpacing?: number;
  railReachPx?: number;
  charStaggerMs?: number;
  charAssembleMs?: number;
  maxTotalMs?: number;
  rayLengthPx?: number;
  raysPerSide?: number;
  particleDensity?: number;
  state?: AssistantState;
  reducedMotion?: boolean;
  onActiveChange?: (active: boolean) => void;
  onCharLaunch?: (charIndex: number) => void;
  viewport?: { width: number; height: number };
  globeAnchor?: { cx: number; cy: number; radius: number };
  boxLeft?: number;
  boxTop?: number;
}

export interface CircuitGlyphController {
  setText: (text: string) => void;
  setState: (state: AssistantState) => void;
  setOptions: (partial: Partial<CircuitGlyphOptions>) => void;
  updateGlobeAnchor: (cx: number, cy: number, radius: number) => void;
  updateBoxOrigin: (left: number, top: number) => void;
  updateViewport: (width: number, height: number) => void;
  replay: () => void;
  resize: (maxWidth: number) => void;
  getContentSize: () => { width: number; height: number };
  destroy: () => void;
}

const DEFAULTS = {
  font: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontSize: 24,
  lineHeight: 36,
  maxWidth: 620,
  maxLines: 3,
  paddingX: 2,
  paddingY: 2,
  letterSpacing: 0.5,
  railReachPx: 22,
  charStaggerMs: 32,
  charAssembleMs: 440,
  maxTotalMs: 1900,
  rayLengthPx: 8,
  raysPerSide: 1,
  particleDensity: 0.75,
  state: 'idle' as AssistantState
};

const STATE_TINTS: Record<AssistantState, string> = {
  idle: '#9ed0ff',
  listening: '#78ccff',
  thinking: '#f3c878',
  speaking: '#7be8c6'
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function cssFont(font: string, fontSize: number): string {
  return /(?:^|\s)\d+(?:\.\d+)?(?:px|pt|em|rem)(?:\s|$)/.test(font)
    ? font
    : `${fontSize}px ${font}`;
}

function createCanvas(width = 1, height = 1): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function isWhitespace(char: string): boolean {
  return /^\s+$/u.test(char);
}

function isCjk(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return (
    (code >= 0x2e80 && code <= 0x2fff) ||
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0x3100 && code <= 0x312f) ||
    (code >= 0x31a0 && code <= 0x31bf) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0x20000 && code <= 0x3134f)
  );
}

function isPunctuationGlyph(char: string): boolean {
  return /^[\p{P}\p{S}]$/u.test(char);
}

function tokenizeParagraph(paragraph: string): string[] {
  const chars = Array.from(paragraph);
  const tokens: string[] = [];
  let current = '';
  let currentKind: 'space' | 'word' | null = null;

  const flush = () => {
    if (current) tokens.push(current);
    current = '';
    currentKind = null;
  };

  for (const char of chars) {
    if (isCjk(char)) {
      flush();
      tokens.push(char);
      continue;
    }
    if (isWhitespace(char)) {
      if (currentKind !== 'space') flush();
      current += char;
      currentKind = 'space';
      continue;
    }
    if (currentKind !== 'word') flush();
    current += char;
    currentKind = 'word';
  }
  flush();
  return tokens;
}

function wrapParagraph(
  paragraph: string,
  maxWidth: number,
  measure: (value: string) => number
): { lines: string[]; truncated: boolean } {
  if (paragraph.length === 0) return { lines: [''], truncated: false };
  const tokens = tokenizeParagraph(paragraph);
  const lines: string[] = [];
  let line = '';

  const pushLine = () => {
    lines.push(line.trimEnd());
    line = '';
  };

  for (const token of tokens) {
    if (isWhitespace(token)) {
      if (!line) continue;
      const candidate = line + token;
      if (measure(candidate) <= maxWidth) line = candidate;
      else pushLine();
      continue;
    }

    const candidate = line + token;
    if (measure(candidate) <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) pushLine();

    if (measure(token) <= maxWidth) {
      line = token;
      continue;
    }

    for (const char of Array.from(token)) {
      if (line && measure(line + char) > maxWidth) pushLine();
      line += char;
    }
  }
  if (line || lines.length === 0) pushLine();
  return { lines, truncated: false };
}

function wrapText(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (value: string) => number
): string[] {
  const paragraphs = text.replace(/\r\n?/gu, '\n').split('\n');
  const lines: string[] = [];
  let truncated = false;
  for (const paragraph of paragraphs) {
    const wrapped = wrapParagraph(paragraph, maxWidth, measure);
    lines.push(...wrapped.lines);
    if (lines.length > maxLines) {
      truncated = true;
      break;
    }
  }

  const visible = lines.slice(0, maxLines);
  if (truncated && visible.length > 0) {
    let last = visible[visible.length - 1] ?? '';
    const ellipsis = '…';
    while (last && measure(last + ellipsis) > maxWidth) {
      last = Array.from(last).slice(0, -1).join('');
    }
    visible[visible.length - 1] = last + ellipsis;
  }
  return visible;
}

const plans = new Map<string, GlyphTracePlan>();
let scratch: CanvasRenderingContext2D | undefined;
function sampler() {
  return scratch ??= createCanvas(40, 40).getContext('2d', { willReadFrequently: true })!;
}

function planFor(char: string, font: string, size: number, rays: number): GlyphTracePlan {
  const key = `${font}:${size}:${rays}:${char}`;
  const hit = plans.get(key);
  if (hit) {
    plans.delete(key);
    plans.set(key, hit);
    return hit;
  }
  const ctx = sampler();
  ctx.font = font;
  const width = Math.ceil(ctx.measureText(char).width) + 4;
  const height = Math.ceil(size) + 4;
  const scale = Math.min(1, 40 / Math.max(width, height));
  ctx.clearRect(0, 0, 40, 40);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.textBaseline = 'middle';
  ctx.fillText(char, 2, height / 2);
  ctx.resetTransform();
  const pixels = ctx.getImageData(0, 0, 40, 40).data;
  // First/last ink per column, followed by first/last ink per row.
  const bounds = new Int16Array(160).fill(-1);
  let ink = 0;
  for (let y = 0, i = 3; y < 40; y++) {
    for (let x = 0; x < 40; x++, i += 4) {
      if (pixels[i] < 42) continue;
      ink++;
      if (bounds[x] < 0) bounds[x] = y;
      bounds[x + 40] = y;
      if (bounds[y + 80] < 0) bounds[y + 80] = x;
      bounds[y + 120] = x;
    }
  }
  const traces: StraightTraceSpec[] = [];
  function pair(vertical: boolean, count: number) {
    const offset = vertical ? 0 : 80;
    const axes: number[] = [];
    for (let i = 0; i < 40; i++) if (bounds[offset + i] >= 0) axes.push(i);
    count = Math.min(count, axes.length);
    for (let i = 0; i < count; i++) {
      const axis = axes[Math.floor((i + 0.5) * axes.length / count)];
      const axisPos = (axis + 0.5) / scale;
      const min = (bounds[offset + axis] + 0.5) / scale;
      const max = (bounds[offset + axis + 40] + 0.5) / scale;
      const delayFrac = i * 0.09 + (vertical ? 0 : 0.025);
      traces.push({ dir: vertical ? 'top' : 'left', axisPos, startPos: 0, targetPos: min, spanEnd: max, delayFrac });
      traces.push({ dir: vertical ? 'bottom' : 'right', axisPos, startPos: vertical ? height : width,
        targetPos: max, spanEnd: min, delayFrac: delayFrac + 0.045 });
    }
  }
  const count = rays >= 2 && !isPunctuationGlyph(char) ? 2 : 1;
  pair(true, count);
  pair(false, count);
  if (count === 1 && isCjk(char) && ink > size * size * 0.42) {
    const primary = traces[0];
    for (let x = 0; x < 40; x++) {
      if (bounds[x] < 0 || Math.abs((x + 0.5) / scale - primary.axisPos) < 4) continue;
      traces.push({ dir: 'top', axisPos: (x + 0.5) / scale, startPos: 0,
        targetPos: (bounds[x] + 0.5) / scale, spanEnd: (bounds[x + 40] + 0.5) / scale, delayFrac: 0.11 });
      break;
    }
  }
  const plan = { char, width, height, traces };
  if (plans.size >= 1024) plans.delete(plans.keys().next().value!);
  plans.set(key, plan);
  return plan;
}

export function analyzeGlyphTraces(char: string, font: string, fontSize: number, raysPerSide = 2) {
  const plan = planFor(char, cssFont(font, fontSize), fontSize, raysPerSide);
  return { ...plan, traces: plan.traces.map(trace => ({ ...trace })) };
}

function bake(tint: string, spark: boolean) {
  const length = spark ? 24 : 64;
  const depth = spark ? 6 : 14;
  const left = createCanvas(length, depth);
  const ctx = left.getContext('2d')!;
  const glow = ctx.createLinearGradient(0, 0, 0, depth);
  glow.addColorStop(0, tint + '00');
  glow.addColorStop(0.5, tint + '88');
  glow.addColorStop(1, tint + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, length, depth);
  ctx.fillStyle = '#edf3fc';
  ctx.fillRect(0, depth / 2 - 0.75, length, 1.5);
  ctx.fillStyle = '#fff';
  ctx.fillRect(length - 2, depth / 2 - 1, 2, 2);
  const fade = ctx.createLinearGradient(0, 0, length, 0);
  fade.addColorStop(0, '#fff0');
  fade.addColorStop(0.8, '#fff5');
  fade.addColorStop(1, '#fff');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, length, depth);
  function orient(vertical: boolean, sign: number) {
    const canvas = createCanvas(vertical ? depth : length, vertical ? length : depth);
    const c = canvas.getContext('2d')!;
    if (vertical) c.setTransform(0, sign, 1, 0, 0, sign < 0 ? length : 0);
    else c.setTransform(sign, 0, 0, 1, length, 0);
    c.drawImage(left, 0, 0);
    return canvas;
  }
  return { left, right: orient(false, -1), top: orient(true, 1), bottom: orient(true, -1) };
}

const textures = new Map<AssistantState, { beam: ReturnType<typeof bake>; spark: ReturnType<typeof bake> }>();
function sprites(state: AssistantState) {
  let set = textures.get(state);
  if (!set) {
    const tint = STATE_TINTS[state];
    set = { beam: bake(tint, false), spark: bake(tint, true) };
    textures.set(state, set);
  }
  return set;
}

interface Glyph {
  plan: GlyphTracePlan;
  x: number;
  y: number;
  delay: number;
  sx: number;
  sy: number;
  intensity: number;
}

function newMetrics() {
  return { fps: 0, emaFrameMs: 0, activeChars: 0, activeParticles: 0, usesShadowBlur: false, longRunway: true };
}
declare global {
  interface Window { __DONGCHEN_SUBTITLE_METRICS__?: ReturnType<typeof newMetrics> }
}

export function mountCircuitGlyphOverlay(
  beamCanvas: HTMLCanvasElement, textCanvas: HTMLCanvasElement, initialText: string,
  options: CircuitGlyphOptions = {}
): CircuitGlyphController {
  const beam = beamCanvas.getContext('2d')!;
  const text = textCanvas.getContext('2d')!;
  const settledCanvas = createCanvas();
  const settled = settledCanvas.getContext('2d')!;
  const atlas = createCanvas();
  const ink = atlas.getContext('2d')!;
  let o = { ...DEFAULTS, ...options };
  let current = initialText;
  let view = options.viewport ?? { width: window.innerWidth, height: window.innerHeight };
  let globe = options.globeAnchor;
  let frameGlobe = globe;
  let left = options.boxLeft;
  let top = options.boxTop;
  let dpr = 1;
  let tiles = sprites(o.state);
  let width = 0, height = 0, cellW = 0, cellH = 0;
  let duration = 0, start = 0, last = 0, first = 0, launched = 0;
  let raf: number | null = null;
  let active = false, dead = false;
  const glyphs: Glyph[] = [];
  const metrics = window.__DONGCHEN_SUBTITLE_METRICS__ = newMetrics();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const reduced = () => o.reducedMotion ?? motion.matches;
  function activity(value: boolean) {
    if (active === value) return;
    active = value;
    o.onActiveChange?.(value);
  }
  function size(canvas: HTMLCanvasElement, w: number, h: number) {
    const pw = Math.max(1, Math.ceil(w * dpr)), ph = Math.max(1, Math.ceil(h * dpr));
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
  }
  function sizeBeam() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    size(beamCanvas, view.width, view.height);
    beam.setTransform(dpr, 0, 0, dpr, 0, 0);
    beam.globalCompositeOperation = 'lighter';
  }
  function layout() {
    glyphs.length = 0;
    const font = cssFont(o.font, o.fontSize);
    const ctx = sampler();
    ctx.font = font;
    const advances = new Map<string, number>();
    function advance(char: string) {
      let w = advances.get(char);
      if (w === undefined) {
        w = ctx.measureText(char).width;
        advances.set(char, w);
      }
      return w;
    }
    width = Math.max(1, Math.round(o.maxWidth));
    const inset = o.railReachPx + o.paddingX;
    const lines = wrapText(current, Math.max(1, width - inset * 2), Math.max(1, o.maxLines), value => {
      let w = -o.letterSpacing;
      for (const char of value) w += advance(char) + o.letterSpacing;
      return w;
    });
    height = Math.ceil(lines.length * o.lineHeight + 2 * (o.railReachPx + o.paddingY));
    size(textCanvas, width, height);
    size(settledCanvas, width, height);
    settled.clearRect(0, 0, settledCanvas.width, settledCanvas.height);
    cellW = Math.ceil((o.fontSize + 4) * dpr);
    cellH = Math.ceil((o.fontSize + 4) * dpr);
    lines.forEach((line, row) => {
      let x = inset;
      for (const char of line) {
        const w = advance(char);
        if (!isWhitespace(char)) {
          const plan = reduced() ? { char, width: Math.ceil(w) + 4, height: Math.ceil(o.fontSize) + 4, traces: [] }
            : planFor(char, font, o.fontSize, o.raysPerSide);
          cellW = Math.max(cellW, Math.ceil(plan.width * dpr));
          glyphs.push({ plan, x: Math.round((x - 2) * dpr),
            y: Math.round((o.railReachPx + o.paddingY + (row + 0.5) * o.lineHeight - plan.height / 2) * dpr),
            delay: 0, sx: 0, sy: 0, intensity: isPunctuationGlyph(char) ? 0.4 : 1 });
        }
        x += w + o.letterSpacing;
      }
    });
    // One DPR atlas for the entire subtitle. All blits use integer device pixels.
    const cols = Math.max(1, Math.ceil(Math.sqrt(glyphs.length)));
    size(atlas, cols * cellW / dpr, Math.ceil(glyphs.length / cols) * cellH / dpr);
    ink.setTransform(dpr, 0, 0, dpr, 0, 0);
    ink.clearRect(0, 0, atlas.width, atlas.height);
    ink.font = font;
    ink.textBaseline = 'middle';
    const total = Math.max(1, o.maxTotalMs);
    duration = Math.max(1, Math.min(o.charAssembleMs, total * 8 / Math.max(8, glyphs.length + 7)));
    const stagger = Math.max(0, Math.min(o.charStaggerMs, (total - duration) / Math.max(1, glyphs.length - 1)));
    glyphs.forEach((g, i) => {
      g.delay = i * stagger;
      g.sx = i % cols * cellW;
      g.sy = Math.floor(i / cols) * cellH;
      const x = g.sx / dpr + 2, y = g.sy / dpr + g.plan.height / 2;
      ink.fillStyle = '#060c16ee';
      ink.fillText(g.plan.char, x, y + 1);
      ink.fillStyle = '#edf3fc';
      ink.fillText(g.plan.char, x, y);
    });
  }
  function globeLeftEdgeX(y: number, targetX: number) {
    const cx = frameGlobe?.cx ?? view.width / 2;
    const cy = frameGlobe?.cy ?? view.height / 2;
    const r = Math.max(
      40,
      (frameGlobe?.radius ?? Math.min(view.width, view.height) * 0.21) * 1.02
    );
    const dy = y - cy;
    const edgeX = Math.abs(dy) < r * 0.96 ? cx - Math.sqrt(r * r - dy * dy) : cx - r * 0.42;
    return Math.max(targetX + 80, edgeX);
  }

  // Followers use the same normalized clock as their beam, so moving the box
  // or globe mid-flight never leaves particles behind on a stale axis.
  const pool = new Float32Array(256 * 5);
  const directions: CircuitDirection[] = ['top', 'bottom', 'left', 'right'];
  let used = 0;
  function segment(sprite: HTMLCanvasElement, vertical: boolean, axis: number, a: number, b: number, depth: number) {
    const len = Math.abs(b - a);
    if (len < 2) return;
    if (vertical) beam.drawImage(sprite, axis - depth / 2, Math.min(a, b), depth, len);
    else beam.drawImage(sprite, Math.min(a, b), axis - depth / 2, len, depth);
  }
  function pulse(trace: StraightTraceSpec, x: number, y: number, progress: number, strength: number) {
    const t = (progress - trace.delayFrac) / 0.58;
    if (t <= 0 || t >= 1.42) return;
    const dir = trace.dir;
    const vertical = dir === 'top' || dir === 'bottom';
    const axis = (vertical ? x : y) + trace.axisPos;
    const target = (vertical ? y : x) + trace.targetPos;
    const from = dir === 'right' ? globeLeftEdgeX(axis, target) : dir === 'bottom' ? view.height : 0;
    const delta = target - from;
    const head = from + delta * Math.min(1, t);
    const tail = from + delta * Math.max(0, t - 0.42);
    const fade = Math.min(1, (1.42 - t) / 0.42) * strength;
    beam.globalAlpha = fade * 0.87;
    segment(tiles.beam[dir], vertical, axis, tail, head, trace.delayFrac >= 0.09 ? 7 : 12);
    const count = clamp(Math.round(o.particleDensity * 2.5), 0, 3);
    for (let j = 0; j < count && used < pool.length; j++) {
      const u = t - 0.12 * (j + 1);
      if (u <= 0 || u >= 1) continue;
      const end = from + delta * u;
      const len = Math.min(Math.abs(delta * u), o.rayLengthPx + 2 * j);
      if (len < 3) continue;
      pool[used++] = directions.indexOf(dir);
      pool[used++] = axis;
      pool[used++] = end - Math.sign(delta) * len;
      pool[used++] = end;
      pool[used++] = fade * 0.65;
    }
  }
  function stamp(ctx: CanvasRenderingContext2D, g: Glyph) {
    ctx.drawImage(atlas, g.sx, g.sy, cellW, cellH, g.x, g.y, cellW, cellH);
  }
  function assemble(g: Glyph, p: number, ox: number, oy: number) {
    for (const trace of g.plan.traces) {
      pulse(trace, ox + g.x / dpr, oy + g.y / dpr, p, g.intensity * (trace.delayFrac >= 0.09 ? 0.46 : 1));
    }
    const reveal = clamp((p - 0.54) / 0.32, 0, 1);
    if (!reveal) return;
    const w = g.plan.width * dpr;
    text.save();
    if (reveal < 1) {
      text.beginPath();
      text.rect(g.x, g.y + cellH * (1 - reveal) / 2, w, cellH * reveal);
      text.rect(g.x + w * (1 - reveal) / 2, g.y, w * reveal, cellH);
      text.clip();
    }
    stamp(text, g);
    text.globalCompositeOperation = 'lighter';
    text.globalAlpha = Math.max(0, 1 - Math.abs(p - 0.72) / 0.28) * 0.85;
    stamp(text, g);
    text.restore();
  }
  function paint(elapsed: number) {
    beam.clearRect(0, 0, view.width, view.height);
    // One DOM bounds read per frame tracks the live CSS zoom without layout
    // reads inside the per-glyph/per-ray drawing loop.
    if (!globe) {
      const coupled = document.querySelector<HTMLElement>('.globeCoupledZoom')?.getBoundingClientRect();
      frameGlobe = coupled
        ? { cx: coupled.left + coupled.width / 2, cy: coupled.top + coupled.height / 2, radius: coupled.width * 0.39 }
        : undefined;
    } else {
      frameGlobe = globe;
    }
    while (first < glyphs.length && elapsed >= glyphs[first].delay + duration) {
      stamp(settled, glyphs[first++]);
    }
    text.clearRect(0, 0, textCanvas.width, textCanvas.height);
    text.drawImage(settledCanvas, 0, 0);
    used = 0;
    metrics.activeChars = 0;
    if (first < glyphs.length) {
      const rect = left === undefined || top === undefined ? textCanvas.getBoundingClientRect() : null;
      const ox = left ?? rect!.left, oy = top ?? rect!.top;
      for (let i = first; i < glyphs.length; i++) {
        const g = glyphs[i];
        if (elapsed <= g.delay) break;
        if (i >= launched) {
          launched = i + 1;
          o.onCharLaunch?.(i);
        }
        metrics.activeChars++;
        assemble(g, (elapsed - g.delay) / duration, ox, oy);
      }
    }
    for (let i = 0; i < used; i += 5) {
      beam.globalAlpha = pool[i + 4];
      segment(tiles.spark[directions[pool[i]]], pool[i] < 2, pool[i + 1], pool[i + 2], pool[i + 3], 4);
    }
    metrics.activeParticles = used / 5;
  }
  function tick(now: number) {
    raf = null;
    if (dead) return;
    if (last && now > last) {
      metrics.emaFrameMs = metrics.emaFrameMs ? metrics.emaFrameMs * 0.9 + (now - last) * 0.1 : now - last;
      metrics.fps = Math.round(1000 / metrics.emaFrameMs);
    }
    last = now;
    paint(now - start);
    if (first < glyphs.length || used) raf = requestAnimationFrame(tick);
    else activity(false);
  }
  function rebuild(replay = true) {
    if (dead) return;
    if (raf !== null) cancelAnimationFrame(raf);
    raf = null;
    layout();
    first = last = launched = 0;
    const animate = !reduced() && glyphs.length > 0 && (replay || active);
    if (replay) start = performance.now();
    paint(animate ? performance.now() - start : Infinity);
    if (first < glyphs.length) raf = requestAnimationFrame(tick);
    activity(raf !== null);
  }
  function updateViewport(w: number, h: number) {
    if (dead) return;
    const old = dpr;
    view = { width: w, height: h };
    sizeBeam();
    if (old !== dpr) rebuild(false);
  }
  function setOptions(partial: CircuitGlyphOptions) {
    if (dead) return;
    const relayout = (Object.keys(DEFAULTS) as (keyof typeof DEFAULTS)[]).some(k =>
      k !== 'state' && partial[k] !== undefined && partial[k] !== o[k]);
    const wasReduced = reduced();
    o = { ...o, ...partial };
    if (partial.viewport) updateViewport(partial.viewport.width, partial.viewport.height);
    if (partial.globeAnchor) globe = partial.globeAnchor;
    if ('boxLeft' in partial) left = partial.boxLeft;
    if ('boxTop' in partial) top = partial.boxTop;
    tiles = sprites(o.state);
    if (relayout || wasReduced !== reduced()) rebuild(false);
  }
  const motionChange = () => { if (o.reducedMotion === undefined) rebuild(false); };
  motion.addEventListener('change', motionChange);
  sizeBeam();
  rebuild();
  const idle = window.requestIdleCallback?.(() => {
    if (dead || reduced()) return;
    const font = cssFont(o.font, o.fontSize);
    for (const char of '，。！？…、：先生我在听的了是请东辰语音') planFor(char, font, o.fontSize, o.raysPerSide);
  });
  return {
    setText(value) {
      if (value === current || dead) return;
      current = value;
      rebuild();
    },
    setState: state => setOptions({ state }),
    setOptions,
    updateViewport,
    updateGlobeAnchor(cx, cy, radius) { globe = frameGlobe = { cx, cy, radius }; },
    updateBoxOrigin(x, y) { left = x; top = y; },
    resize: maxWidth => setOptions({ maxWidth }),
    replay: () => rebuild(),
    getContentSize: () => ({ width, height }),
    destroy() {
      dead = true;
      if (raf !== null) cancelAnimationFrame(raf);
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
      motion.removeEventListener('change', motionChange);
      beam.clearRect(0, 0, view.width, view.height);
      text.clearRect(0, 0, textCanvas.width, textCanvas.height);
      metrics.activeChars = metrics.activeParticles = 0;
      activity(false);
    }
  };
}

export function mountCircuitGlyphCanvas(canvas: HTMLCanvasElement, initialText: string, options: CircuitGlyphOptions = {}) {
  const overlay = createCanvas();
  overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:22';
  document.body.appendChild(overlay);
  const ctrl = mountCircuitGlyphOverlay(overlay, canvas, initialText, options);
  return { ...ctrl, destroy() { ctrl.destroy(); overlay.remove(); } };
}
