import {
  GLOBE_FLOAT_SPEC,
  GLOBE_SPRINGS
} from '../assets/motion/curves';
import { evaluateWakeRipple } from '../assets/motion/wakeRipple';
import type { AssistantState } from '../types/dongchen';

/**
 * 2.5D 灰度圆角方块旋转地球仪引擎
 * 保留 app/globe/earth.js 原版单 Pass 解析 2.5D WebGL1 Shader、真实大洲轮廓栅格、
 * 3D fBM 地形高程与 Canvas 2D 降级实现（绝不改动 app/globe/ 原文件）。
 * 在此基础上增强：
 * - 四态独立方块动力学：speaking 径向呼吸浮动（非对称起止过渡）、listening 聆听微聚、
 *   thinking 经纬流波、idle 缓转待机；
 * - 唤醒东辰：由球心向外扫过的弹性方块涟漪；
 * - 开机 → HUD 居中浮现衔接；
 * - 完整尊重 prefers-reduced-motion（开启时方块浮动与自转降级为静止）。
 */

interface Tile {
  cx: number;
  cy: number;
  cz: number;
  ex: number;
  ey: number;
  ez: number;
  nx: number;
  ny: number;
  nz: number;
  halfSize: number;
  baseGray: number;
  elevation: number;
  landClass: number;
  stagger: number;
  wavePhase: number;
}

interface FrameState {
  yaw: number;
  pitch: number;
  roll: number;
  zoom: number;
  parallaxX: number;
  parallaxY: number;
  hoverStrength: number;
  time: number;
  intro: number;
  scanX: number;
  scanY: number;
  cinematic: boolean;
  motionAmp: number;
  brightness: number;
  dockWeight: number;
  coronaBoost: number;
  speakWeight: number;
  listenWeight: number;
  thinkWeight: number;
  wakeProgress: number;
  wakeEnvelope: number;
}

export interface GlobePerformanceMetrics {
  renderer: 'webgl' | '2d';
  fps: number;
  emaFrameMs: number;
  state: AssistantState;
  reducedMotion: boolean;
  speakWeight: number;
  listenWeight: number;
  thinkWeight: number;
  wakeEnvelope: number;
  resScale: number;
}

export interface MountGlobeOptions {
  onZoomFrame?: (liveZoom: number) => void;
}

export interface GlobeController {
  playCinematicBoot: (durationMs?: number) => void;
  setDiagnosticScan: (active: boolean, sweepAngleRad?: number) => void;
  getZoom: () => number;
  setState: (state: AssistantState) => void;
  setDocked: (docked: boolean) => void;
  beginDockTransition: (docked: boolean, durationMs?: number) => void;
  triggerWakeRipple: () => void;
  playBootHandoff: () => void;
  resetView: () => void;
  getMetrics: () => GlobePerformanceMetrics;
  destroy: () => void;
}

const MASK_W = 1024;
const MASK_H = 512;
const SHELF_W = 256;
const SHELF_H = 128;
const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const CAM_Z = 4.05;
const SILHOUETTE_FACTOR = Math.sqrt(CAM_Z * CAM_Z - 1.0);

const LAT_RINGS = 68;
const MAX_LAT_DEG = 85.8;
const EQ_COLS = 136;

const BASE_PITCH = 14.5 * RAD;
const BASE_ROLL = 15.0 * RAD;
const CRUISE_SPEED = TAU / 44;
const INTRO_DURATION = 0.92;

const clamp = (x: number, lo = 0, hi = 1): number => (x < lo ? lo : x > hi ? hi : x);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

// Accurate real-world continent & major island polygons (lon [-180..180], lat [-90..90]).
const WORLD_PATH_DATA = `
M-17 15L-16 21 -10 27 -9 32 -5 36 1 36 10 37 11 34 18 31 21 33 32 31 35 23 43 12 51 12 49 6 42 -1 39 -7 40 -15 35 -20 36 -24 32 -29 27 -34 18 -35 15 -29 12 -17 13 -9 9 -4 9 4 5 4 1 6 -7 4 -12 7 -17 14Z
M43 -22L44 -16 50 -12 50 -17 47 -25 44 -25Z
M-9 36L-9 43 -2 44 -5 49 1 50 9 54 8 58 11 57 12 54 20 55 24 59 30 60 23 60 20 64 24 66 17 63 19 59 14 56 11 59 6 58 5 62 14 67 25 71 32 70 41 67 40 64 34 66 38 62 49 67 44 69 60 69 68 73 72 72 69 66 74 68 80 73 96 77 107 76 114 73 107 71 127 73 130 70 142 73 153 71 161 69 170 70 180 66 179 62 170 60 163 56 157 51 156 56 161 61 150 59 141 54 140 47 132 42 129 42 130 36 126 34 124 40 121 40 122 37 119 35 122 31 119 25 110 21 106 21 109 15 105 9 100 14 104 2 100 5 98 16 94 16 90 22 86 21 80 15 78 8 74 14 72 20 68 23 61 25 57 27 52 28 48 30 51 25 56 26 60 22 53 16 44 12 39 21 35 29 36 36 29 36 26 40 28 42 36 42 41 42 37 45 31 46 28 42 24 40 23 36 20 39 14 45 12 45 16 41 16 38 13 40 9 44 4 43 0 41 -2 37Z
M-6 50L1 51 2 53 -2 56 -1 59 -6 58 -5 55 -3 54Z
M-11 52L-9 55 -6 55 -6 52Z M-24 64L-22 67 -13 66 -15 63Z
M8 43L10 43 9 39 8 39Z M12 38L15 38 15 36Z
M47 46L49 41 53 37 54 45 51 47Z
M-168 66L-157 71 -144 70 -133 69 -125 70 -117 68 -111 69 -104 67 -96 68 -90 70 -83 67 -94 62 -94 58 -83 55 -80 51 -76 56 -78 62 -71 61 -65 58 -60 54 -56 51 -65 49 -70 47 -61 46 -66 44 -71 42 -74 40 -76 35 -81 31 -80 25 -83 27 -84 30 -90 29 -94 30 -97 26 -97 22 -94 18 -91 19 -90 22 -87 21 -88 16 -83 15 -83 10 -77 8 -80 8 -85 11 -90 14 -96 16 -104 19 -110 27 -115 32 -110 23 -113 25 -117 32 -124 41 -124 48 -128 51 -133 55 -140 60 -148 61 -154 58 -164 55 -158 60 -165 61 -168 64 -162 65Z
M-73 60L-62 61 -51 67 -56 74 -72 78 -60 82 -38 84 -19 81 -12 76 -21 71 -24 66 -42 60 -46 59 -52 65 -59 75 -67 72Z
M-90 72L-82 74 -78 71 -66 67 -64 62 -73 65 -81 64Z
M-120 72L-113 76 -103 74 -101 70Z M-95 76L-78 83 -65 82 -79 76Z
M-85 22L-78 22 -74 20 -79 20Z M-74 20L-68 19 -71 18Z
M-78 8L-75 11 -72 12 -67 10 -61 10 -57 6 -51 4 -49 0 -44 -2 -40 -3 -35 -6 -35 -10 -39 -15 -40 -21 -46 -24 -49 -28 -53 -33 -58 -35 -57 -38 -62 -41 -65 -42 -66 -48 -69 -52 -65 -55 -73 -55 -75 -49 -73 -43 -74 -37 -71 -30 -70 -19 -76 -14 -81 -5 -79 1Z
M113 -22L115 -15 123 -14 129 -10 137 -12 140 -17 143 -10 146 -18 153 -26 151 -34 146 -39 139 -36 134 -32 125 -33 116 -35 114 -29Z
M144 -41L149 -41 147 -44Z M166 -46L174 -40 172 -44Z M174 -41L173 -35 178 -38Z
M95 6L104 1 106 -6 101 -3Z M106 -6L115 -8 114 -9 106 -8Z
M109 1L117 7 119 1 116 -4 110 -3Z M120 1L125 2 122 -2 123 -6 119 -4Z
M131 -2L141 -2 151 -6 148 -10 139 -8Z M120 19L123 17 122 12 119 15Z
M123 10L126 9 125 5 122 7Z M120 22L122 25 121 22Z M80 10L82 7 80 6Z
M130 31L134 34 139 36 141 41 142 36 136 33Z M140 42L142 46 146 43Z
M-180 -78L-100 -74 -75 -73 -63 -63 -65 -73 -42 -79 -10 -71 30 -69 70 -68 100 -66 145 -68 165 -78 180 -78 180 -90 -180 -90Z`;

let cachedTiles: Tile[] | null = null;

function buildLattice(): Float32Array {
  let seed = 48271;
  return Float32Array.from({ length: 65536 }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  });
}

function getSharedTiles(): Tile[] {
  if (cachedTiles) return cachedTiles;

  const lattice = buildLattice();
  const smooth01 = (t: number) => t * t * (3 - 2 * t);
  const latticePlane = (idx: number, fx: number, fy: number) =>
    mix(
      mix(lattice[idx & 65535], lattice[(idx + 1) & 65535], fx),
      mix(lattice[(idx + 257) & 65535], lattice[(idx + 258) & 65535], fx),
      fy
    );

  const fbm3 = (x: number, y: number, z: number, scale: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.54;
    let freq = scale;
    for (let k = 0; k < octaves; k++) {
      const a = x * freq;
      const b = y * freq;
      const c = z * freq;
      const i = Math.floor(a);
      const j = Math.floor(b);
      const l = Math.floor(c);
      const p = i + 257 * j + 7919 * l;
      const fx = smooth01(a - i);
      const fy = smooth01(b - j);
      sum += amp * mix(latticePlane(p, fx, fy), latticePlane(p + 7919, fx, fy), smooth01(c - l));
      freq *= 2.04;
      amp *= 0.5;
    }
    return sum;
  };

  const landPath = new Path2D(WORLD_PATH_DATA);
  const renderMask = (w: number, h: number, blurPx: number) => {
    const surface = document.createElement('canvas');
    surface.width = w;
    surface.height = h;
    const ctx = surface.getContext('2d');
    if (!ctx) return new Uint8ClampedArray(w * h * 4);
    if (blurPx > 0) ctx.filter = `blur(${blurPx}px)`;
    ctx.fillStyle = '#ffffff';
    for (const shift of [-360, 0, 360]) {
      ctx.setTransform(w / 360, 0, 0, -h / 180, w / 2 + (shift * w) / 360, h / 2);
      ctx.fill(landPath, 'evenodd');
    }
    return ctx.getImageData(0, 0, w, h).data;
  };

  const maskData = renderMask(MASK_W, MASK_H, 0);
  const shelfData = renderMask(SHELF_W, SHELF_H, 2.8);

  const sampleMask = (data: Uint8ClampedArray, w: number, h: number, lonDeg: number, latDeg: number) => {
    const wrappedLon = (((lonDeg + 180) % 360) + 360) % 360;
    const col = Math.min(w - 1, Math.max(0, Math.floor((wrappedLon / 360) * w)));
    const row = Math.min(h - 1, Math.max(0, Math.floor(((90 - latDeg) / 180) * h)));
    return data[4 * (row * w + col) + 3] / 255;
  };

  const tiles: Tile[] = [];
  const dLatDeg = (MAX_LAT_DEG * 2) / (LAT_RINGS - 1);
  const pitchRad = dLatDeg * RAD;

  for (let r = 0; r < LAT_RINGS; r++) {
    const latDeg = MAX_LAT_DEG - r * dLatDeg;
    const lat = latDeg * RAD;
    const cosLat = Math.cos(lat);
    const sinLat = Math.sin(lat);
    const cols = Math.max(6, Math.round(EQ_COLS * cosLat));
    const dLonDeg = 360 / cols;

    for (let c = 0; c < cols; c++) {
      const lonDeg = -180 + (c + 0.5) * dLonDeg;
      const lon = lonDeg * RAD;

      let acc = 0;
      let weightSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const sLat = clamp(latDeg + dy * dLatDeg * 0.34, -89.5, 89.5);
        for (let dx = -1; dx <= 1; dx++) {
          const w = dx === 0 && dy === 0 ? 2.2 : 1.0;
          acc += sampleMask(maskData, MASK_W, MASK_H, lonDeg + dx * dLonDeg * 0.34, sLat) * w;
          weightSum += w;
        }
      }
      const landRatio = acc / weightSum;
      const shelfProx = sampleMask(shelfData, SHELF_W, SHELF_H, lonDeg, latDeg);

      const cx = cosLat * Math.sin(lon);
      const cy = sinLat;
      const cz = cosLat * Math.cos(lon);

      const ex = Math.cos(lon);
      const ey = 0;
      const ez = -Math.sin(lon);
      const nx = -sinLat * Math.sin(lon);
      const ny = cosLat;
      const nz = -sinLat * Math.cos(lon);

      const macro = fbm3(cx, cy, cz, 4.4, 4);
      const detail = fbm3(cz, cx, cy, 14.0, 3);
      const region = (a: number, b: number, rw: number, rh: number) =>
        clamp(1 - ((lonDeg - a) / rw) ** 2 - ((latDeg - b) / rh) ** 2);
      const mountains = Math.max(
        region(87, 32, 20, 7),
        region(-71, -16, 6, 40),
        region(-114, 44, 10, 24),
        region(11, 46, 9, 4),
        region(46, 35, 11, 6),
        region(36, 5, 6, 14)
      );
      const aridPlateaus = Math.max(
        region(12, 23, 30, 10),
        region(46, 24, 14, 9),
        region(82, 42, 26, 9),
        region(134, -25, 17, 10)
      );
      const polarCap = smoothstep(66, 78, Math.abs(latDeg) + (macro - 0.5) * 6);
      const greenland = clamp(region(-42, 74, 28, 14) * 2.2);
      const terrain = clamp(
        0.22 +
          0.3 * macro +
          0.14 * detail +
          0.18 * aridPlateaus +
          0.46 * mountains +
          0.26 * Math.max(polarCap, greenland)
      );

      let baseGray: number;
      let halfSize: number;
      let elevation: number;
      let landClass: number;

      if (landRatio < 0.16) {
        landClass = 0;
        const shelfBoost = Math.pow(clamp(shelfProx * 1.15), 1.6) * 0.115;
        baseGray = clamp(0.115 + 0.065 * macro + 0.03 * detail + shelfBoost, 0.1, 0.28);
        halfSize = pitchRad * mix(0.305, 0.345, clamp(shelfProx * 1.3));
        elevation = 0.0;
      } else if (landRatio < 0.5) {
        const t = (landRatio - 0.16) / 0.34;
        landClass = 0.52;
        baseGray = clamp(mix(0.32, 0.5, t) + (macro - 0.5) * 0.08, 0.28, 0.56);
        halfSize = pitchRad * mix(0.355, 0.382, t);
        elevation = mix(0.01, 0.02, t);
      } else {
        landClass = 1.0;
        const rawTone = clamp(0.2 + 0.52 * terrain + 0.18 * (detail - 0.38) + 0.1 * (macro - 0.42), 0, 1);
        const stepped = mix(rawTone, Math.round(rawTone * 5) / 5, 0.22);
        baseGray = clamp(0.44 + 0.51 * stepped, 0.42, 0.96);
        halfSize = pitchRad * 0.395;
        elevation = 0.02 + 0.025 * terrain;
      }

      const spiralAngle = Math.atan2(cy, cx) / TAU + 0.5;
      const stagger = clamp(0.24 * (0.5 - cy * 0.5) + 0.18 * spiralAngle + 0.04 * detail, 0, 0.46);
      const wavePhase = lat * 3.8 - lon * 2.0 + macro * 2.2;

      tiles.push({
        cx,
        cy,
        cz,
        ex,
        ey,
        ez,
        nx,
        ny,
        nz,
        halfSize,
        baseGray,
        elevation,
        landClass,
        stagger,
        wavePhase
      });
    }
  }

  tiles.sort((a, b) => a.elevation - b.elevation);
  cachedTiles = tiles;
  return tiles;
}

function buildCoreSphere(latSegs = 36, lonSegs = 54) {
  const verts: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= latSegs; j++) {
    const lat = (0.5 - j / latSegs) * Math.PI;
    const r = Math.cos(lat);
    const y = Math.sin(lat);
    for (let i = 0; i <= lonSegs; i++) {
      const lon = (i / lonSegs - 0.5) * TAU;
      verts.push(r * Math.sin(lon), y, r * Math.cos(lon));
      if (j < latSegs && i < lonSegs) {
        const a = j * (lonSegs + 1) + i;
        const b = a + lonSegs + 1;
        if (j > 0) indices.push(a, b, a + 1);
        if (j < latSegs - 1) indices.push(a + 1, b, b + 1);
      }
    }
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint16Array(indices)
  };
}

function buildTileBuffers(tiles: Tile[]) {
  const strideFloats = 17;
  const count = tiles.length;
  const vertices = new Float32Array(count * 4 * strideFloats);
  const indices = new Uint16Array(count * 6);
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ];

  let vOff = 0;
  let iOff = 0;
  for (let t = 0; t < count; t++) {
    const tile = tiles[t];
    const baseVertex = t * 4;
    for (let k = 0; k < 4; k++) {
      vertices[vOff++] = tile.cx;
      vertices[vOff++] = tile.cy;
      vertices[vOff++] = tile.cz;
      vertices[vOff++] = tile.ex;
      vertices[vOff++] = tile.ey;
      vertices[vOff++] = tile.ez;
      vertices[vOff++] = tile.nx;
      vertices[vOff++] = tile.ny;
      vertices[vOff++] = tile.nz;
      vertices[vOff++] = corners[k][0];
      vertices[vOff++] = corners[k][1];
      vertices[vOff++] = tile.halfSize;
      vertices[vOff++] = tile.baseGray;
      vertices[vOff++] = tile.elevation;
      vertices[vOff++] = tile.landClass;
      vertices[vOff++] = tile.stagger;
      vertices[vOff++] = tile.wavePhase;
    }
    indices[iOff++] = baseVertex;
    indices[iOff++] = baseVertex + 1;
    indices[iOff++] = baseVertex + 2;
    indices[iOff++] = baseVertex;
    indices[iOff++] = baseVertex + 2;
    indices[iOff++] = baseVertex + 3;
  }

  return { vertices, indices, strideBytes: strideFloats * 4 };
}

const CORE_VS = `
  attribute vec3 aPos;
  uniform mat3 uRot;
  uniform vec2 uProj;
  uniform float uRadius;
  varying vec3 vNormal;
  varying vec3 vWorld;
  void main() {
    vec3 n = uRot * aPos;
    vec3 w = n * uRadius;
    vNormal = n;
    vWorld = w;
    float zEye = ${CAM_Z.toFixed(2)} - w.z;
    gl_Position = vec4(w.x * uProj.x, w.y * uProj.y, 2.0 * zEye - 6.1, zEye);
  }
`;

const CORE_FS = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif
  varying vec3 vNormal;
  varying vec3 vWorld;
  uniform vec3 uKeyLight;
  uniform float uBrightness;
  uniform float uDock;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 viewDir = normalize(vec3(0.0, 0.0, ${CAM_Z.toFixed(2)}) - vWorld);
    vec3 rimLightDir = normalize(vec3(0.84, -0.20, 0.24));
    float ndl = max(dot(n, uKeyLight), 0.0);
    float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
    float edgeAA = smoothstep(0.0, 0.06, ndv);
    float fresnel = pow(1.0 - ndv, 3.0);
    float litRim = smoothstep(-0.22, 0.60, dot(n, uKeyLight));
    float oppRim = smoothstep(0.05, 0.85, dot(n, rimLightDir));
    float shade = (0.022 + 0.048 * pow(ndl, 0.85) + fresnel * (0.045 + 0.145 * litRim + 0.115 * oppRim)) * edgeAA * uBrightness;
    vec3 limb = vec3(0.34, 0.49, 0.68) * uDock * fresnel * edgeAA;
    gl_FragColor = vec4(clamp(vec3(shade) + limb, 0.0, 1.0), 1.0);
  }
`;

const CORONA_FS = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif
  varying vec3 vNormal;
  varying vec3 vWorld;
  uniform vec3 uKeyLight;
  uniform float uCoronaBoost;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 viewDir = normalize(vec3(0.0, 0.0, ${CAM_Z.toFixed(2)}) - vWorld);
    vec3 rimLightDir = normalize(vec3(0.84, -0.20, 0.24));
    float backDot = clamp(-dot(n, viewDir), 0.0, 1.0);
    float halo = pow(clamp(backDot / 0.312, 0.0, 1.0), 4.2);
    float litSide = 0.28 + 0.72 * smoothstep(-0.35, 0.75, dot(n, uKeyLight));
    float backRim = 0.35 * smoothstep(0.10, 0.90, dot(n, rimLightDir));
    float lum = halo * (0.135 * litSide + 0.085 * backRim) * uCoronaBoost;
    float c = clamp(lum, 0.0, 0.68);
    gl_FragColor = vec4(vec3(c), c);
  }
`;

const TILE_VS = `
  attribute vec3 aCenter;
  attribute vec3 aEast;
  attribute vec3 aNorth;
  attribute vec2 aCorner;
  attribute vec4 aMeta;
  attribute vec2 aAnim;

  uniform mat3 uRot;
  uniform vec2 uProj;
  uniform float uPixelScale;
  uniform vec3 uKeyLight;
  uniform vec3 uHoverDir;
  uniform float uHoverStrength;
  uniform float uTime;
  uniform float uIntro;
  uniform vec3 uScanBoot;
  uniform float uMotionAmp;
  uniform float uBrightness;
  uniform float uSpeakWeight;
  uniform float uListenWeight;
  uniform float uThinkWeight;
  uniform float uWakeProgress;
  uniform float uWakeEnvelope;

  varying vec2 vUv;
  varying vec2 vWallShift;
  varying vec2 vShadowShift;
  varying vec4 vShade;
  varying vec4 vExtra;

  float easeOutSpringPop(float t) {
    float inv = 1.0 - t;
    float base = 1.0 - inv * inv * inv * inv;
    return base + sin(t * 3.14159265) * inv * inv * 0.12;
  }

  void main() {
    vec3 n = uRot * aCenter;
    vec3 viewDir = normalize(vec3(0.0, 0.0, ${CAM_Z.toFixed(2)}) - n);
    float ndv = dot(n, viewDir);

    if (ndv <= 0.0) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vUv = aCorner;
      vWallShift = vec2(0.0);
      vShadowShift = vec2(0.0);
      vShade = vec4(0.0);
      vExtra = vec4(0.0);
      return;
    }

    vec3 east = uRot * aEast;
    vec3 north = uRot * aNorth;

    float limbVis = smoothstep(0.015, 0.25, ndv);
    float horizonLift = smoothstep(0.05, 0.40, ndv);

    float delay = mix(aAnim.x, 0.46 * abs(aCenter.x), uScanBoot.z);
    float introLocal = clamp((uIntro - delay) / 0.54, 0.0, 1.0);
    float introEase = uIntro >= 0.999 ? 1.0 : easeOutSpringPop(introLocal);
    float introScaleEase = clamp(introEase, 0.0, 1.04);

    float meridianWave = sin(aAnim.y - uTime * 0.92) * 0.5 + 0.5;
    float subtlePulse = (meridianWave - 0.5) * uMotionAmp * aMeta.w;
    float hoverDot = dot(n, uHoverDir);
    float hoverField = smoothstep(0.90, 0.996, hoverDot) * uHoverStrength * uMotionAmp;

    // 1) speaking：方块沿径向轻微起伏/呼吸式浮动（多谐波克制节奏 + 起止平滑包络）
    float speakBreath =
      sin(aAnim.y * 1.15 - uTime * 3.1) * 0.46 +
      sin(aCenter.y * 8.2 + uTime * 4.5 + aAnim.x * 6.28318) * 0.34 +
      sin(uTime * 2.35 + aCenter.x * 5.2) * 0.20;
    float speakNorm = speakBreath * 0.5 + 0.5;
    float speakCadence = 0.72 + 0.28 * sin(uTime * 5.6 + sin(uTime * 2.1));
    float speakLift = uSpeakWeight * uMotionAmp *
      mix(${GLOBE_FLOAT_SPEC.speakOceanLift.toFixed(4)}, ${GLOBE_FLOAT_SPEC.speakLandLift.toFixed(4)}, aMeta.w) *
      (0.24 + 0.76 * speakNorm) * speakCadence;

    // 2) listening：聆听微聚（正面微敛聚拢 + 向心同心轻波）
    float frontFocus = smoothstep(0.24, 0.98, ndv);
    float inwardWave = sin((1.0 - ndv) * 11.0 + uTime * 3.5) * 0.5 + 0.5;
    float listenLift = uListenWeight * uMotionAmp * (
      ${GLOBE_FLOAT_SPEC.listenPulse.toFixed(4)} * inwardWave * (0.36 + 0.64 * aMeta.w) +
      0.011 * frontFocus * aMeta.w -
      ${GLOBE_FLOAT_SPEC.listenPull.toFixed(4)} * (1.0 - frontFocus) * 0.55
    );

    // 3) thinking：思考流动（斜向经纬流波连续扫过）
    float thinkBand = sin(aAnim.y * 1.75 - uTime * 4.1 + aCenter.y * 4.8);
    float thinkCrest = pow(clamp(thinkBand * 0.5 + 0.5, 0.0, 1.0), 1.85);
    float thinkLift = uThinkWeight * uMotionAmp *
      mix(0.008, ${GLOBE_FLOAT_SPEC.thinkFlowLift.toFixed(4)}, aMeta.w) * thinkCrest;

    // 4) wake 唤醒涟漪：由正面中心向外扫过的弹性径向波
    float distFromFront = 1.0 - clamp(ndv, 0.0, 1.0);
    float wakeDelta = distFromFront - uWakeProgress * 1.08;
    float wakeWave = exp(-(wakeDelta * wakeDelta) / (${(GLOBE_FLOAT_SPEC.wakeWaveBand * GLOBE_FLOAT_SPEC.wakeWaveBand).toFixed(5)})) *
      uWakeEnvelope * uMotionAmp;
    float wakeLift = wakeWave * mix(0.024, ${GLOBE_FLOAT_SPEC.wakeRippleLift.toFixed(4)}, aMeta.w);

    float crest = smoothstep(0.91, 1.0, dot(n.xy, uScanBoot.xy) / max(length(n.xy), 0.08));
    float glint = crest + uScanBoot.z * 4.0 * introLocal * (1.0 - introLocal);
    float dynamicLift = max(0.0, glint * 0.045 + speakLift + listenLift + thinkLift + wakeLift);
    float baseLift = aMeta.z * (1.0 + 0.10 * subtlePulse) + hoverField * (0.014 + 0.010 * aMeta.w) + dynamicLift;
    float lift = baseLift * clamp(introEase, 0.0, 1.06) * horizonLift;

    float hasExtrude = smoothstep(0.003, 0.012, baseLift);
    float quadPad = mix(1.0, 1.36, hasExtrude);
    float listenTighten = 1.0 - uListenWeight * uMotionAmp * 0.055 * (1.0 - frontFocus);
    float floatScale = 1.0 + speakLift * 0.72 + wakeWave * 0.065;
    float tileScale = mix(0.60, 1.0, limbVis) * mix(0.28, 1.0, introScaleEase) * (1.0 + hoverField * 0.045) * listenTighten * floatScale;
    float halfSize = aMeta.x * tileScale;

    vec3 worldPos = n * (1.001 + lift) + (east * aCorner.x + north * aCorner.y) * (halfSize * quadPad);
    float zEye = ${CAM_Z.toFixed(2)} - worldPos.z;
    gl_Position = vec4(worldPos.x * uProj.x, worldPos.y * uProj.y, 2.0 * zEye - 6.1, zEye);

    float tilePx = max(1.0, (halfSize * uPixelScale) / zEye);
    float aaWidth = clamp(1.35 / tilePx, 0.032, 0.18);

    float invHalf = 1.0 / max(halfSize, 0.004);
    vec2 viewLocal = vec2(dot(viewDir, east), dot(viewDir, north));
    vec2 lightLocal = vec2(-dot(uKeyLight, east), -dot(uKeyLight, north));
    float extrudeMag = lift * invHalf;
    vWallShift = clamp((viewLocal * 0.52 + lightLocal * 0.24) * extrudeMag, vec2(-0.38), vec2(0.38)) * hasExtrude;
    vShadowShift = clamp((lightLocal * 0.68 + viewLocal * 0.18) * extrudeMag, vec2(-0.50), vec2(0.50)) * hasExtrude;

    float vLight = dot(n, uKeyLight);
    float keyDiffuse = smoothstep(-0.48, 0.98, vLight);
    float lighting = mix(0.27, 0.96, pow(keyDiffuse, 0.88));
    vec3 halfVec = normalize(uKeyLight + viewDir);
    vec3 oppRimDir = normalize(vec3(0.84, -0.20, 0.24));
    float spec = pow(max(dot(n, halfVec), 0.0), 26.0) * (0.35 + 0.65 * aMeta.w) * 0.115 * (0.4 + 0.6 * keyDiffuse);
    float rim = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.4) * (0.28 + 0.72 * max(dot(n, oppRimDir), 0.0));

    float stateGlow =
      glint * 0.36 + speakLift * 2.15 +
      thinkCrest * uThinkWeight * uMotionAmp * 0.085 +
      inwardWave * frontFocus * uListenWeight * uMotionAmp * 0.075 +
      wakeWave * 0.18;
    float kinetic = subtlePulse * 0.42 + hoverField * 1.15;

    float vis = limbVis * clamp(introLocal * 1.4, 0.0, 1.0);
    float dim = mix(0.46, 1.0, vis);
    float capTone = clamp((aMeta.y * lighting + spec + kinetic * (0.065 + 0.045 * keyDiffuse) + stateGlow * (0.48 + 0.52 * keyDiffuse) + rim * (0.075 + 0.145 * aMeta.w)) * dim * uBrightness, 0.02, 0.98);
    float wallTone = clamp((aMeta.y * lighting * 0.36 + rim * 0.07 + stateGlow * 0.22) * dim * uBrightness, 0.03, 0.44);

    vUv = aCorner * quadPad;
    vShade = vec4(capTone, wallTone, mix(0.38, 1.0, vis), aaWidth);
    vExtra = vec4(aMeta.w, (0.042 + 0.098 * aMeta.w) * (0.34 + 0.66 * keyDiffuse) * dim, 0.036 * aMeta.w * keyDiffuse * dim, hasExtrude * vis);
  }
`;

const TILE_FS = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
  #else
    precision mediump float;
  #endif

  varying vec2 vUv;
  varying vec2 vWallShift;
  varying vec2 vShadowShift;
  varying vec4 vShade;
  varying vec4 vExtra;

  float sdRoundedSquare(vec2 p, float halfExtent, float cornerRadius) {
    vec2 q = abs(p) - vec2(halfExtent - cornerRadius);
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - cornerRadius;
  }

  void main() {
    float aa = vShade.w;
    float visAlpha = vShade.z;

    float dTop = sdRoundedSquare(vUv, 0.89, 0.36);
    float topMask = 1.0 - smoothstep(-aa, aa, dTop);

    float edgeBand = smoothstep(-0.24, -0.02, dTop) * (1.0 - smoothstep(-0.02, 0.06, dTop));
    float bevelDir = dot(vUv, vec2(-0.68, 0.73)) * inversesqrt(dot(vUv, vUv) + 0.0001);
    float dome = max(0.0, 1.0 - dot(vUv, vUv) * 0.36);
    float capTone = clamp(vShade.x + edgeBand * bevelDir * vExtra.y + dome * vExtra.z, 0.02, 0.98);

    float accumPremul = 0.0;
    float accumAlpha = 0.0;

    if (vExtra.w > 0.01) {
      float dShadow = sdRoundedSquare(vUv - vShadowShift, 0.93, 0.40);
      float shadowAlpha = (1.0 - smoothstep(-0.18, 0.24, dShadow)) * 0.56 * vExtra.w;
      accumPremul = 0.01 * shadowAlpha;
      accumAlpha = shadowAlpha;

      float dWall = sdRoundedSquare(vUv - vWallShift, 0.87, 0.35);
      float wallAlpha = (1.0 - smoothstep(-aa, aa, dWall)) * visAlpha;
      accumPremul = vShade.y * wallAlpha + accumPremul * (1.0 - wallAlpha);
      accumAlpha = wallAlpha + accumAlpha * (1.0 - wallAlpha);
    }

    float topAlpha = topMask * visAlpha;
    float outPremul = capTone * topAlpha + accumPremul * (1.0 - topAlpha);
    float outAlpha = topAlpha + accumAlpha * (1.0 - topAlpha);

    gl_FragColor = vec4(vec3(outPremul), outAlpha);
  }
`;

function compileProgram(gl: WebGLRenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error('Failed to create WebGL program');
  const pairs: Array<[number, string]> = [
    [gl.VERTEX_SHADER, vsSrc],
    [gl.FRAGMENT_SHADER, fsSrc]
  ];
  for (const [type, src] of pairs) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('Failed to create WebGL shader');
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'Shader compile error');
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'Program link error');
  }
  return program;
}

function getStateTargets(state: AssistantState, time: number, reducedMotion: boolean) {
  if (reducedMotion) {
    switch (state) {
      case 'listening':
        return { speed: 0.0, brightness: 1.07, corona: 1.24, zoomDelta: 0.0 };
      case 'thinking':
        return { speed: 0.0, brightness: 1.11, corona: 1.38, zoomDelta: 0.0 };
      case 'speaking':
        return { speed: 0.0, brightness: 1.14, corona: 1.48, zoomDelta: 0.0 };
      default:
        return { speed: 0.0, brightness: 1.0, corona: 1.0, zoomDelta: 0.0 };
    }
  }

  switch (state) {
    case 'listening': {
      const breath = Math.sin(time * 2.5) * 0.5 + 0.5;
      return {
        speed: 1.25,
        brightness: 1.06 + breath * 0.06,
        corona: 1.28 + breath * 0.32,
        zoomDelta: -0.012 + breath * 0.014
      };
    }
    case 'thinking': {
      const sweep = Math.sin(time * 4.0) * 0.5 + 0.5;
      return {
        speed: 2.85,
        brightness: 1.09 + sweep * 0.08,
        corona: 1.44 + sweep * 0.36,
        zoomDelta: 0.008
      };
    }
    case 'speaking': {
      const cadence =
        Math.sin(time * 5.6) * 0.45 + Math.sin(time * 9.8 + 1.1) * 0.3 + Math.sin(time * 2.9) * 0.25;
      const norm = clamp(cadence * 0.5 + 0.5);
      return {
        speed: 1.65,
        brightness: 1.08 + norm * 0.11,
        corona: 1.38 + norm * 0.56,
        zoomDelta: norm * 0.022
      };
    }
    default:
      return { speed: 1.0, brightness: 1.0, corona: 1.0, zoomDelta: 0.0 };
  }
}

export function mountGlobe(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  initialState: AssistantState = 'idle',
  options?: MountGlobeOptions
): GlobeController {
  const tiles = getSharedTiles();

  const rotMat = new Float32Array(9);
  const keyLightVec = new Float32Array(3);
  const hoverDirVec = new Float32Array([0, 0, 1]);

  function computeRotationMatrix(yaw: number, pitch: number, roll: number) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);

    const a00 = cy;
    const a01 = 0;
    const a02 = sy;
    const a10 = sp * sy;
    const a11 = cp;
    const a12 = -sp * cy;
    const a20 = -cp * sy;
    const a21 = sp;
    const a22 = cp * cy;

    rotMat[0] = cr * a00 - sr * a10;
    rotMat[1] = sr * a00 + cr * a10;
    rotMat[2] = a20;

    rotMat[3] = cr * a01 - sr * a11;
    rotMat[4] = sr * a01 + cr * a11;
    rotMat[5] = a21;

    rotMat[6] = cr * a02 - sr * a12;
    rotMat[7] = sr * a02 + cr * a12;
    rotMat[8] = a22;
  }

  function updateKeyLight(parallaxX: number, parallaxY: number) {
    const lx = -0.56 + parallaxX * 0.16;
    const ly = 0.5 - parallaxY * 0.14;
    const lz = 0.78;
    const inv = 1 / Math.hypot(lx, ly, lz);
    keyLightVec[0] = lx * inv;
    keyLightVec[1] = ly * inv;
    keyLightVec[2] = lz * inv;
  }

  function stepSpring(spring: { val: number; vel: number }, target: number, omega: number, zeta: number, dt: number) {
    const force = omega * omega * (target - spring.val) - 2 * zeta * omega * spring.vel;
    spring.vel += force * dt;
    spring.val += spring.vel * dt;
  }

  let viewW = Math.max(1, container.clientWidth);
  let viewH = Math.max(1, container.clientHeight);
  let resScale = 1.0;
  let dockedBoost = 1.0;
  let flightUntilMs = 0;
  let rendererType: 'webgl' | '2d' = '2d';

  function syncCanvasSize() {
    viewW = Math.max(1, container.clientWidth);
    viewH = Math.max(1, container.clientHeight);
    const dpr = Math.min((window.devicePixelRatio || 1) * 1.45, 2.2) * resScale;
    const w = Math.max(1, Math.round(viewW * dpr));
    const h = Math.max(1, Math.round(viewH * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
  }

  let cleanupRenderer: (() => void) | null = null;
  let renderFn: (state: FrameState) => void = () => {};

  function createWebGLRenderer(gl: WebGLRenderingContext) {
    const coreProg = compileProgram(gl, CORE_VS, CORE_FS);
    const coronaProg = compileProgram(gl, CORE_VS, CORONA_FS);
    const tileProg = compileProgram(gl, TILE_VS, TILE_FS);

    const coreGeo = buildCoreSphere();
    const coreVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, coreVBO);
    gl.bufferData(gl.ARRAY_BUFFER, coreGeo.vertices, gl.STATIC_DRAW);
    const coreIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, coreIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, coreGeo.indices, gl.STATIC_DRAW);

    const tileGeo = buildTileBuffers(tiles);
    const tileVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, tileVBO);
    gl.bufferData(gl.ARRAY_BUFFER, tileGeo.vertices, gl.STATIC_DRAW);
    const tileIBO = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tileIBO);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tileGeo.indices, gl.STATIC_DRAW);

    const coreLoc = {
      aPos: gl.getAttribLocation(coreProg, 'aPos'),
      uRot: gl.getUniformLocation(coreProg, 'uRot'),
      uProj: gl.getUniformLocation(coreProg, 'uProj'),
      uRadius: gl.getUniformLocation(coreProg, 'uRadius'),
      uKeyLight: gl.getUniformLocation(coreProg, 'uKeyLight'),
      uDock: gl.getUniformLocation(coreProg, 'uDock'),
      uBrightness: gl.getUniformLocation(coreProg, 'uBrightness')
    };

    const coronaLoc = {
      aPos: gl.getAttribLocation(coronaProg, 'aPos'),
      uRot: gl.getUniformLocation(coronaProg, 'uRot'),
      uProj: gl.getUniformLocation(coronaProg, 'uProj'),
      uRadius: gl.getUniformLocation(coronaProg, 'uRadius'),
      uKeyLight: gl.getUniformLocation(coronaProg, 'uKeyLight'),
      uCoronaBoost: gl.getUniformLocation(coronaProg, 'uCoronaBoost')
    };

    const tileLoc = {
      aCenter: gl.getAttribLocation(tileProg, 'aCenter'),
      aEast: gl.getAttribLocation(tileProg, 'aEast'),
      aNorth: gl.getAttribLocation(tileProg, 'aNorth'),
      aCorner: gl.getAttribLocation(tileProg, 'aCorner'),
      aMeta: gl.getAttribLocation(tileProg, 'aMeta'),
      aAnim: gl.getAttribLocation(tileProg, 'aAnim'),
      uRot: gl.getUniformLocation(tileProg, 'uRot'),
      uProj: gl.getUniformLocation(tileProg, 'uProj'),
      uPixelScale: gl.getUniformLocation(tileProg, 'uPixelScale'),
      uKeyLight: gl.getUniformLocation(tileProg, 'uKeyLight'),
      uHoverDir: gl.getUniformLocation(tileProg, 'uHoverDir'),
      uHoverStrength: gl.getUniformLocation(tileProg, 'uHoverStrength'),
      uTime: gl.getUniformLocation(tileProg, 'uTime'),
      uScanBoot: gl.getUniformLocation(tileProg, 'uScanBoot'),
      uIntro: gl.getUniformLocation(tileProg, 'uIntro'),
      uMotionAmp: gl.getUniformLocation(tileProg, 'uMotionAmp'),
      uBrightness: gl.getUniformLocation(tileProg, 'uBrightness'),
      uSpeakWeight: gl.getUniformLocation(tileProg, 'uSpeakWeight'),
      uListenWeight: gl.getUniformLocation(tileProg, 'uListenWeight'),
      uThinkWeight: gl.getUniformLocation(tileProg, 'uThinkWeight'),
      uWakeProgress: gl.getUniformLocation(tileProg, 'uWakeProgress'),
      uWakeEnvelope: gl.getUniformLocation(tileProg, 'uWakeEnvelope')
    };

    const tileAttribs: Array<[number, number, number]> = [
      [tileLoc.aCenter, 3, 0],
      [tileLoc.aEast, 3, 12],
      [tileLoc.aNorth, 3, 24],
      [tileLoc.aCorner, 2, 36],
      [tileLoc.aMeta, 4, 44],
      [tileLoc.aAnim, 2, 60]
    ];

    // Transparent stage canvas so background left-to-right silk dust passes seamlessly behind the sphere
    gl.clearColor(0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    if (gl.getError() !== gl.NO_ERROR) {
      throw new Error('WebGL setup failed');
    }

    const coreCount = coreGeo.indices.length;
    const tileCount = tileGeo.indices.length;
    const stride = tileGeo.strideBytes;

    cleanupRenderer = () => {
      gl.deleteBuffer(coreVBO);
      gl.deleteBuffer(coreIBO);
      gl.deleteBuffer(tileVBO);
      gl.deleteBuffer(tileIBO);
      gl.deleteProgram(coreProg);
      gl.deleteProgram(coronaProg);
      gl.deleteProgram(tileProg);
    };

    return (state: FrameState) => {
      const w = canvas.width;
      const h = canvas.height;
      const minDim = Math.min(w, h);
      const baseScale = 0.78 * minDim * state.zoom * SILHOUETTE_FACTOR;
      const projX = baseScale / w;
      const projY = baseScale / h;
      const pixelScale = baseScale * 0.5;

      computeRotationMatrix(state.yaw, state.pitch, state.roll);
      updateKeyLight(state.parallaxX, state.parallaxY);

      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.cullFace(gl.BACK);
      gl.useProgram(coreProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, coreVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, coreIBO);
      for (let i = 0; i < tileAttribs.length; i++) {
        const loc = tileAttribs[i][0];
        if (loc >= 0 && loc !== coreLoc.aPos) gl.disableVertexAttribArray(loc);
      }
      gl.enableVertexAttribArray(coreLoc.aPos);
      gl.vertexAttribPointer(coreLoc.aPos, 3, gl.FLOAT, false, 12, 0);
      gl.uniformMatrix3fv(coreLoc.uRot, false, rotMat);
      gl.uniform2f(coreLoc.uProj, projX, projY);
      gl.uniform1f(coreLoc.uRadius, 0.986);
      gl.uniform3fv(coreLoc.uKeyLight, keyLightVec);
      gl.uniform1f(coreLoc.uDock, state.dockWeight);
      gl.uniform1f(coreLoc.uBrightness, state.brightness);
      gl.drawElements(gl.TRIANGLES, coreCount, gl.UNSIGNED_SHORT, 0);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.depthMask(false);
      gl.cullFace(gl.FRONT);
      gl.useProgram(coronaProg);
      if (coronaLoc.aPos !== coreLoc.aPos) {
        gl.disableVertexAttribArray(coreLoc.aPos);
        gl.enableVertexAttribArray(coronaLoc.aPos);
        gl.vertexAttribPointer(coronaLoc.aPos, 3, gl.FLOAT, false, 12, 0);
      }
      gl.uniformMatrix3fv(coronaLoc.uRot, false, rotMat);
      gl.uniform2f(coronaLoc.uProj, projX, projY);
      gl.uniform1f(coronaLoc.uRadius, 1.058);
      gl.uniform3fv(coronaLoc.uKeyLight, keyLightVec);
      gl.uniform1f(coronaLoc.uCoronaBoost, state.coronaBoost);
      gl.drawElements(gl.TRIANGLES, coreCount, gl.UNSIGNED_SHORT, 0);
      gl.cullFace(gl.BACK);

      gl.useProgram(tileProg);
      gl.bindBuffer(gl.ARRAY_BUFFER, tileVBO);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, tileIBO);
      for (let i = 0; i < tileAttribs.length; i++) {
        const [loc, size, offset] = tileAttribs[i];
        if (loc >= 0) {
          gl.enableVertexAttribArray(loc);
          gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
        }
      }
      gl.uniformMatrix3fv(tileLoc.uRot, false, rotMat);
      gl.uniform2f(tileLoc.uProj, projX, projY);
      gl.uniform1f(tileLoc.uPixelScale, pixelScale);
      gl.uniform3fv(tileLoc.uKeyLight, keyLightVec);
      gl.uniform3fv(tileLoc.uHoverDir, hoverDirVec);
      gl.uniform1f(tileLoc.uHoverStrength, state.hoverStrength);
      gl.uniform1f(tileLoc.uTime, state.time);
      gl.uniform3f(tileLoc.uScanBoot, state.scanX, state.scanY, state.cinematic ? 1 : 0);
      gl.uniform1f(tileLoc.uIntro, state.intro);
      gl.uniform1f(tileLoc.uMotionAmp, state.motionAmp);
      gl.uniform1f(tileLoc.uBrightness, state.brightness);
      gl.uniform1f(tileLoc.uSpeakWeight, state.speakWeight);
      gl.uniform1f(tileLoc.uListenWeight, state.listenWeight);
      gl.uniform1f(tileLoc.uThinkWeight, state.thinkWeight);
      gl.uniform1f(tileLoc.uWakeProgress, state.wakeProgress);
      gl.uniform1f(tileLoc.uWakeEnvelope, state.wakeEnvelope);

      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawElements(gl.TRIANGLES, tileCount, gl.UNSIGNED_SHORT, 0);

      gl.depthMask(true);
      gl.disable(gl.BLEND);
    };
  }

  function create2DFallback() {
    const ctx = canvas.getContext('2d');
    if (!ctx) return () => {};
    const projected = tiles.map((tile) => ({
      tile,
      sx: 0,
      sy: 0,
      z: 0,
      vis: 0,
      light: 0,
      half: 0,
      lift: 0,
      glow: 0
    }));

    function drawRoundedSquare(x: number, y: number, half: number, radius: number) {
      if (!ctx) return;
      const r = Math.min(radius, half);
      ctx.beginPath();
      ctx.moveTo(x - half + r, y - half);
      ctx.arcTo(x + half, y - half, x + half, y + half, r);
      ctx.arcTo(x + half, y + half, x - half, y + half, r);
      ctx.arcTo(x - half, y + half, x - half, y - half, r);
      ctx.arcTo(x - half, y - half, x + half, y - half, r);
      ctx.closePath();
      ctx.fill();
    }

    return (state: FrameState) => {
      const w = canvas.width;
      const h = canvas.height;
      const R = 0.39 * Math.min(w, h) * state.zoom;
      const cx0 = w * 0.5;
      const cy0 = h * 0.5;

      computeRotationMatrix(state.yaw, state.pitch, state.roll);
      updateKeyLight(state.parallaxX, state.parallaxY);

      ctx.clearRect(0, 0, w, h);

      const coreGrad = ctx.createRadialGradient(cx0 - R * 0.35, cy0 - R * 0.35, R * 0.08, cx0, cy0, R * 1.04);
      coreGrad.addColorStop(0, '#181a20');
      coreGrad.addColorStop(0.76, '#0a0c11');
      coreGrad.addColorStop(0.94, '#1b1f29');
      coreGrad.addColorStop(0.985, '#2b3140');
      coreGrad.addColorStop(1, 'rgba(8, 10, 15, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx0, cy0, R * 1.04, 0, TAU);
      ctx.fill();

      if (state.dockWeight > 0) {
        const limb = ctx.createRadialGradient(cx0, cy0, 0, cx0, cy0, R * 1.06);
        limb.addColorStop(0, 'rgba(0,0,0,0.28)');
        limb.addColorStop(0.86, 'rgba(0,0,0,0.28)');
        limb.addColorStop(0.943, 'rgba(154,204,255,0.56)');
        limb.addColorStop(1, 'rgba(128,188,255,0)');
        ctx.save();
        ctx.globalAlpha = state.dockWeight;
        ctx.fillStyle = limb;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }

      let count = 0;
      const m0 = rotMat[0];
      const m1 = rotMat[1];
      const m2 = rotMat[2];
      const m3 = rotMat[3];
      const m4 = rotMat[4];
      const m5 = rotMat[5];
      const m6 = rotMat[6];
      const m7 = rotMat[7];
      const m8 = rotMat[8];
      const lx = keyLightVec[0];
      const ly = keyLightVec[1];
      const lz = keyLightVec[2];
      const speakCadence = 0.72 + 0.28 * Math.sin(state.time * 5.6 + Math.sin(state.time * 2.1));
      const wakeBandSq = GLOBE_FLOAT_SPEC.wakeWaveBand * GLOBE_FLOAT_SPEC.wakeWaveBand;

      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        const nx = m0 * t.cx + m3 * t.cy + m6 * t.cz;
        const ny = m1 * t.cx + m4 * t.cy + m7 * t.cz;
        const nz = m2 * t.cx + m5 * t.cy + m8 * t.cz;
        if (nz <= 0.02) continue;

        const delay = state.cinematic ? 0.46 * Math.abs(t.cx) : t.stagger;
        const introLocal = clamp((state.intro - delay) / 0.54);
        const introEase = state.intro >= 0.999 ? 1 : 1 - (1 - introLocal) ** 4;
        const vis = smoothstep(0.02, 0.25, nz) * introEase;

        const crest = state.scanX || state.scanY
          ? smoothstep(0.91, 1, (nx * state.scanX + ny * state.scanY) / Math.max(Math.hypot(nx, ny), 0.08)) : 0;
        const glint = crest + (state.cinematic ? 4 * introLocal * (1 - introLocal) : 0);
        let dynLift = glint * 0.045;
        let stateGlow = glint * 0.36;
        if (state.motionAmp > 0.001) {
          if (state.speakWeight > 0.001) {
            const sb =
              Math.sin(t.wavePhase * 1.15 - state.time * 3.1) * 0.46 +
              Math.sin(t.cy * 8.2 + state.time * 4.5 + t.stagger * TAU) * 0.34 +
              Math.sin(state.time * 2.35 + t.cx * 5.2) * 0.2;
            const sn = sb * 0.5 + 0.5;
            const sl =
              state.speakWeight *
              state.motionAmp *
              mix(GLOBE_FLOAT_SPEC.speakOceanLift, GLOBE_FLOAT_SPEC.speakLandLift, t.landClass) *
              (0.24 + 0.76 * sn) *
              speakCadence;
            dynLift += sl;
            stateGlow += sl * 2.15;
          }
          if (state.listenWeight > 0.001) {
            const frontFocus = smoothstep(0.24, 0.98, nz);
            const inwardWave = Math.sin((1 - nz) * 11.0 + state.time * 3.5) * 0.5 + 0.5;
            dynLift += Math.max(
              0,
              state.listenWeight *
                state.motionAmp *
                (GLOBE_FLOAT_SPEC.listenPulse * inwardWave * (0.36 + 0.64 * t.landClass) +
                  0.011 * frontFocus * t.landClass -
                  GLOBE_FLOAT_SPEC.listenPull * (1 - frontFocus) * 0.55)
            );
            stateGlow += inwardWave * frontFocus * state.listenWeight * state.motionAmp * 0.075;
          }
          if (state.thinkWeight > 0.001) {
            const tb = Math.sin(t.wavePhase * 1.75 - state.time * 4.1 + t.cy * 4.8);
            const tc = Math.pow(clamp(tb * 0.5 + 0.5), 1.85);
            dynLift +=
              state.thinkWeight *
              state.motionAmp *
              mix(0.008, GLOBE_FLOAT_SPEC.thinkFlowLift, t.landClass) *
              tc;
            stateGlow += tc * state.thinkWeight * state.motionAmp * 0.085;
          }
          if (state.wakeEnvelope > 0.001) {
            const dFront = 1 - clamp(nz);
            const wDelta = dFront - state.wakeProgress * 1.08;
            const wWave = Math.exp(-(wDelta * wDelta) / wakeBandSq) * state.wakeEnvelope * state.motionAmp;
            dynLift += wWave * mix(0.024, GLOBE_FLOAT_SPEC.wakeRippleLift, t.landClass);
            stateGlow += wWave * 0.18;
          }
        }

        const totalLift = (t.elevation + dynLift) * introEase * smoothstep(0.05, 0.4, nz);
        const radScale = 1 + totalLift;
        const persp = SILHOUETTE_FACTOR / (CAM_Z - nz * radScale);
        const item = projected[count++];
        item.tile = t;
        item.sx = cx0 + nx * radScale * persp * R;
        item.sy = cy0 - ny * radScale * persp * R;
        item.z = nz * radScale;
        item.vis = vis;
        item.light = nx * lx + ny * ly + nz * lz;
        item.half = t.halfSize * persp * R * mix(0.6, 1.0, vis) * (1 + dynLift * 0.72);
        item.lift = totalLift;
        item.glow = stateGlow;
      }

      const active = projected.slice(0, count);
      active.sort((a, b) => a.z - b.z);

      for (let i = 0; i < count; i++) {
        const p = active[i];
        const t = p.tile;
        const keyDiff = smoothstep(-0.48, 0.98, p.light);
        const shade = clamp(
          (t.baseGray * mix(0.27, 0.96, keyDiff) + p.glow * (0.48 + 0.52 * keyDiff)) *
            mix(0.46, 1.0, p.vis) *
            state.brightness,
          0.02,
          0.98
        );
        if (p.lift > 0.005) {
          const offset = Math.min(0.48, 0.22 + p.lift * 4.2);
          ctx.fillStyle = 'rgba(6,8,12,0.58)';
          drawRoundedSquare(p.sx + p.half * offset, p.sy + p.half * (offset + 0.04), p.half * 1.03, p.half * 0.38);
        }
        const g = Math.round(shade * 255);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        drawRoundedSquare(p.sx, p.sy, p.half, p.half * 0.36);
      }
    };
  }

  let contextLost = false;
  function initRenderer() {
    cleanupRenderer?.();
    cleanupRenderer = null;
    try {
      const gl = canvas.getContext('webgl', {
        antialias: false,
        alpha: true,
        premultipliedAlpha: true,
        depth: true,
        stencil: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance'
      });
      if (gl) {
        rendererType = 'webgl';
        renderFn = createWebGLRenderer(gl);
        syncCanvasSize();
        return;
      }
    } catch (err) {
      console.warn('Globe WebGL init failed, falling back to Canvas 2D:', err);
    }
    rendererType = '2d';
    renderFn = create2DFallback();
    syncCanvasSize();
  }

  const onContextLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onContextRestored = () => {
    initRenderer();
    contextLost = false;
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  initRenderer();

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;
  let assistantState: AssistantState = initialState;

  const speedSpring = { val: reducedMotion ? 0.0 : 1.0, vel: 0 };
  const motionAmpSpring = { val: reducedMotion ? 0.0 : 1.0, vel: 0 };
  const brightnessSpring = { val: 1.0, vel: 0 };
  const coronaSpring = { val: 1.0, vel: 0 };
  const stateZoomSpring = { val: 0.0, vel: 0 };

  // 四态独立平滑包络弹簧（speaking 起止不同刚度，柔和起浮、平稳回落）
  const speakSpring = { val: initialState === 'speaking' && !reducedMotion ? 1.0 : 0.0, vel: 0 };
  const listenSpring = { val: initialState === 'listening' && !reducedMotion ? 1.0 : 0.0, vel: 0 };
  const thinkSpring = { val: initialState === 'thinking' && !reducedMotion ? 1.0 : 0.0, vel: 0 };

  let wakeStartMs = -1;
  let yaw = -96 * RAD;
  let yawMomentum = reducedMotion ? 0 : 0.36;
  let activeIntroDuration = INTRO_DURATION;
  let cinematic = false;
  let ripplePending = false;
  let diagnostic = false;
  let sweep = 0;
  let lastNotifiedZoom = -Infinity;
  let introElapsed = reducedMotion ? INTRO_DURATION : 0;

  const onReducedMotionChange = (e: MediaQueryListEvent) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      if (cinematic) finishBoot();
      introElapsed = activeIntroDuration;
      wakeStartMs = -1;
      speakSpring.val = 0;
      speakSpring.vel = 0;
      listenSpring.val = 0;
      listenSpring.vel = 0;
      thinkSpring.val = 0;
      thinkSpring.vel = 0;
      motionAmpSpring.val = 0;
      motionAmpSpring.vel = 0;
    }
  };
  reducedMotionQuery.addEventListener('change', onReducedMotionChange);

  const pitchSpring = { val: BASE_PITCH, vel: 0 };
  const parallaxXSpring = { val: 0, vel: 0 };
  const parallaxYSpring = { val: 0, vel: 0 };
  const zoomSpring = { val: 1.0, vel: 0 };
  const hoverStrengthSpring = { val: 0, vel: 0 };
  const hoverXSpring = { val: 0, vel: 0 };
  const hoverYSpring = { val: 0, vel: 0 };
  const hoverZSpring = { val: 1, vel: 0 };

  let targetPitch = BASE_PITCH;
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let targetZoom = 1.0;
  let targetHoverStrength = 0;
  const targetHoverDir = { x: 0, y: 0, z: 1 };

  const activePointers = new Map<number, { x: number; y: number }>();
  let dragPointer: number | null = null;
  let lastClientX = 0;
  let lastClientY = 0;
  let lastMoveTime = 0;
  let filteredYawVel = 0;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;

  function getPinchDistance(): number {
    let first: { x: number; y: number } | null = null;
    for (const pt of activePointers.values()) {
      if (!first) first = pt;
      else return Math.hypot(pt.x - first.x, pt.y - first.y);
    }
    return 0;
  }

  function screenToGlobeNormal(clientX: number, clientY: number, zoom: number, outTarget: { x: number; y: number; z: number }) {
    const rect = canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const radiusPx = 0.39 * Math.min(rect.width, rect.height) * zoom;
    if (radiusPx <= 1) return false;
    const sx = (localX - rect.width * 0.5) / radiusPx;
    const sy = -(localY - rect.height * 0.5) / radiusPx;
    const r2 = sx * sx + sy * sy;
    if (r2 >= 0.98) return false;

    const dx = sx;
    const dy = sy;
    const dz = -SILHOUETTE_FACTOR;
    const a = dx * dx + dy * dy + dz * dz;
    const b = 2 * CAM_Z * dz;
    const c = CAM_Z * CAM_Z - 1.0;
    const disc = b * b - 4 * a * c;
    if (disc <= 0) return false;

    const t = (-b - Math.sqrt(disc)) / (2 * a);
    const hx = dx * t;
    const hy = dy * t;
    const hz = CAM_Z + dz * t;
    const inv = 1 / Math.hypot(hx, hy, hz);
    outTarget.x = hx * inv;
    outTarget.y = hy * inv;
    outTarget.z = hz * inv;
    return true;
  }

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1) {
      dragPointer = e.pointerId;
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      lastMoveTime = e.timeStamp;
      filteredYawVel = 0;
      yawMomentum = 0;
      pitchSpring.vel = 0;
      targetHoverStrength = 0;
    } else if (activePointers.size === 2) {
      dragPointer = null;
      pinchStartDist = Math.max(1, getPinchDistance());
      pinchStartZoom = targetZoom;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (activePointers.has(e.pointerId)) {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2 && pinchStartDist > 0) {
        const dist = getPinchDistance();
        targetZoom = clamp(pinchStartZoom * (dist / pinchStartDist), 0.82, 1.32);
        return;
      }

      if (e.pointerId === dragPointer) {
        const denom = Math.max(1, 0.38 * Math.min(viewW, viewH) * zoomSpring.val);
        const dx = (e.clientX - lastClientX) / denom;
        const dy = (e.clientY - lastClientY) / denom;
        const dtMs = Math.max(8, e.timeStamp - lastMoveTime);

        yaw += dx;
        targetPitch = clamp(targetPitch + dy * 0.88, -42 * RAD, 42 * RAD);
        pitchSpring.val = targetPitch;

        const instVel = clamp((dx * 1000) / dtMs, -5.0, 5.0);
        filteredYawVel = mix(filteredYawVel, instVel, 0.42);
        lastClientX = e.clientX;
        lastClientY = e.clientY;
        lastMoveTime = e.timeStamp;
      }
      return;
    }

    if (!reducedMotion && e.pointerType === 'mouse' && activePointers.size === 0) {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        targetParallaxX = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
        targetParallaxY = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      }
      targetHoverStrength = screenToGlobeNormal(e.clientX, e.clientY, zoomSpring.val, targetHoverDir) ? 1.0 : 0.0;
    }
  };

  const endPointer = (e: PointerEvent) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);

    if (e.pointerId === dragPointer) {
      dragPointer = null;
      const staleDecay = Math.exp(-0.015 * Math.max(0, e.timeStamp - lastMoveTime));
      yawMomentum = filteredYawVel * staleDecay;
      targetPitch = BASE_PITCH;
    }

    if (activePointers.size < 2) {
      pinchStartDist = 0;
    }
  };

  const onPointerLeave = () => {
    targetParallaxX = 0;
    targetParallaxY = 0;
    targetHoverStrength = 0;
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const delta = clamp(e.deltaY, -120, 120) / 1000;
    targetZoom = clamp(targetZoom - delta * 0.72, 0.82, 1.32);
  };

  const onDblClick = () => {
    targetZoom = 1.0;
    targetPitch = BASE_PITCH;
    yawMomentum = 0;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('lostpointercapture', endPointer);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', onDblClick);

  const resizeObserver = new ResizeObserver(() => syncCanvasSize());
  resizeObserver.observe(container);

  const frameState: FrameState = {
    yaw: 0,
    pitch: 0,
    roll: BASE_ROLL,
    zoom: 1,
    parallaxX: 0,
    parallaxY: 0,
    hoverStrength: 0,
    time: 0,
    intro: 1, scanX: 0, scanY: 0, cinematic: false,
    motionAmp: 1,
    brightness: 1,
    dockWeight: 0,
    coronaBoost: 1,
    speakWeight: 0,
    listenWeight: 0,
    thinkWeight: 0,
    wakeProgress: 0,
    wakeEnvelope: 0
  };

  let rafId = 0;
  let destroyed = false;
  let prevNow = performance.now();
  let elapsedTime = 0;
  let emaFrameMs = 16.6;
  let slowFrames = 0;

  function scheduleNext() {
    if (!destroyed && !document.hidden) {
      rafId = requestAnimationFrame(tick);
    }
  }

  const onVisibilityChange = () => {
    if (document.hidden) {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    } else {
      prevNow = performance.now();
      emaFrameMs = 16.6;
      slowFrames = 0;
      if (!rafId) scheduleNext();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const publishMetrics = () => {
    const metrics: GlobePerformanceMetrics = {
      renderer: rendererType,
      fps: emaFrameMs > 0 ? Number((1000 / emaFrameMs).toFixed(1)) : 60,
      emaFrameMs: Number(emaFrameMs.toFixed(2)),
      state: assistantState,
      reducedMotion,
      speakWeight: Number(clamp(speakSpring.val).toFixed(3)),
      listenWeight: Number(clamp(listenSpring.val).toFixed(3)),
      thinkWeight: Number(clamp(thinkSpring.val).toFixed(3)),
      wakeEnvelope: Number(frameState.wakeEnvelope.toFixed(3)),
      resScale
    };
    (window as unknown as Record<string, unknown>).__DONGCHEN_GLOBE_METRICS__ = metrics;
    return metrics;
  };

  function triggerWakeRipple() {
    if (destroyed || reducedMotion) return;
    wakeStartMs = performance.now();
    yawMomentum = Math.max(yawMomentum, 0.24);
  }

  function finishBoot() {
    cinematic = ripplePending = false;
    introElapsed = activeIntroDuration = INTRO_DURATION;
    zoomSpring.val = targetZoom = 1;
    zoomSpring.vel = stateZoomSpring.val = stateZoomSpring.vel = yawMomentum = 0;
    coronaSpring.val = 1;
    coronaSpring.vel = 0;
    wakeStartMs = -1;
    frameState.intro = frameState.zoom = 1;
  }

  function tick(now: number) {
    rafId = 0;
    if (destroyed) return;
    if (flightUntilMs) {
      if (now < flightUntilMs) {
        prevNow = now;
        scheduleNext();
        return;
      }
      flightUntilMs = 0;
      prevNow = now;
    }

    const rawMs = now - prevNow;
    prevNow = now;
    const dt = clamp(rawMs / 1000, 0, 0.05);
    elapsedTime += dt;
    const dockTarget = dockedBoost > 1 ? 1 : 0;
    const weight = mix(frameState.dockWeight, dockTarget, reducedMotion ? 1 : 1 - Math.exp(-10 * dt));
    frameState.dockWeight = Math.abs(weight - dockTarget) < 0.007 ? dockTarget : weight;

    if (rawMs > 4 && rawMs < 200) {
      emaFrameMs = emaFrameMs * 0.92 + rawMs * 0.08;
      if (emaFrameMs > 24 && resScale > 0.65) {
        slowFrames++;
        if (slowFrames > 36) {
          resScale = Math.max(0.65, Number((resScale - 0.15).toFixed(2)));
          syncCanvasSize();
          slowFrames = 0;
        }
      } else {
        slowFrames = 0;
      }
    }

    if (!reducedMotion && introElapsed < activeIntroDuration) {
      introElapsed = Math.min(activeIntroDuration, introElapsed + (cinematic ? Math.max(0, rawMs / 1000) : dt));
      if (ripplePending && introElapsed >= activeIntroDuration * 0.75) {
        ripplePending = false;
        triggerWakeRipple();
      }
      if (introElapsed >= activeIntroDuration) cinematic = false;
    }

    const targets = getStateTargets(assistantState, elapsedTime, reducedMotion);

    stepSpring(speedSpring, targets.speed, 4.8, 1.0, dt);
    stepSpring(motionAmpSpring, reducedMotion ? 0.0 : 1.0, 5.2, 1.0, dt);
    stepSpring(brightnessSpring, targets.brightness, 5.5, 1.0, dt);
    stepSpring(coronaSpring, targets.corona, 5.5, 1.0, dt);
    stepSpring(stateZoomSpring, targets.zoomDelta, 5.5, 1.0, dt);

    // 回答开始/结束非对称弹簧：起浮敏捷克制，结束舒缓落回
    const speakTarget = !reducedMotion && assistantState === 'speaking' ? 1.0 : 0.0;
    const speakCfg = speakTarget > speakSpring.val ? GLOBE_SPRINGS.speakRise : GLOBE_SPRINGS.speakSettle;
    stepSpring(speakSpring, speakTarget, speakCfg.omega, speakCfg.zeta, dt);

    const listenTarget = !reducedMotion && assistantState === 'listening' ? 1.0 : 0.0;
    stepSpring(listenSpring, listenTarget, GLOBE_SPRINGS.listen.omega, GLOBE_SPRINGS.listen.zeta, dt);

    const thinkTarget = !reducedMotion && assistantState === 'thinking' ? 1.0 : 0.0;
    stepSpring(thinkSpring, thinkTarget, GLOBE_SPRINGS.think.omega, GLOBE_SPRINGS.think.zeta, dt);

    let wakeProgress = 0;
    let wakeEnvelope = 0;
    if (!reducedMotion && wakeStartMs >= 0) {
      const wakeState = evaluateWakeRipple(now - wakeStartMs);
      if (wakeState.active) {
        wakeProgress = wakeState.progress;
        wakeEnvelope = wakeState.envelope;
      } else {
        wakeStartMs = -1;
      }
    }

    if (dragPointer === null) {
      stepSpring(pitchSpring, targetPitch, 4.0, 1.0, dt);
      yaw = (yaw + (mix(CRUISE_SPEED, CRUISE_SPEED * 0.36, frameState.dockWeight) * speedSpring.val + yawMomentum) * dt) % TAU;
      yawMomentum *= Math.exp(-3.1 * dt);
    }

    const pTargetX = reducedMotion ? 0 : targetParallaxX;
    const pTargetY = reducedMotion ? 0 : targetParallaxY;
    stepSpring(parallaxXSpring, pTargetX, 5.2, 1.0, dt);
    stepSpring(parallaxYSpring, pTargetY, 5.2, 1.0, dt);
    stepSpring(zoomSpring, targetZoom, GLOBE_SPRINGS.handoffZoom.omega, GLOBE_SPRINGS.handoffZoom.zeta, dt);

    stepSpring(hoverStrengthSpring, reducedMotion ? 0 : targetHoverStrength, 7.5, 1.0, dt);
    stepSpring(hoverXSpring, targetHoverDir.x, 9.5, 1.0, dt);
    stepSpring(hoverYSpring, targetHoverDir.y, 9.5, 1.0, dt);
    stepSpring(hoverZSpring, targetHoverDir.z, 9.5, 1.0, dt);
    const hLen = Math.hypot(hoverXSpring.val, hoverYSpring.val, hoverZSpring.val) || 1;
    hoverDirVec[0] = hoverXSpring.val / hLen;
    hoverDirVec[1] = hoverYSpring.val / hLen;
    hoverDirVec[2] = hoverZSpring.val / hLen;

    if (!contextLost) {
      const parallaxRad = 3.6 * RAD;
      const scanning = diagnostic && !reducedMotion;
      frameState.scanX = scanning ? Math.cos(sweep) : 0;
      frameState.scanY = scanning ? -Math.sin(sweep) : 0;
      frameState.yaw = yaw + frameState.scanY * 0.024 + parallaxXSpring.val * parallaxRad * 0.45;
      frameState.pitch = pitchSpring.val + parallaxYSpring.val * parallaxRad;
      frameState.roll = BASE_ROLL - parallaxXSpring.val * parallaxRad * 0.35;
      frameState.zoom = zoomSpring.val + stateZoomSpring.val;
      frameState.parallaxX = parallaxXSpring.val;
      frameState.parallaxY = parallaxYSpring.val;
      frameState.hoverStrength = clamp(hoverStrengthSpring.val, 0, 1);
      frameState.time = elapsedTime;
      frameState.cinematic = cinematic;
      frameState.intro = clamp(introElapsed / activeIntroDuration);
      frameState.motionAmp = reducedMotion ? 0.0 : clamp(motionAmpSpring.val, 0, 1);
      frameState.brightness = brightnessSpring.val * mix(1, 0.72, frameState.dockWeight);
      frameState.coronaBoost = coronaSpring.val + (scanning ? 0.42 : 0) + 0.38 * frameState.dockWeight;
      frameState.speakWeight = reducedMotion ? 0.0 : clamp(speakSpring.val, 0, 1);
      frameState.listenWeight = reducedMotion ? 0.0 : clamp(listenSpring.val, 0, 1);
      frameState.thinkWeight = reducedMotion ? 0.0 : clamp(thinkSpring.val, scanning ? 0.72 : 0, 1);
      frameState.wakeProgress = wakeProgress;
      frameState.wakeEnvelope = wakeEnvelope;

      renderFn(frameState);
      if (Math.abs(frameState.zoom - lastNotifiedZoom) > 0.0005) {
        lastNotifiedZoom = frameState.zoom;
        options?.onZoomFrame?.(lastNotifiedZoom);
        if (destroyed) return;
      }
    }

    publishMetrics();
    scheduleNext();
  }

  scheduleNext();

  return {
    setState(next: AssistantState) {
      assistantState = next;
    },
    setDocked(docked: boolean) {
      dockedBoost = docked ? 1.85 : 1.0;
    },
    beginDockTransition(docked: boolean, durationMs = 460) {
      dockedBoost = docked ? 1.85 : 1.0;
      if (!destroyed && !contextLost) renderFn(frameState);
      flightUntilMs = performance.now() + Math.max(0, durationMs);
    },
    triggerWakeRipple,
    getZoom: () => zoomSpring.val + stateZoomSpring.val,
    setDiagnosticScan(active, sweepAngleRad = 0) {
      diagnostic = active;
      sweep = sweepAngleRad;
    },
    playCinematicBoot(durationMs = 2600) {
      if (destroyed) return;
      finishBoot();
      if (reducedMotion || !Number.isFinite(durationMs) || durationMs <= 0) return;
      cinematic = ripplePending = true;
      activeIntroDuration = durationMs / 1000;
      introElapsed = 0;
      zoomSpring.val = 0.36;
      yawMomentum = 1.85;
      coronaSpring.val = 2.4;
    },
    playBootHandoff() {
      if (reducedMotion) return;
      cinematic = ripplePending = false;
      activeIntroDuration = INTRO_DURATION;
      zoomSpring.val = 0.72;
      zoomSpring.vel = 0;
      targetZoom = 1.0;
      introElapsed = 0.22 * INTRO_DURATION;
      wakeStartMs = performance.now() + 140;
      yawMomentum = 0.42;
    },
    resetView() {
      targetZoom = 1.0;
      targetPitch = BASE_PITCH;
      yawMomentum = 0;
    },
    getMetrics: publishMetrics,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', endPointer);
      canvas.removeEventListener('pointercancel', endPointer);
      canvas.removeEventListener('lostpointercapture', endPointer);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('dblclick', onDblClick);
      cleanupRenderer?.();
    }
  };
}
