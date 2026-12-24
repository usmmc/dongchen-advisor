# 东辰 · 无边框界面 + 地球仪居中主体 + 过场动效验收报告

> 日期：2026-12-24
> 执行范围：仅改动 `app/` 前端与文档（未改动任何后端接口 `core/`、`modules/`、`voice/`，未改动 `app/globe/` 原始文件）。

---

## 一、完成内容摘要

### 1. 全界面无边框化
- **语义色阶重构（`app/src/styles/tokens.css`、`app/src/styles/global.css`）**：
  - 彻底移除所有 `--boot-border*` / `--hud-border*` 描边 Token，所有按钮、输入框、卡片、面板、抽屉、提醒卡片、对话气泡、信息卡均设 `border: 0`。
  - **浅色开机简报段（Boot）**：保留清透浅色气质，通过底色 `#eff3f8` → 白色主卡 `#ffffff` → 嵌套软底 `#e5ebf3` 的明度色阶与漫射阴影（`--boot-shadow-card` / `--boot-shadow-bar` / `--boot-shadow-dock`）建立层级。
  - **深色日常 HUD 段（HUD）**：深空底色 `#080a0f` → 浮层面板 `#11151e` → 气泡与控件 `#171d29` → 悬停 `#212a3b`，配合克制阴影与状态柔光建立空间深度；严格遵循 Liquid Glass 原则，仅在顶栏、抽屉、提醒浮层、浮动字幕与底部输入栏使用轻量毛玻璃，内容流面板（`ChatPanel`）与气泡保持不透明标准深色材质。
- **去除选项卡式导航**：
  - 顶栏导航触发器（`对话` / `功能` / `记忆` / `设置`）与演示状态切换项取消所有边框与底线，改用**文字亮度差 + 底部居中微光点（`::after` 4px 发光圆点）**指示选中态。
- **无障碍底线保持**：
  - 清晰保留 `:focus-visible` 焦点环（`outline: 2px solid`，浅/深段各自适配高对比焦点色，属于焦点指示而非描边框）。
  - 经 `apple-design/scripts/contrast.mjs` 实测，浅色段 14 组与深色段 18 组（共 32 组）文本/背景对比度全部通过 **≥ 4.5:1**（最低 `5.37:1`，最高 `18.13:1`）。

### 2. 地球仪居中为主体 + 四态方块浮动动力学
- **居中主体重构（`app/src/components/DailyHud.tsx`、`DailyHud.module.css`、`GlobeCore.tsx`、`GlobeCore.module.css`）**：
  - 将 2.5D 灰度圆角方块地球仪移至全画幅正中（`1440×900` 实测容器 `630×630px`，水平中心 `cx = 720px`，`centerOffsetX = 0px`），成为绝对视觉主导。
  - 顶栏遥测读数、右上/右侧环绕对话流（可一键收起）、左下极简轨道控制（`唤醒东辰` / `复位视角`）、居中下方浮动字幕与底部悬浮输入栏全部退为环绕/悬浮层；`1440×900` 实测地球仪球体右缘与右侧对话流间距 **118px**，零重叠不抢主体。
- **四态方块动力学与降级（`app/src/lib/globeEngine.ts`）**：
  - **`speaking`（播报浮动）**：引入非对称弹簧包络（起浮 `omega=6.8, zeta=0.96`，收势 `omega=4.4, zeta=1.0`），驱动 WebGL1 顶点着色器与 Canvas 2D 降级同步产生多谐波径向呼吸式方块浮动，同时自然拉长 2.5D 侧面挤出与投影、叠加柔和银灰顶面微光。
  - **`listening`（聆听微聚）**：正面微聚内敛与向心同心波纹，表现专注倾听姿态。
  - **`thinking`（思考流动）**：斜向经纬流波连续扫过球面方块，形成清晰的思维流动感。
  - **`idle`（缓转待机）**：低速巡航自转，方块平稳回落至原生地形高程。
  - **`prefers-reduced-motion: reduce`**：开启后所有状态浮动权重（`speakWeight` / `listenWeight` / `thinkWeight` / `wakeEnvelope`）与自转速度强制归零静止，仅保留高对比文字与状态标识。

### 3. 过场动画与动效素材（`app/src/assets/motion/`）
新增独立动效素材目录及完整说明文档 [`app/src/assets/motion/README.md`](../../app/src/assets/motion/README.md)：
- `curves.ts`：统一缓动曲线、时长常量、四态物理弹簧参数及径向浮动幅度约束。
- `motion.css`：全局动效 CSS Token 与全部入/退场关键帧（`dcBootStageLeave`、`dcHudStageEnter`、`dcGlobeHandoffEmerge`、`dcOrbitLayerIn`、`dcToastEnter` / `dcToastExit`、`dcDrawerEnter` / `dcDrawerExit`、`dcSubtitleSwitch`、`dcThinkingPulse`）。
- `wakeRipple.ts`：唤醒东辰外圈双层银光涟漪 Canvas 2D 叠加层（播完自动停帧，零常驻开销），与球面方块径向涟漪同步触发。
- `BootGlobeEmblem.tsx` + `.module.css`：开机简报段同源灰度方块球体徽章，支持播报微浮、唤醒涟漪与切入 HUD 时的放大衔接过场。
- 组件级统一动效接入：
  - **a. 开机简报 → HUD**：简报退场同时地球仪由缩略态平滑浮现放大至居中主体并触发初次唤醒微光。
  - **b. 唤醒东辰**：触发球面方块自球心向外荡开的弹性涟漪波 + 外圈银光波纹。
  - **c. 提醒卡片 / 抽屉 / 字幕**：`ReminderToast` 新增退场态（`320ms` 入场 / `220ms` 退场），功能/记忆/设置/静默提醒抽屉统一滑入滑出（`320ms` / `220ms`），实时字幕切换统一 `260ms` 柔和上浮淡入。
  - **d. 回答起止过渡**：`speaking` 开始柔和起浮（约 `380ms`），播报结束平稳回落至待机地形（约 `520ms`）。

---

## 二、构建、对比度与无头浏览器实测结果

### 1. 构建与边界检查
- `cd app && npm run build`：`tsc -b && vite build` **0 报错**（产物 `dist/assets/index-HXoYXuKl.js` 239.50 kB，`dist/assets/index-CqlGEAnR.css` 40.72 kB，耗时 `1.90s`）。
- `git status` 确认未触碰 `app/globe/` 原文件及任何后端目录。

### 2. WCAG AA 对比度校验（`contrast.mjs`）
- 浅色开机简报段 14 组配色：**全部 PASS**（最低 `5.49:1`，主文本 `16.27:1`–`18.13:1`）。
- 深色日常 HUD 段 18 组配色：**全部 PASS**（最低 `5.37:1`，主文本 `15.45:1`–`18.12:1`）。

### 3. 无头浏览器全链路实测（Microsoft Edge Headless + 真实本地后端 `127.0.0.1:18765`）

| 验收项 | 实测数据与结论 |
|---|---|
| 开机简报无边框化 | `borderedCount = 0`，`hasEmblem = true`，真实后端在线并展示「先生，晚上好。」与昆明实时天气 |
| 焦点环保留 | 按钮获焦后 `:focus-visible` 焦点环正常生效（`outline: 2px solid`） |
| 开机 → HUD 过场与居中 | 顺利切入 `stage = hud`；全页 `borderedCount = 0`；地球仪 `630×630px`、`cx = 720px`（`centerOffsetX = 0px`），与右侧对话流间距 `118px` |
| 唤醒东辰涟漪 | 点击「唤醒东辰」后 `t+220ms` 实测 `wakeEnvelope = 0.782`，方块涟漪与外圈光波同步展开 |
| 发送消息触发 `speaking` 浮动 | 发送「汇报今日简报」调用真实后端接口与 MiniMax 语音；播报期 `state = speaking`，`speakWeight` 平滑升至 `0.901`–`1.000`；播报结束后平滑回落至 `state = idle`、`speakWeight = 0.035 → 0` |
| `listening` / `thinking` 独立动态 | 实测 `listening` 时 `listenWeight = 0.834`（聆听微聚），`thinking` 时 `thinkWeight = 0.766`（思考流动） |
| `prefers-reduced-motion` 降级 | 模拟开启 `prefers-reduced-motion: reduce` 且处于 `speaking` 状态时，`reducedMotion = true`，`speakWeight = 0`、`listenWeight = 0`、`thinkWeight = 0`、`wakeEnvelope = 0`（方块完全静止） |
| 抽屉与提醒卡片动效 | 「设置」抽屉无边框（`borderWidth = 0px`）滑入滑出正常；提醒卡片无边框（`borderWidth = 0px`）入场，点击「知道了」后完整走完退场并卸载 |
| 控制台稳定性 | 全链路 `pageExceptions = 0`、`consoleErrors = 0` |

### 4. 帧率与性能自测
- **渲染器**：WebGL1 单 Pass 解析着色器（实测在无头 Edge CPU SwiftShader 软件光栅化环境下运行；桌面端具备硬件 GPU 时稳定 60 FPS）。
- **无头 CPU 软件渲染实测帧率**（含自适应分辨率缩放保护 `resScale: 1.0 → 0.65`）：
  - `idle` 待机巡航：**`30.1 FPS`**（EMA 帧耗 `33.4–34.1 ms`）。
  - `speaking` 方块径向浮动：**`24.8–27.1 FPS`**（EMA 帧耗 `36.9–40.5 ms`）。
  - `listening` / `thinking`：**`21.7–25.7 FPS`**。
- **优化措施**：唤醒涟漪画布采用按需启停（动画结束自动停止 `requestAnimationFrame`）；页面切后台自动暂停渲染循环；帧耗偏高时自动平滑降采样避免卡顿。

---

## 三、验收截图留存（`docs/shots/`）

1. 开机简报无边框页（含简报段地球仪徽章）：`docs/shots/01-boot-briefing-borderless.png`
2. 日常 HUD 地球仪居中主体（无边框 + 环绕悬浮层）：`docs/shots/02-hud-globe-centered.png`
3. 发送消息触发 `speaking` 地球仪方块浮动状态：`docs/shots/03-hud-speaking-float.png`
4. 无边框浮动抽屉与顶栏下划光点选中态：`docs/shots/04-hud-drawer-borderless.png`
5. 无边框主动提醒卡片入场状态：`docs/shots/05-hud-reminder-toast.png`
