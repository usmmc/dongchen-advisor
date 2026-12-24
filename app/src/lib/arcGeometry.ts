/**
 * 东辰 · 环绕地球仪四向圆弧 + 半屏巨球贴边展开几何计算引擎
 *
 * 居中态：以地球仪球心 (cx, cy) 与视觉半径 R 为锚点，计算上下左右四段圆弧。
 * 半屏展开态：点击某一侧选项后，2.5D 地球仪迅速放大并贴靠被点击按钮一侧边缘，
 * 仅露出饱满半圆占满整个半边，按钮沿露出半球表面排布，其余全部文字淡出，
 * 剩余一整块空白区域无缝展开无框纯文字神经网络分支侧边栏。
 */

export type DockSide = 'left' | 'right';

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

  // 半屏贴边巨球：垂直方向占满整屏高度，水平露出半个饱满球体占据约 34%–40% 屏幕宽度
  const dockGiantRadius = Math.round(
    clamp(Math.min(h * 0.54, w * 0.38), 275, 620)
  );
  const dockScale = Number(((dockGiantRadius / 0.39) / stageSize).toFixed(4));
  // 球心精准贴于视口左/右边缘，只露出饱满半边球体
  const dockLeftCx = Math.round(dockGiantRadius * 0.02);
  const dockRightCx = Math.round(w - dockGiantRadius * 0.02);
  const dockExposedWidth = Math.round(dockGiantRadius * 1.02);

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

/**
 * 半屏巨球贴边态：计算按钮浮于「露出的那半边球体表面」上的弧形坐标。
 * - side === 'left'：球体贴左边缘，露出右半球，按钮沿 52° → 128° 分布于球面内侧（半径 ~0.64R）；
 * - side === 'right'：球体贴右边缘，露出左半球，按钮沿 308° → 232° 分布于球面内侧（半径 ~0.64R）。
 */
export function distributeHalfGlobeOptions(
  side: DockSide,
  dockCx: number,
  cy: number,
  giantRadius: number,
  count: number
): ArcPlacement[] {
  if (count <= 0) return [];
  const surfaceRadius = giantRadius * 0.63;
  const spanDeg = Math.min(82, Math.max(44, (count - 1) * 22));
  const startDeg = side === 'left' ? 90 - spanDeg * 0.5 : 270 + spanDeg * 0.5;
  const endDeg = side === 'left' ? 90 + spanDeg * 0.5 : 270 - spanDeg * 0.5;

  return Array.from({ length: count }, (_, idx) => {
    const ratio = count === 1 ? 0.5 : idx / (count - 1);
    const deg = startDeg + (endDeg - startDeg) * ratio;
    const pt = polarPoint(dockCx, cy, surfaceRadius, deg);
    const angleDeg =
      side === 'left'
        ? clamp((deg - 90) * 0.08, -4, 4)
        : clamp((270 - deg) * 0.08, -4, 4);
    return { x: pt.x, y: pt.y, angleDeg };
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
