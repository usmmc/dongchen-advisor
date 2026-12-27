/**
 * 东辰 · 环绕地球仪四向圆弧 + 半屏巨球贴边展开几何计算引擎
 *
 * 居中态：以地球仪球心 (cx, cy) 与视觉半径 R 为锚点，计算上下左右四段圆弧。
 * 半屏展开态：点击某一侧选项后，2.5D 地球仪迅速放大并贴靠被点击按钮一侧边缘，
 * 仅露出饱满半圆占满整个半边，按钮沿露出半球表面排布，其余全部文字淡出，
 * 剩余一整块空白区域无缝展开无框纯文字神经网络分支侧边栏。
 */

export type DockSide = 'left' | 'right' | 'top' | 'bottom';

export interface ArcLayoutMetrics {
  width: number;
  height: number;
  /** 居中态地球仪视觉中心 X / Y */
  cx: number;
  cy: number;
  /** 居中态 GlobeCore 容器边长（px） */
  stageSize: number;
  /** 居中态渲染球体真实视觉半径（0.39 * stageSize） */
  globeRadius: number;

  /** 半屏贴边态：放大后球体真实视觉半径（约占满整侧垂直高度） */
  dockGiantRadius: number;
  /** 半屏贴边态：相对居中 stageSize 的 CSS 缩放倍率 */
  dockScale: number;
  /** 半屏贴边态：左贴边 / 右贴边时的球心 X 坐标（仅露出一半饱满球体） */
  dockLeftCx: number;
  dockRightCx: number;
  /** 半屏贴边态：露出半球在屏幕内占据的水平宽度（px） */
  dockExposedWidth: number;
  neuralCorridorWidth: number;
  workspaceLeftLeftDock: number;
  workspaceRightLeftDock: number;
  workspaceLeftRightDock: number;
  workspaceRightRightDock: number;
  dockHorizonRadius: number;
  dockHorizonScale: number;
  dockExposedHeight: number;
  dockTopCy: number;
  dockBottomCy: number;
  neuralCorridorHeight: number;

  /** 上半弧：球体与抬头文字之间的发光银线隔离弧（与球体同心） */
  dividerRadius: number;
  dividerSpanDeg: number;

  /** 上半弧内圈（语音/重播/对话/记忆/设置等纯文字交互入口） */
  topNavCenterY: number;
  topNavRadius: number;
  topNavZenithY: number;

  /** 上半弧外圈（品牌、时钟、天气、CPU/内存/网络、后端状态） */
  topTelCenterY: number;
  topTelRadius: number;
  topTelZenithY: number;

  /** 左半弧（快捷模块与视角复位，沿球体左缘对称分布） */
  leftOrbitRadius: number;
  leftGuideRadius: number;

  /** 右半弧（对话与行动记录区域及弧线参数） */
  rightOrbitRadius: number;
  rightTop: number;
  rightBottom: number;
  rightMaxItemWidth: number;
  rightHeaderTop: number;
  rightHeaderLeft: number;

  /** 下半弧（球底状态微弧、字幕、快捷文字弧、输入弧） */
  bottomDividerRadius: number;
  bottomStateY: number;
  subtitleTop: number;
  subtitleMaxWidth: number;
  quickArcBottomY: number;
  quickArcRadius: number;
  inputArcBottomY: number;
  inputArcRadius: number;
  inputWidth: number;

  /** 是否处于紧凑桌面窗口（如 1024×700） */
  compact: boolean;
}

const clamp = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, val));

export function computeArcLayout(width: number, height: number): ArcLayoutMetrics {
  const w = Math.max(820, width);
  const h = Math.max(600, height);
  const compact = w <= 1180 || h <= 760;

  const cx = Math.round(w * 0.5);
  const cy = Math.round(h * 0.495);

  // 居中态地球仪主体
  const stageSize = Math.round(
    clamp(Math.min(w * 0.43, h * 0.535), 310, 586)
  );
  const globeRadius = stageSize * 0.39;

  const dockGiantRadius = Math.round(clamp(Math.min(h * 0.54, w * 0.34), 260, 560));
  const dockScale = Number(((dockGiantRadius / 0.39) / stageSize).toFixed(4));
  const dockExposedWidth = Math.round(dockGiantRadius * (compact ? 0.66 : 0.72));
  const dockLeftCx = Math.round(dockExposedWidth - dockGiantRadius);
  const dockRightCx = Math.round(w - dockLeftCx);
  const neuralCorridorWidth = compact ? 74 : 98;
  const outerMargin = compact ? 28 : 48;
  const innerClearance = dockExposedWidth + neuralCorridorWidth;
  const dockHorizonRadius = Math.round(clamp(Math.min(w * 0.54, h * 0.68), 380, 760));
  const dockHorizonScale = Number(((dockHorizonRadius / 0.39) / stageSize).toFixed(4));
  const dockExposedHeight = Math.round(clamp(h * (compact ? 0.25 : 0.27), 162, 248));
  const dockTopCy = Math.round(dockExposedHeight - dockHorizonRadius);
  const dockBottomCy = Math.round(h - dockExposedHeight + dockHorizonRadius);
  const neuralCorridorHeight = compact ? 58 : 74;

  // 1. 发光银线与星标隔离装饰（与地球仪同心，紧贴球体上方外缘）
  const dividerGap = clamp(globeRadius * 0.145, 20, 34);
  const dividerRadius = Math.round(globeRadius + dividerGap);
  const dividerSpanDeg = compact ? 48 : 52;
  const dividerZenithY = cy - dividerRadius;

  // 2. 上半弧内圈（未悬浮时缩近球体，悬浮时沿法线向外绽放放大）
  const navClearance = clamp(h * 0.044, 30, 44);
  const topNavZenithY = Math.round(Math.max(58, dividerZenithY - navClearance));
  const topNavRadius = Math.round(clamp(w * 0.34, 340, 640));
  const topNavCenterY = topNavZenithY + topNavRadius;

  // 3. 上半弧外圈（品牌、时钟、天气、遥测、后端状态）
  const telClearance = clamp(h * 0.058, 38, 56);
  const topTelZenithY = Math.round(Math.max(20, topNavZenithY - telClearance));
  const topTelRadius = Math.round(clamp(w * 0.52, 520, 980));
  const topTelCenterY = topTelZenithY + topTelRadius;

  // 4. 左右半弧（完全对称的轨道半径）
  const sideGap = clamp(w * 0.025, 24, 48);
  const leftOrbitRadius = Math.round(globeRadius + sideGap);
  const leftGuideRadius = leftOrbitRadius - 10;

  const rightOrbitRadius = leftOrbitRadius;
  const rightHeaderTop = Math.round(
    Math.max(
      topNavZenithY + (compact ? 84 : 108),
      cy - globeRadius * (compact ? 0.88 : 0.94)
    )
  );
  const rightTop = rightHeaderTop + (compact ? 26 : 30);
  const rightBottom = Math.round(
    Math.min(
      h - (compact ? 156 : 196),
      cy + globeRadius * (compact ? 0.98 : 1.04)
    )
  );

  // 计算赤道最外凸处到窗口右缘的可用宽度，保证悬浮外展时依然 0 溢出
  const rightMargin = compact ? 18 : 30;
  const maxRightSpan = Math.max(206, w - (cx + rightOrbitRadius) - rightMargin);
  const rightMaxItemWidth = Math.round(clamp(maxRightSpan, 214, 372));

  const headerDy = clamp(rightHeaderTop + 10 - cy, -rightOrbitRadius * 0.86, 0);
  const headerArcDx = Math.sqrt(
    Math.max(0, rightOrbitRadius * rightOrbitRadius - headerDy * headerDy)
  );
  const rightHeaderLeft = Math.round(
    Math.min(w - rightMargin - 178, cx + headerArcDx + 4)
  );

  // 5. 下半弧（球底状态微弧 → 实时字幕 → 快捷文字弧 → 底部输入弧）
  const bottomDividerGap = clamp(globeRadius * 0.115, 16, 28);
  const bottomDividerRadius = Math.round(globeRadius + bottomDividerGap);
  const bottomStateY = Math.round(cy + bottomDividerRadius + (compact ? 8 : 12));
  const subtitleTop = Math.round(bottomStateY + (compact ? 22 : 28));
  const subtitleMaxWidth = Math.round(clamp(w * 0.50, 400, 600));

  const quickArcBottomY = Math.round(
    clamp(h - (compact ? 96 : 140), subtitleTop + (compact ? 50 : 62), h - 86)
  );
  const quickArcRadius = Math.round(clamp(w * 0.68, 640, 1240));

  const inputArcBottomY = Math.round(h - (compact ? 38 : 62));
  const inputArcRadius = Math.round(clamp(w * 0.90, 840, 1640));
  const inputWidth = Math.round(clamp(w * 0.30, 270, 460));

  return {
    width: w,
    height: h,
    cx,
    cy,
    stageSize,
    globeRadius,
    dockGiantRadius,
    dockScale,
    dockLeftCx,
    dockRightCx,
    dockExposedWidth,
    neuralCorridorWidth,
    workspaceLeftLeftDock: innerClearance,
    workspaceRightLeftDock: outerMargin,
    workspaceLeftRightDock: outerMargin,
    workspaceRightRightDock: innerClearance,
    dockHorizonRadius,
    dockHorizonScale,
    dockExposedHeight,
    dockTopCy,
    dockBottomCy,
    neuralCorridorHeight,
    dividerRadius,
    dividerSpanDeg,
    topNavCenterY,
    topNavRadius,
    topNavZenithY,
    topTelCenterY,
    topTelRadius,
    topTelZenithY,
    leftOrbitRadius,
    leftGuideRadius,
    rightOrbitRadius,
    rightTop,
    rightBottom,
    rightMaxItemWidth,
    rightHeaderTop,
    rightHeaderLeft,
    bottomDividerRadius,
    bottomStateY,
    subtitleTop,
    subtitleMaxWidth,
    quickArcBottomY,
    quickArcRadius,
    inputArcBottomY,
    inputArcRadius,
    inputWidth,
    compact
  };
}

export interface DockPose {
  side: DockSide;
  cx: number;
  cy: number;
  radius: number;
  scale: number;
  workspace: { left: number; right: number; top: number; bottom: number };
  corridorAxis: number;
}

export const GLOBE_TILE_OUTER_RATIO = 1.032;

export interface RimOverlayRect {
  left: number;
  top: number;
  width: number;
  height: number;
  transform: string;
}

/** The 768px orbital halo has its crest 324px from the image center. */
export function getCenteredHaloRect(layout: ArcLayoutMetrics): RimOverlayRect {
  const size = layout.globeRadius * 1.115 * (768 / 324);
  return {
    left: layout.cx - size / 2,
    top: layout.cy - size / 2,
    width: size,
    height: size,
    transform: 'none'
  };
}

/**
 * Centered halo bounds in GlobeCore's unscaled stage coordinate space.
 * Place this rect at the stage origin so it inherits the exact globe transform.
 */
export function getStageLocalHaloRect(stageSize: number): RimOverlayRect {
  const radius = stageSize * 0.39;
  const size = radius * 1.115 * (768 / 324);
  return {
    left: (stageSize - size) / 2,
    top: (stageSize - size) / 2,
    width: size,
    height: size,
    transform: 'none'
  };
}

/** Both rims have a 640px crest radius. Mirrors use the default center transform origin. */
export function getDockedRimRect({ side, cx, cy, radius }: DockPose): RimOverlayRect {
  const extent = radius * 1.028 * (768 / 640);
  if (side === 'left' || side === 'right') {
    return {
      left: side === 'left' ? cx : cx - extent,
      top: cy - extent,
      width: extent,
      height: 2 * extent,
      transform: side === 'left' ? 'none' : 'scaleX(-1)'
    };
  }
  return {
    left: cx - extent,
    top: side === 'top' ? cy : cy - extent,
    width: 2 * extent,
    height: extent,
    transform: side === 'top' ? 'scaleY(-1)' : 'none'
  };
}

/** Docked rim bounds centered on the local GlobeCore stage. */
export function getStageLocalDockedRimRect(stageSize: number, side: DockSide): RimOverlayRect {
  const center = stageSize / 2;
  const radius = stageSize * 0.39;
  const extent = radius * 1.028 * (768 / 640);
  if (side === 'left' || side === 'right') {
    return {
      left: side === 'left' ? center : center - extent,
      top: center - extent,
      width: extent,
      height: 2 * extent,
      transform: side === 'left' ? 'none' : 'scaleX(-1)'
    };
  }
  return {
    left: center - extent,
    top: side === 'top' ? center : center - extent,
    width: 2 * extent,
    height: extent,
    transform: side === 'top' ? 'scaleY(-1)' : 'none'
  };
}

export interface StageLocalLowerArcSpec {
  size: number;
  cx: number;
  cy: number;
  radius: number;
  path: string;
}

/** Lower state arc in a generously padded, stage-local SVG box. */
export function getStageLocalLowerArcSpec(stageSize: number): StageLocalLowerArcSpec {
  const globeRadius = stageSize * 0.39;
  const radius = globeRadius + clamp(globeRadius * 0.115, 16, 28);
  const glowClearance = 36;
  const size = Math.ceil((radius + glowClearance) * 2);
  const cx = size / 2;
  const cy = size / 2;
  return { size, cx, cy, radius, path: describePolarArc(cx, cy, radius, 148, 212) };
}

export function getDockPose(layout: ArcLayoutMetrics, side: DockSide): DockPose {
  const { width: w, height: h, compact } = layout;
  if (side === 'left') return {
    side, cx: layout.dockLeftCx, cy: layout.cy, radius: layout.dockGiantRadius, scale: layout.dockScale,
    workspace: { left: layout.workspaceLeftLeftDock, right: layout.workspaceRightLeftDock, top: 26, bottom: 24 },
    corridorAxis: layout.dockExposedWidth + layout.neuralCorridorWidth * 0.46
  };
  if (side === 'right') return {
    side, cx: layout.dockRightCx, cy: layout.cy, radius: layout.dockGiantRadius, scale: layout.dockScale,
    workspace: { left: layout.workspaceLeftRightDock, right: layout.workspaceRightRightDock, top: 26, bottom: 24 },
    corridorAxis: w - layout.dockExposedWidth - layout.neuralCorridorWidth * 0.46
  };
  const horizInset = Math.max(compact ? 36 : 64, Math.round((w - 940) * 0.5));
  const common = { cx: layout.cx, radius: layout.dockHorizonRadius, scale: layout.dockHorizonScale };
  if (side === 'bottom') return {
    side, ...common, cy: layout.dockBottomCy,
    workspace: { left: horizInset, right: horizInset, top: compact ? 20 : 28, bottom: layout.dockExposedHeight + layout.neuralCorridorHeight },
    corridorAxis: h - layout.dockExposedHeight - layout.neuralCorridorHeight * 0.48
  };
  return {
    side, ...common, cy: layout.dockTopCy,
    workspace: { left: horizInset, right: horizInset, top: layout.dockExposedHeight + layout.neuralCorridorHeight, bottom: compact ? 20 : 28 },
    corridorAxis: layout.dockExposedHeight + layout.neuralCorridorHeight * 0.48
  };
}

export interface ArcPlacement {
  x: number;
  y: number;
  angleDeg: number;
}

/**
 * 计算上半弧（∩ 形）各元素沿弧长均匀分布的精确位置与切线旋转角。
 */
export function distributeUpperArc(
  cx: number,
  arcCenterY: number,
  radius: number,
  widths: number[],
  gap: number,
  maxTiltDeg = 28
): ArcPlacement[] {
  if (widths.length === 0) return [];
  const totalLen =
    widths.reduce((acc, item) => acc + item, 0) + Math.max(0, widths.length - 1) * gap;
  const maxRad = (maxTiltDeg * Math.PI) / 180;
  const effectiveRadius = Math.max(radius, (totalLen * 0.5) / Math.max(0.18, maxRad));
  const zenithY = arcCenterY - radius;
  const effectiveCenterY = zenithY + effectiveRadius;

  let cursor = -totalLen / 2;
  return widths.map((w) => {
    const centerS = cursor + w / 2;
    cursor += w + gap;
    const rad = centerS / effectiveRadius;
    const x = cx + effectiveRadius * Math.sin(rad);
    const y = effectiveCenterY - effectiveRadius * Math.cos(rad);
    const angleDeg = clamp((rad * 180) / Math.PI, -maxTiltDeg, maxTiltDeg);
    return { x, y, angleDeg };
  });
}

/**
 * 计算下半弧（∪ 形）各元素沿弧长分布的精确位置与切线旋转角。
 */
export function distributeLowerArc(
  cx: number,
  arcBottomY: number,
  radius: number,
  widths: number[],
  gap: number,
  maxTiltDeg = 16
): ArcPlacement[] {
  if (widths.length === 0) return [];
  const totalLen =
    widths.reduce((acc, item) => acc + item, 0) + Math.max(0, widths.length - 1) * gap;
  const maxRad = (maxTiltDeg * Math.PI) / 180;
  const effectiveRadius = Math.max(radius, (totalLen * 0.5) / Math.max(0.14, maxRad));
  const effectiveCenterY = arcBottomY - effectiveRadius;

  let cursor = -totalLen / 2;
  return widths.map((w) => {
    const centerS = cursor + w / 2;
    cursor += w + gap;
    const rad = centerS / effectiveRadius;
    const x = cx + effectiveRadius * Math.sin(rad);
    const y = effectiveCenterY + effectiveRadius * Math.cos(rad);
    const angleDeg = clamp(-(rad * 180) / Math.PI, -maxTiltDeg, maxTiltDeg);
    return { x, y, angleDeg };
  });
}

/**
 * 计算左半弧（围绕 9 点钟 270° 对称分布，自上而下排列）各元素的极坐标落点。
 */
export function distributeLeftArc(
  cx: number,
  cy: number,
  orbitRadius: number,
  count: number,
  spanDeg = 64
): ArcPlacement[] {
  if (count <= 0) return [];
  const startDeg = 270 + spanDeg * 0.5;
  const endDeg = 270 - spanDeg * 0.5;
  return Array.from({ length: count }, (_, idx) => {
    const ratio = count === 1 ? 0.5 : idx / (count - 1);
    const deg = startDeg + (endDeg - startDeg) * ratio;
    const rad = ((deg - 90) * Math.PI) / 180;
    const x = cx + orbitRadius * Math.cos(rad);
    const y = cy + orbitRadius * Math.sin(rad);
    const angleDeg = clamp((270 - deg) * 0.14, -5.5, 5.5);
    return { x, y, angleDeg };
  });
}

export interface DockedOptionPlacement extends ArcPlacement {
  rimX: number;
  rimY: number;
  nx: number;
  ny: number;
}

export function distributeHalfGlobeOptions(
  side: DockSide,
  dockCx: number,
  cy: number,
  giantRadius: number,
  count: number,
  viewportW?: number,
  viewportH?: number
): DockedOptionPlacement[] {
  if (count <= 0 || giantRadius <= 0) return [];
  if (side === 'top' || side === 'bottom') {
    const bottom = side === 'bottom';
    const w = viewportW ?? Math.max(820, dockCx * 2);
    const h = viewportH ?? Math.max(600, bottom ? cy : 2 * Math.abs(cy));
    const orbit = giantRadius * 0.915;
    const margin = 64;
    const limitX = Math.asin(clamp((w / 2 - margin) / orbit, 0, 1));
    const minCos = clamp((bottom ? cy - (h - 42) : 42 - cy) / orbit, 0, 0.995);
    const limitY = Math.acos(minCos);
    const limit = Math.min(limitX, limitY, 0.72);
    return Array.from({ length: count }, (_, i) => {
      const angle = count === 1 ? 0 : limit * (2 * i / (count - 1) - 1);
      const nx = Math.sin(angle), ny = (bottom ? -1 : 1) * Math.cos(angle);
      return { x: dockCx + nx * orbit, y: cy + ny * orbit, angleDeg: 0, nx, ny,
        rimX: dockCx + nx * giantRadius * 1.012, rimY: cy + ny * giantRadius * 1.012 };
    });
  }
  const dir = side === 'left' ? 1 : -1;
  const orbit = giantRadius * 0.9;
  // Invert rounded layout coordinates conservatively: the five arguments omit w and h.
  const h = (cy - 0.5) / 0.495;
  const possiblyCompact = h <= 760 || giantRadius <= Math.round(1180 * 0.34);
  const inset = giantRadius - Math.round(giantRadius * (possiblyCompact ? 0.66 : 0.72));
  // Leave a subpixel guard against sin/acos roundoff at exact viewport limits.
  const guard = 0.01;
  const xLimit = Math.acos(clamp((44 + guard + inset) / orbit, 0, 1));
  const dy = Math.min(h * 0.36, cy - 88, h - cy - 88) - guard;
  const limit = Math.min(xLimit, Math.asin(clamp(dy / orbit, 0, 1)));
  return Array.from({ length: count }, (_, i) => {
    const angle = count === 1 ? 0 : limit * (2 * i / (count - 1) - 1);
    const nx = dir * Math.cos(angle);
    const ny = Math.sin(angle);
    return {
      x: dockCx + nx * orbit, y: cy + ny * orbit, angleDeg: 0, nx, ny,
      rimX: dockCx + nx * giantRadius * 1.015,
      rimY: cy + ny * giantRadius * 1.015
    };
  });
}

/**
 * 给定视口 Y 坐标，计算右半弧上对应的 X 坐标（沿球体右弧向外鼓出、上下收拢）。
 */
export function computeRightArcX(
  cx: number,
  cy: number,
  orbitRadius: number,
  itemViewportY: number
): number {
  const maxDy = orbitRadius * 0.86;
  const dy = clamp(itemViewportY - cy, -maxDy, maxDy);
  const dx = Math.sqrt(Math.max(0, orbitRadius * orbitRadius - dy * dy));
  return cx + dx;
}

/**
 * 给定极坐标角度（0° = 12 点钟，顺时针为正），返回圆上精确坐标。
 */
export function polarPoint(
  cx: number,
  cy: number,
  radius: number,
  deg: number
): { x: number; y: number } {
  const rad = ((deg - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(rad),
    y: cy + radius * Math.sin(rad)
  };
}

/**
 * 生成以 (cx, cy) 为圆心的 SVG 圆弧路径（角度定义：0° 为正上方 12 点钟，顺时针为正）。
 */
export function describePolarArc(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number
): string {
  const start = polarPoint(cx, cy, radius, startDeg);
  const end = polarPoint(cx, cy, radius, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg >= startDeg ? 1 : 0;
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${largeArc} ${sweep} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

export interface ZoomCoupledOrbit {
  liveZoom: number;
  effectiveGlobeRadius: number;
  haloScale: number;
  haloOpacity: number;
  topShiftY: number;
  bottomShiftY: number;
  leftShiftX: number;
  textMicroScale: number;
  rightSafeRadius: number;
}

export function computeZoomCoupledOrbit(layout: ArcLayoutMetrics, liveZoom: number): ZoomCoupledOrbit {
  const z = clamp(liveZoom, 0.78, 1.38);
  const effectiveGlobeRadius = layout.globeRadius * z;
  const delta = layout.globeRadius * (z - 1);
  return {
    liveZoom: z, effectiveGlobeRadius, haloScale: z,
    haloOpacity: clamp(0.86 + (z - 1) * 0.22, 0.72, 0.98),
    topShiftY: Math.max(14 - layout.topTelZenithY, delta > 0 ? -delta * 0.92 : Math.min(24, -delta * 0.68)),
    bottomShiftY: Math.min(layout.height - 26 - layout.inputArcBottomY, delta * 0.82),
    leftShiftX: Math.max(layout.leftOrbitRadius + 88 - layout.cx, -delta * 0.98),
    textMicroScale: clamp(1 + (z - 1) * 0.22, 0.94, 1.07),
    rightSafeRadius: Math.max(layout.rightOrbitRadius, effectiveGlobeRadius * 1.175 + 22)
  };
}

export interface RightEntryGeometry {
  leftX: number;
  maxWidth: number;
  edgeOpacity: number;
}

function rightEnvelope(layout: ArcLayoutMetrics, zoom: number, top: number, bottom: number,
  padding: number, allowInset: boolean) {
  const { effectiveGlobeRadius: radius, rightSafeRadius: safeR } = computeZoomCoupledOrbit(layout, zoom);
  // The widest chord in the entire row is the one nearest the equator.
  const dy = clamp(layout.cy, Math.min(top, bottom), Math.max(top, bottom)) - layout.cy;
  const arcDx = Math.sqrt(Math.max(0, safeR * safeR - dy * dy));
  const floorDx = Math.max(radius * 0.56, layout.globeRadius * 0.52);
  const edge = layout.width - padding;
  const minWidth = layout.compact ? 172 : 204;
  // Round outward at the circle: nearest-pixel rounding can cut into the halo.
  let leftX = Math.max(Math.round(layout.cx + floorDx), Math.ceil(layout.cx + arcDx));
  if (allowInset && edge - leftX < minWidth) {
    leftX = Math.min(leftX, Math.ceil(Math.max(layout.cx + radius * 1.07, edge - minWidth)));
  }
  const available = edge - leftX;
  // Preserve the viewport even when the 150px minimum is physically impossible.
  const hoverLimit = Math.floor((available - 7) / 1.032);
  const maxWidth = Math.max(0, Math.min(hoverLimit, layout.rightMaxItemWidth, Math.max(150, available - 10)));
  return { leftX, maxWidth };
}

export function computeRightEntryGeometry(layout: ArcLayoutMetrics, liveZoom: number,
  entryTopY: number, entryBottomY: number, rightPadding = 22): RightEntryGeometry {
  const centerY = (entryTopY + entryBottomY) * 0.5;
  const rel = Math.abs(centerY - layout.cy) / Math.max(1, (layout.rightBottom - layout.rightTop) * 0.55);
  return {
    ...rightEnvelope(layout, liveZoom, entryTopY, entryBottomY, rightPadding, true),
    edgeOpacity: clamp(1.08 - Math.max(0, rel - 0.72) * 0.7, 0.55, 1)
  };
}

export function computeRightHeaderPlacement(layout: ArcLayoutMetrics, liveZoom: number, rightPadding = 22) {
  const top = layout.rightHeaderTop;
  const { leftX, maxWidth } = rightEnvelope(layout, liveZoom, top, layout.rightTop, rightPadding, false);
  return { left: leftX, top, maxWidth };
}

export interface LeftSubtitleGeometry {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  opacity: number;
}

/**
 * Keeps subtitle text in the clear left corridor, moving it beneath the left
 * orbital controls when the zoomed nav track leaves too little horizontal room.
 */
export function computeLeftSubtitleGeometry(
  layout: ArcLayoutMetrics,
  liveZoom: number
): LeftSubtitleGeometry {
  const left = layout.compact ? 22 : 34;
  const { effectiveGlobeRadius, leftShiftX } = computeZoomCoupledOrbit(layout, liveZoom);
  const navAnchorX = layout.cx - layout.leftOrbitRadius + leftShiftX;
  const navRightLimit = navAnchorX - 82 - 26;
  const globeRightLimit = layout.cx - effectiveGlobeRadius * 1.18 - 18;
  const rightLimit = Math.min(navRightLimit, globeRightLimit);
  const maxWidth = layout.compact ? 270 : 340;
  const availableWidth = rightLimit - left;
  const normalWidth = clamp(Math.floor(availableWidth), 184, maxWidth);
  const spanDeg = layout.compact ? 58 : 66;
  const navBottom = layout.cy + layout.leftOrbitRadius * Math.sin((spanDeg * Math.PI) / 360) + 44;
  const firstSafeTop = layout.topNavZenithY + 55;
  const lastSafeTop = layout.quickArcBottomY - 25;
  const needsLowerPlacement = availableWidth < 210;
  const preferredTop = needsLowerPlacement
    ? Math.max(layout.cy - 20, navBottom + 12)
    : layout.cy - 20;
  const top = clamp(preferredTop, firstSafeTop, Math.max(firstSafeTop, lastSafeTop));
  let width = normalWidth;

  if (needsLowerPlacement) {
    // Below the nav band, its horizontal footprint no longer constrains the text.
    // Keep the fallback inside the zoomed globe halo boundary.
    const fallbackClearWidth = Math.max(210, Math.floor(globeRightLimit - left));
    width = Math.min(maxWidth, fallbackClearWidth);
    width = Math.max(210, width);
  }

  return {
    left,
    top,
    width,
    maxHeight: Math.max(0, Math.floor(lastSafeTop - top)),
    opacity: 1
  };
}

export interface CommandDockGeometry {
  nodeCx: number;
  nodeCy: number;
  nodeSize: number;
  barCx: number;
  barBottomY: number;
  barWidth: number;
  barHeight: number;
}

export function computeCommandDockGeometry(layout: ArcLayoutMetrics, liveZoom: number): CommandDockGeometry {
  const { cx, height, compact, quickArcBottomY, inputArcBottomY } = layout;
  const { bottomShiftY } = computeZoomCoupledOrbit(layout, liveZoom);
  const nodeSize = compact ? 48 : 54;
  const barHeight = compact ? 46 : 50;
  return {
    nodeCx: cx,
    nodeCy: Math.round(clamp(
      inputArcBottomY + bottomShiftY,
      quickArcBottomY + nodeSize / 2 + 28,
      height - nodeSize / 2 - 12
    )),
    nodeSize,
    barCx: cx,
    barBottomY: Math.round(clamp(
      height - (compact ? 26 : 38),
      quickArcBottomY + barHeight / 2 + 28,
      height - barHeight / 2 - 12
    )),
    barWidth: Math.round(clamp(layout.width * 0.44, 380, 620)),
    barHeight
  };
}
