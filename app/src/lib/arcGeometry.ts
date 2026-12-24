/**
 * 东辰 · 环绕地球仪圆弧布局几何计算引擎
 *
 * 以地球仪球心 (cx, cy) 与视觉半径 R 为唯一几何锚点，实时计算：
 * - 上半弧（遥测外弧 + 导航内弧 + 发光银线与星标隔离装饰）
 * - 右半弧（沿球体右缘错落的对话与行动记录轨道）
 * - 下半弧（状态微弧 + 浮动字幕 + 向上承托的快捷胶囊弧 + 输入弧组）
 * - 左半边完全留空（0 元素占位）
 *
 * 目标窗口 1024×700 与 1920×1080（及中间任意桌面尺寸）均保证零溢出、零遮挡。
 */

export interface ArcLayoutMetrics {
  width: number;
  height: number;
  /** 地球仪视觉中心 X / Y */
  cx: number;
  cy: number;
  /** GlobeCore 容器边长（px） */
  stageSize: number;
  /** 渲染球体真实视觉半径（globeEngine baseScale = 0.78 * minDim → 半径 = 0.39 * stageSize） */
  globeRadius: number;

  /** 上半弧：球体与抬头文字之间的发光银线隔离弧（与球体同心） */
  dividerRadius: number;
  dividerSpanDeg: number;

  /** 上半弧内圈（功能/记忆/设置等交互入口） */
  topNavCenterY: number;
  topNavRadius: number;
  topNavZenithY: number;

  /** 上半弧外圈（品牌、时钟、天气、CPU/内存/网络、后端状态） */
  topTelCenterY: number;
  topTelRadius: number;
  topTelZenithY: number;

  /** 右半弧（对话与行动记录区域及弧线参数） */
  rightOrbitRadius: number;
  rightTop: number;
  rightBottom: number;
  rightMaxItemWidth: number;
  rightHeaderTop: number;
  rightHeaderLeft: number;

  /** 下半弧（球底状态微弧、字幕、快捷胶囊弧、输入弧） */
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

  // 地球仪作为绝对居中主体，同时为上/下/右三段圆弧保留呼吸空间
  const stageSize = Math.round(
    clamp(Math.min(w * 0.43, h * 0.535), 310, 586)
  );
  const globeRadius = stageSize * 0.39;

  // 1. 发光银线与星标隔离装饰（与地球仪同心，悬于球体上方外缘）
  const dividerGap = clamp(globeRadius * 0.16, 22, 38);
  const dividerRadius = Math.round(globeRadius + dividerGap);
  const dividerSpanDeg = compact ? 48 : 50;
  const dividerZenithY = cy - dividerRadius;

  // 2. 上半弧内圈（交互入口：语音/重播/对话/功能/记忆/设置）
  const navClearance = clamp(h * 0.056, 36, 56);
  const topNavZenithY = Math.round(Math.max(58, dividerZenithY - navClearance));
  const topNavRadius = Math.round(clamp(w * 0.36, 360, 680));
  const topNavCenterY = topNavZenithY + topNavRadius;

  // 3. 上半弧外圈（品牌、时钟、天气、遥测、后端状态）
  const telClearance = clamp(h * 0.068, 44, 68);
  const topTelZenithY = Math.round(Math.max(22, topNavZenithY - telClearance));
  const topTelRadius = Math.round(clamp(w * 0.54, 540, 1020));
  const topTelCenterY = topTelZenithY + topTelRadius;

  // 4. 右半弧（对话与行动记录，条目水平保持可读、位置沿球体右弧对称错落，与上半弧保持充裕间距）
  const rightGap = clamp(w * 0.026, 26, 52);
  const rightOrbitRadius = Math.round(globeRadius + rightGap);
  const rightHeaderTop = Math.round(
    Math.max(
      topNavZenithY + (compact ? 86 : 112),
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

  // 计算赤道最外凸处到窗口右缘的可用宽度，保证 0 溢出
  const rightMargin = compact ? 16 : 28;
  const maxRightSpan = Math.max(210, w - (cx + rightOrbitRadius) - rightMargin);
  const rightMaxItemWidth = Math.round(clamp(maxRightSpan, 220, 380));

  const headerDy = clamp(rightHeaderTop + 10 - cy, -rightOrbitRadius * 0.86, 0);
  const headerArcDx = Math.sqrt(
    Math.max(0, rightOrbitRadius * rightOrbitRadius - headerDy * headerDy)
  );
  const rightHeaderLeft = Math.round(
    Math.min(w - rightMargin - 178, cx + headerArcDx + 4)
  );

  // 5. 下半弧（球底状态微弧 → 实时字幕 → 快捷胶囊弧 → 底部输入弧）
  const bottomDividerGap = clamp(globeRadius * 0.115, 16, 28);
  const bottomDividerRadius = Math.round(globeRadius + bottomDividerGap);
  const bottomStateY = Math.round(cy + bottomDividerRadius + (compact ? 8 : 12));
  const subtitleTop = Math.round(bottomStateY + (compact ? 22 : 28));
  const subtitleMaxWidth = Math.round(clamp(w * 0.52, 420, 620));

  const quickArcBottomY = Math.round(
    clamp(h - (compact ? 94 : 138), subtitleTop + (compact ? 52 : 66), h - 86)
  );
  const quickArcRadius = Math.round(clamp(w * 0.72, 680, 1320));

  const inputArcBottomY = Math.round(h - (compact ? 38 : 62));
  const inputArcRadius = Math.round(clamp(w * 0.92, 860, 1680));
  const inputWidth = Math.round(clamp(w * 0.30, 270, 460));

  return {
    width: w,
    height: h,
    cx,
    cy,
    stageSize,
    globeRadius,
    dividerRadius,
    dividerSpanDeg,
    topNavCenterY,
    topNavRadius,
    topNavZenithY,
    topTelCenterY,
    topTelRadius,
    topTelZenithY,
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
 * 计算上半弧（向下弯曲覆盖球顶，∩ 形）各元素沿弧长均匀分布的精确位置与切线旋转角。
 * 当总弧长在当前半径下超过最大视觉倾角时，自动放大有效半径以严格保持元素间距、杜绝重叠。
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
 * 计算下半弧（向上弯曲承托球底，∪ 形）各元素沿弧长分布的精确位置与切线旋转角。
 * 自动放大有效半径以保证元素之间永不重叠，同时限制最大倾角以保证阅读与输入舒适度。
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
    // ∪ 形曲线：左侧向右下微倾（正角），右侧向左下微倾（负角）
    const angleDeg = clamp(-(rad * 180) / Math.PI, -maxTiltDeg, maxTiltDeg);
    return { x, y, angleDeg };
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
 * 生成以 (cx, cy) 为圆心的 SVG 圆弧路径（角度定义：0° 为正上方 12 点钟，顺时针为正）。
 */
export function describePolarArc(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number
): string {
  const toPoint = (deg: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad)
    };
  };
  const start = toPoint(startDeg);
  const end = toPoint(endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg >= startDeg ? 1 : 0;
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 ${largeArc} ${sweep} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}
