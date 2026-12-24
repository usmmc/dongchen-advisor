# 东辰 · 取消欢迎页 + 环绕地球仪圆弧布局验收报告

> 日期：2026-12-24
> 执行范围：仅改动 `app/src/` 前端代码与 `docs/` 验收文档及截图；**未改动任何后端接口（`core/`、`modules/`、`voice/`），未改动 `app/globe/` 原文件**。

---

## 一、完成内容摘要

### 1. 取消浅色欢迎页，融合进深色主界面
- **打开直达主界面（`app/src/App.tsx`、`app/src/App.module.css`）**：
  - 停用浅色 `BootBriefing` 欢迎页与开机过场动画，打开应用直接进入深色主界面（`data-stage="hud"`），2.5D 灰度方块地球仪居中为主体。
  - 保持后台并发拉取 `fetchSystemHealth()`、`fetchTodayBriefing()`、`fetchVoiceStatus()` 与 WebSocket 实时事件同步。
- **问候、自检与天气简报融合（`app/src/components/DailyHud.tsx`）**：
  - 开机数据到达后，东辰直接在主界面按顺序语音 + 实时字幕播报 `briefing.spokenLines`（含问候语、天气穿衣与简报要点），播报期同步触发地球仪 `speaking` 方块浮动；上半弧「重播简报」按钮直接在主界面重播，不再跳回欢迎页。
  - 今日问候、天气穿衣建议、待办/要点与本机自检摘要自动融合写入右半弧初始行动记录。
  - 本机自检异常项（`status === 'warn' | 'error'`，如处理器高占用、系统盘空间偏低或后端连接异常）以无边框悬浮提示呈现于右上角（支持手动关闭/重连，绝不占用左半留空区）。
- **地球仪表面一次性「唤醒东辰」悬浮提示（`app/src/components/GlobeCore.tsx`、`GlobeCore.module.css`）**：
  - 当浏览器未解锁音频或拦截自动播放时，在地球仪下半球表面呈现轻量、无边框、非阻塞的「点击唤醒东辰 · 解锁语音播报 / 唤醒东辰 · 解锁音频」悬浮提示；点击一次即触发球面唤醒涟漪、解锁浏览器音频并续播简报，随后自动退隐，不整页拦截交互。

### 2. 环绕地球仪的三段真圆弧布局
新增统一圆弧几何引擎 [`app/src/lib/arcGeometry.ts`](../../app/src/lib/arcGeometry.ts)，以地球仪视觉球心 `(cx, cy)` 与真实渲染半径 `R = 0.39 * stageSize` 为唯一锚点，驱动全屏漂浮、无边框、无选项卡、无底框的三段圆弧排布：

- **上半弧（`DailyHud.tsx`、`DailyHud.module.css`）**：
  - **外圈遥测弧（`∩` 形）**：`DONGCHEN // CORE`、实时时钟、天气、`CPU / 内存 / 网络`、后端在线状态，按实测元素宽度沿弧长分布并旋转至真实切线角，自适应放大有效半径杜绝窄窗重叠。
  - **内圈交互弧（`∩` 形）**：`语音开/已静音`、`重播简报`、`对话`、`功能`、`记忆`、`设置`（按需含静默提醒角标），零边框零选项卡线，仅靠文字亮度差与底部 4px 微光点指示选中态。
  - **发光银线与星标隔离装饰**：在上半弧文字与地球仪球体之间绘制与球体同心的渐隐发光银弧线（SVG `<path>` + `dcSilverGlow` 滤镜）与正顶 12 点钟发光四角银星标。
- **右半弧（`ChatPanel.tsx`、`ChatPanel.module.css`）**：
  - 彻底移除右侧矩形面板框与气泡框，仅保留漂浮标题「对话与行动记录」与可滚动、可收起的无框记录流。
  - 沿球体右缘绘制微细渐隐银丝导引弧；每条记录的正文保持水平以确保中文长句易读性，而整体 X 偏移在挂载、窗口缩放与滚动时实时按圆方程 `x = cx + sqrt(R_orbit² - dy²)` 沿右弧对称错落（实测 `1920×1080` 三条初始记录 `translate3d` 依次为 `170px → 180px → 162px`，自然贴合球体右缘弧线）。
- **下半弧（`DailyHud.tsx`、`DailyHud.module.css`）**：
  - 依次为：随助手四态变色的球底状态微弧与「东辰 · 状态」标识 → 居中漂浮水平实时字幕 → 沿 `∪` 形向上承托弧线排布并微倾的 4 项快捷胶囊 → 底部输入弧组（左肩微倾「按住说话」、居中水平无框输入框配弧形发光银底丝、右肩微倾「发送」）。
- **左半边完全留空**：
  - 移除原左下角轨道控制栏，左半边 0 元素、0 占位，为后续功能扩展保留纯净暗空区域。

---

## 二、构建、对比度与无头浏览器实测结果

### 1. 构建与边界检查
- `cd app && npm run build`（`tsc -b && vite build`）：**0 报错**（产物 `dist/assets/index-DTSEgWgQ.js` 242.54 kB，`dist/assets/index-CXQtNes0.css` 30.35 kB，耗时 `1.83s`）。
- 边界核验：未修改 `core/`、`modules/`、`voice/` 及 `app/globe/` 内任何文件。

### 2. WCAG AA 对比度校验（`apple-design/scripts/contrast.mjs`）
全部 18 组深色主界面前景色/背景色组合 **100% PASS（≥ 4.5:1）**：
- 主漂浮文字 `#f2f5fa` / `#080a0f`：**`18.12:1`**
- 银弧高亮文字 `#dce6f5` / `#080a0f`：**`15.73:1`**
- 次级文字 `#c1cbe0` / `#080a0f`：**`12.15:1`**
- 辅助文字 `#98a6be` / `#080a0f`：**`8.05:1`**
- 状态色（强调蓝 `9.61:1`、在线绿 `11.23:1`、思考琥珀 `11.37:1`、播报青 `12.07:1`、告警红 `8.30:1`）均高于 `7:1`；主按钮 `#ffffff` / `#1766d6` 为 **`5.37:1`**（悬停 `#1355b5` 为 **`7.01:1`**）。

### 3. 无头浏览器全链路实测（Microsoft Edge Headless + 真实本地后端 `127.0.0.1:18765`）

| 验收项 | `1920×1080` 实测结果 | `1024×700` 实测结果 |
|---|---|---|
| 打开直达深色主界面（无欢迎页） | `rootStage = "hud"`，`hasBootPage = false` | `rootStage = "hud"`，`hasBootPage = false` |
| 地球仪居中精度 | 球心 `(960, 535)`，`offsetX = 0px`，视觉半径 `225px` | 球心 `(512, 347)`，`offsetX = 0px`，视觉半径 `146px` |
| 全界面无边框 | `borderedCount = 0` | `borderedCount = 0` |
| 上/右/下三段圆弧零重叠零溢出 | 外弧/内弧/输入弧/右标题两两重叠均 `[]`，`overflowItems = []` | 外弧/内弧/输入弧/右标题两两重叠均 `[]`，`overflowItems = []` |
| 左半边完全留空 | `leftFlankViolations = []` | `leftFlankViolations = []` |
| 开机播报字幕 & 球面唤醒提示 | 字幕出现「先生，晚上好。」；球面 `(960, 651)` 显示「点击唤醒东辰 · 解锁语音播报」，点击后触发 `wakeEnvelope = 0.279` 并自动隐藏 | 字幕出现；球面 `(512, 428)` 显示「唤醒东辰 · 解锁音频」 |
| 右半弧错落与收起 | 3 条融合初始记录沿右弧错落（`tx: 170 → 180 → 162px`）；点击收起按钮后顺利折叠 | 沿右弧排布无溢出（右缘 `1008px < 1024px`） |
| 发送消息触发 `speaking` 浮动 | 发送「汇报今日简报」调用真实后端，`sawSpeaking = true`，`peakSpeakWeight = 0.999`，对话增至 5 条，球底微弧与字幕同步切入播报态 | 同引擎一致 |
| 无障碍焦点环与减动效降级 | `Tab` 获焦清晰呈现 `outline: 2px solid rgb(115, 186, 255)`；开启 `prefers-reduced-motion: reduce` 后 `reducedMotion = true`，四态浮动权重全归 `0` | 一致 |
| 运行稳定性与帧率 | `pageErrors = 0`，`failedUrls = 0`，WebGL 渲染 `60.2 FPS`（EMA `16.6 ms`） | `pageErrors = 0`，WebGL 渲染 `60.2 FPS`（EMA `16.61 ms`） |

---

## 三、验收截图留存（`docs/shots/`）

1. `1920×1080` 打开直达深色主界面（上/右/下三段圆弧、发光银线与星标、球面唤醒提示、右上自检异常浮标、左半留空）：[`docs/shots/arc-01-main-1920x1080.png`](../shots/arc-01-main-1920x1080.png)
2. `1024×700` 紧凑桌面窗口适配（零溢出、零遮挡、三段圆弧完整）：[`docs/shots/arc-02-main-1024x700.png`](../shots/arc-02-main-1024x700.png)
3. 发送「汇报今日简报」触发 `speaking` 播报浮动状态（`peakSpeakWeight = 0.999` + 右半弧对话流更新）：[`docs/shots/arc-03-speaking-float.png`](../shots/arc-03-speaking-float.png)
4. 顶部圆弧入口呼出无边框「设置」抽屉叠加态：[`docs/shots/arc-04-drawer-overlay.png`](../shots/arc-04-drawer-overlay.png)
