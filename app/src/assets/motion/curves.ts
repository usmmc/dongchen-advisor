/**
 * 东辰 · 统一动效曲线、时长与物理弹簧规范
 * 供 CSS Token、React 过场组件、2.5D 地球仪方块动力学与唤醒涟漪共同引用。
 */

export const MOTION_CURVES = {
  /** Apple 标准缓动：面板、抽屉、提醒卡片入场与常规状态过渡 */
  standard: 'cubic-bezier(0.32, 0.72, 0, 1)',
  /** 克制退场缓动：提醒卡片退场、抽屉收起、旧简报层淡出 */
  exit: 'cubic-bezier(0.4, 0, 0.9, 1)',
  /** 空间浮现缓动：开机简报 → HUD 地球仪居中放大衔接 */
  emerge: 'cubic-bezier(0.22, 1, 0.36, 1)'
} as const;

export const MOTION_DURATIONS = {
  /** 按钮亮度差/微反馈 */
  microMs: 160,
  /** 字幕切换、焦点状态变化 */
  subtitleMs: 260,
  /** 抽屉滑入 / 提醒卡片入场 */
  panelEnterMs: 320,
  /** 抽屉滑出 / 提醒卡片退场 */
  panelExitMs: 220,
  /** 开机简报 → HUD 地球仪居中浮现过场 */
  bootToHudMs: 620,
  /** 唤醒东辰：地球仪方块从静止到浮动的唤醒涟漪 */
  wakeRippleMs: 1280,
  /** speaking 方块浮动起势（柔和起浮） */
  floatRiseMs: 380,
  /** speaking 方块浮动收势（平稳回落） */
  floatSettleMs: 520
} as const;

/**
 * 地球仪各态物理弹簧参数（临界阻尼 / 微欠阻尼，杜绝突兀硬切与生硬抖动）
 */
export const GLOBE_SPRINGS = {
  /** 回答起浮：柔和迅捷起势 */
  speakRise: { omega: 6.8, zeta: 0.96 },
  /** 回答收势：更舒缓平滑回落至待机地形高度 */
  speakSettle: { omega: 4.4, zeta: 1.0 },
  /** 聆听微聚：向心聚拢 */
  listen: { omega: 5.6, zeta: 0.98 },
  /** 思考流动：经纬流波 */
  think: { omega: 5.2, zeta: 0.98 },
  /** 视角与尺度衔接 */
  handoffZoom: { omega: 5.4, zeta: 0.94 }
} as const;

/**
 * 地球仪方块浮动幅度约束（克制高级，不失真不刺眼）
 */
export const GLOBE_FLOAT_SPEC = {
  /** speaking 状态下陆地/浅海方块额外径向浮动上限（单位：球半径比例） */
  speakLandLift: 0.044,
  speakOceanLift: 0.015,
  /** listening 状态：正面微聚内敛与同心向心波幅度 */
  listenPull: 0.018,
  listenPulse: 0.014,
  /** thinking 状态：螺旋流波径向起伏幅度 */
  thinkFlowLift: 0.028,
  /** wake 涟漪：由球心向外扫过的径向弹性波峰值 */
  wakeRippleLift: 0.056,
  /** wake 涟漪半宽（按球面角度归一化距离） */
  wakeWaveBand: 0.21
} as const;

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function easeOutQuart(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv * inv;
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
