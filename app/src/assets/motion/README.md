# 东辰 · 过场动画与动效素材说明（`app/src/assets/motion/`）

本目录集中存放东辰界面的全部过场动效、统一曲线规范与 Canvas/Shader 动效素材，所有动画均遵循克制流畅原则，并在系统启用 `prefers-reduced-motion: reduce` 时自动降级为静止或瞬时切换。

---

## 一、素材清单与用途

| 文件 | 类型 | 用途说明 | 触发时机 |
|---|---|---|---|
| `curves.ts` | TS 规范与弹簧参数 | 定义统一缓动曲线、时长常量、地球仪四态弹簧参数（`speakRise` / `speakSettle` / `listen` / `think`）及方块径向浮动幅度上限 | 被 `globeEngine.ts`、`App.tsx`、`DailyHud.tsx`、`ReminderToast.tsx`、`wakeRipple.ts` 统一引用 |
| `motion.css` | CSS 动效 Token 与 Keyframes | 定义 `--motion-ease-*`、`--motion-duration-*` 变量，以及开机切 HUD、提醒卡片入退场、抽屉滑入滑出、字幕切换、唤醒光环关键帧 | 在 `main.tsx` 全局加载，供各组件 CSS Module 调用 |
| `wakeRipple.ts` | Canvas 2D 唤醒光波素材 | 提供 `evaluateWakeRipple()` 包络函数与 `mountWakeRippleOverlay()` 外圈银光双波涟漪画布控制器（动画结束即停帧，零常驻开销） | 点击「唤醒东辰」或由开机简报切入 HUD 唤醒地球仪时触发 |
| `BootGlobeEmblem.tsx` + `.module.css` | Canvas 2D 简报段地球仪徽章 | 在浅色开机简报页呈现与 HUD 居中地球仪同源的灰度方块球体徽章，支持播报微浮、唤醒涟漪与离场放大衔接 | 开机简报页首屏展示；播报中微浮；点击「唤醒东辰」触发涟漪；切入 HUD 时启动放大衔接 |

---

## 二、四大核心动效规格

### a. 开机简报 → HUD 居中主体过场
- **视觉路径**：开机简报页柔和退场（`dcBootStageLeave`，轻微缩小淡出）同时 `BootGlobeEmblem` 放大淡出；HUD 阶段进入后，居中 2.5D 地球仪通过 `dcGlobeHandoffEmerge`（`scale(0.56) → scale(1)`，`620ms`，`cubic-bezier(0.22, 1, 0.36, 1)`）浮现至画面正中，同时触发一次轻柔唤醒涟漪，顶栏与环绕悬浮层延迟柔和显影。
- **触发时机**：开机简报播报完毕倒计时结束、用户点击「跳过进入主界面」或按 `Esc`。
- **降级策略**：`prefers-reduced-motion: reduce` 开启时跳过缩放位移，直接切换页面。

### b. 唤醒东辰：方块静止 → 浮动唤醒涟漪
- **视觉路径**：WebGL / Canvas 2D 地球仪引擎内置 `uWakeProgress` / `uWakeEnvelope`（总时长 `1280ms`），驱动球面灰度圆角方块自正面中心向边缘扫出一道弹性径向浮动波（峰值 `+0.056R`）并伴随银灰微光，外围 `wakeRipple.ts` 同步渲染双层柔和光波环。
- **触发时机**：点击「唤醒东辰」（开机段或 HUD 字幕条/工具区）以及开机进入 HUD 首次亮起时。
- **降级策略**：`prefers-reduced-motion: reduce` 开启时完全静止，不播放涟漪波。

### c. 统一 UI 组件动效曲线与时长规范
- **统一入场曲线**：`cubic-bezier(0.32, 0.72, 0, 1)`（Apple 标准减速曲线）；**统一退场曲线**：`cubic-bezier(0.4, 0, 0.9, 1)`。
- **提醒卡片（`ReminderToast`）**：入场 `dcToastEnter`（`320ms`，向下微滑 + 轻微缩放展开），点击关闭或提交操作后播放退场 `dcToastExit`（`220ms`，上收淡出）再卸载节点。
- **功能/记忆/设置/静默提醒抽屉**：滑入 `dcDrawerEnter`（`320ms`，右侧 `20px` 轻滑入），收起 `dcDrawerExit`（`220ms`，平滑退回右侧）。
- **实时字幕切换**：每次字幕内容变化触发 `dcSubtitleSwitch`（`260ms`，`6px` 柔和上浮淡入），阅读节奏清晰不刺眼。

### d. 东辰回答（`speaking`）方块浮动起止过渡与四态动力学
- **`speaking` 起止过渡**：使用独立非对称物理弹簧包络（起浮 `omega=6.8, zeta=0.96`，约 `380ms` 平滑起浮；结束回落 `omega=4.4, zeta=1.0`，约 `520ms` 舒缓落回原始高程），彻底消除硬切感。浮动采用多谐波呼吸径向抬升，伴随 2.5D 侧面挤出与投影自然拉长。
- **`listening`（聆听微聚）**：`uListenWeight` 弹簧驱动正面方块向心轻微收敛与向心同心波纹，表现专注聆听姿态。
- **`thinking`（思考流动）**：`uThinkWeight` 弹簧驱动斜向经纬流波持续扫过球面，呈现清晰的思维流动质感。
- **`idle`（缓转待机）**：低速巡航自转，方块回落至原始地形高程，保持静谧克制。
- **降级策略**：`prefers-reduced-motion: reduce` 开启时全部方块浮动与自转归零静止，仅保留状态标签与高对比光感提示。
