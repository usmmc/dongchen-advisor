# 东辰 · 私人生活顾问 — 后续开发投喂提示词清单（PROMPTS）

> 适用基准：`PLAN-v2.md`（v2.0）
> 协作原则：**基础功能先做完、做稳（P0/P1），炫酷增强后置（P2）**。
> 使用方法：总指挥按顺序每次复制**一整段提示词**直接投喂给对应智能体即可。每条提示词完全自包含，不依赖历史对话；每条执行完毕后必须先验收其返回的验收报告并 Git Commit，再推进下一条。

---

## 投喂顺序总览

| 编号 | 阶段 | 投喂对象 | 优先级 | 核心交付 |
|---|---|---|---|---|
| **P1-1** | 阶段 1：界面原型 | **Antigravity**（视觉界面） | P0 | 前端骨架 + 基础两段式界面（开机简报 + 日常 HUD + 核心环 + Mock 演示） |
| **P2-1** | 阶段 2：活人感 | **Codex**（后端大脑） | P0 | FastAPI + SQLite 底座 + 硬件自检 + 天气/简报聚合 + 主动提醒引擎 + 账本 |
| **P2-2** | 阶段 2：活人感 | **MiniMax Code**（语音/人设） | P0 | MiniMax TTS（`male-qn-jingying`）+ 缓存/熔断 + 本地 ASR + 东辰人设与台词引擎 |
| **P2-3** | 阶段 2：活人感 | **Antigravity**（视觉界面） | P0 | 前端接入真实后端 WebSocket、语音播放/字幕同步、按住说话与主动提醒卡片 |
| **P3-1a** | 阶段 3：功能模块 | **Codex**（后端大脑/记忆） | P0 | 长期记忆与用户画像引擎（SQLite + FTS5 + CRUD + 导出/清空） |
| **P3-1b** | 阶段 3：功能模块 | **MiniMax Code**（语音/人设） | P0 | 东辰陪聊对话引擎（记忆注入、自然带出、语音结论/文字全文双输出） |
| **P3-2** | 阶段 3：功能模块 | **Codex**（后端大脑/数据） | P1 | 生活顾问（吃喝玩乐/路线）+ 消费顾问（比价/出行攻略，只建议不代付） |
| **P3-3** | 阶段 3：功能模块 | **Codex**（后端大脑/数据） | P1 | 资讯顾问（RSS 新闻、比赛、行情订阅抓取与简报联动） |
| **P3-4** | 阶段 3：功能模块 | **Codex**（后端大脑/数据） | P1 | 健康生活模块（喝水/久坐/作息/运动打卡与 7 日统计） |
| **P3-5** | 阶段 3：功能模块 | **Codex**（后端大脑/调度） | P1 | 办事能力（受控三家 CLI 路由+确认+预算）+ 系统管家（白名单启停/安全整理） |
| **P3-6** | 阶段 3：功能模块 | **Antigravity**（视觉界面） | P1 | 阶段 3 全部功能面板与卡片交互集成到 HUD 界面 |
| **P4-1** | 阶段 4：打包交付 | **Antigravity**（视觉界面） | P1 | 设置页与用户控制中心（偏好、提醒、免打扰、语音、预算仪表盘、自启开关） |
| **P4-2** | 阶段 4：打包交付 | **Codex**（打包/系统集成） | P1 | Tauri v2 Windows 桌面打包 + 嵌入式后端托管 + 系统托盘 + 开机自启 + 冒烟脚本 |
| **P4-3** | 阶段 5：炫酷增强（可选） | **Antigravity**（视觉界面） | P2 | 军工简报风精修 + 高阶莫比乌斯环动画 + 硬件折线图与氛围细节（基础验收后再跑） |

---

## 阶段 1：界面原型

### Prompt P1-1：基础两段式界面原型（开机简报段 + 日常 HUD 段）
- **投喂对象**：Antigravity（视觉界面）
- **优先级**：P0（基础必做）

```markdown
【背景】
我们在当前工作目录开发私人生活顾问桌面应用“东辰（Dongchen）”。
- 人设：东辰，年轻男大学生感的动漫男主气质，称呼用户为“先生”，沉稳靠谱、偶尔带点少年气。
- 开发策略：基础功能与清晰可用优先，风格先不求多炫酷（军工复杂特效与 3D Shader 留到后期增强）。
- 技术栈（已锁定）：前端使用 React 18 + TypeScript + Vite + 原生 CSS Variables（CSS Modules）+ HTML5 Canvas 2D，零外部 CDN 字体依赖。

【目标】
在 `app/` 目录搭建完整可独立运行的前端界面原型，使用本地 Mock 数据走通完整体验：
1. 浅色“开机简报段”：展示东辰分时段问候语、本机自检状态列表（CPU / 内存 / 磁盘 / 网络 / 语音服务）、今日简报要点（日期/天气/今日待办数），附带右上角“跳过进入主界面”按钮与“静音/暂停”按钮；播报模拟结束后自动淡入日常 HUD。
2. 深色“日常 HUD 段”：
   - 顶栏：标题 `DONGCHEN // CORE`、实时时钟、天气简讯、CPU/内存/网络简要读数、状态徽章、右侧“功能/记忆/设置”预留入口按钮。
   - 中央区：HTML5 Canvas 2D 轻量状态核心环（支持 4 种状态：`idle` 待机缓转、`listening` 聆听脉动、`thinking` 思考流转、`speaking` 播报律动）+ 清晰的实时字幕条与可滚动对话记录区。
   - 底部区：任务与聊天输入框（占位符 `给东辰一个任务，或随便聊聊…`）、按住说话按钮（提示 `Alt+Space`）、发送按钮、快捷建议胶囊（今日简报 / 今晚吃什么 / 喝水打卡 / 设个提醒）。
3. 提供一个轻量“Mock 演示开关/调试条”（可折叠），方便人工点击切换核心环 4 种状态、重播开机仪式、模拟弹出一条主动提醒卡片。

【输入文件】
- 读取当前目录的 `PLAN-v2.md`（重点看第 1、2、4、5.1、7 节）。

【输出文件】
- `app/` 下完整 Vite + React + TS 项目文件（含 `package.json`、`vite.config.ts`、`src/styles/tokens.css`、`src/components/BootBriefing.tsx`、`src/components/DailyHud.tsx`、`src/components/CoreRingCanvas.tsx`、`src/components/ChatPanel.tsx`、`src/mock/demoData.ts` 等）。
- `docs/ui-tokens.md`：记录浅色简报段与深色 HUD 段全部颜色 Token 及其计算后的 WCAG 对比度数值。

【约束】
1. 只操作 `app/` 和 `docs/ui-tokens.md`，不要改动 `PLAN.md`、`PLAN-v2.md`、`PROMPTS.md` 或新建后端代码。
2. 严禁加载外部 CDN 字体、图标或图片；使用系统字体栈（中英混排清晰，数据标签用等宽字体栈）。
3. 视觉与无障碍底线（必须达标）：
   - 浅色简报段与深色 HUD 段所有正文、读数、按钮文字对比度均 ≥ 4.5:1，不得为了科幻感用低对比度暗灰字；
   - 正文字号 ≥ 14px，辅助遥测标签 ≥ 11px，禁用细字重（Thin/Light）；
   - 所有可点击控件热区 ≥ 28×28px（主按钮 ≥ 36px），支持键盘 Tab 导航与清晰焦点环；
   - 尊重 `@media (prefers-reduced-motion: reduce)`：开启时核心环与页面切换降级为静帧/极轻微淡入淡出；
   - `backdrop-filter` 毛玻璃仅限浮动弹层或顶部控制条，严禁大面积用于正文卡片。
4. 开机简报必须可随时跳过、可随时静音；语音模拟播报时必须同步显示字幕。
5. 接口预留干净的 `src/services/api.ts` 抽象层，后续阶段 2 可无缝替换 Mock 为 `http://127.0.0.1:18765`。

【验收标准】
1. 在 `app/` 执行 `npm install` 和 `npm run build` 均 0 报错通过。
2. 执行 `npm run dev` 启动后，打开页面能完整走完“浅色开机简报 → 自动/手动跳过 → 深色日常 HUD”。
3. 在日常 HUD 中输入文字发送后，核心环依次经历 `thinking → speaking → idle`，对话区与字幕区同步更新。
4. 窗口在 `1024×700` 与 `1920×1080` 下布局无溢出、无遮挡；对比度检查脚本验证全部前景色/背景色对均 ≥ 4.5:1。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（核心文件与功能点）
2. 怎么验证（实际运行的构建/启动/对比度验证命令及结果）
3. 遗留问题（如有未覆盖边界或需阶段 2 联调确认的字段）
```

---

## 阶段 2：活人感立住（后端底座 + 语音人设 + 简报 + 提醒）

### Prompt P2-1：后端核心服务 + 真实硬件自检 + 天气与简报聚合 + 主动提醒引擎
- **投喂对象**：Codex（后端大脑/数据/记忆）
- **优先级**：P0（基础必做）

```markdown
【背景】
我们在当前工作目录开发运行于 Windows 本机的私人生活顾问“东辰（Dongchen）”。
- 架构：Python 3.11+ + FastAPI + Uvicorn + WebSocket + APScheduler + SQLite（WAL + FTS5），仅监听 `127.0.0.1:18765`。
- 阶段 2 目标是让东辰“活人感立住”：能真实感知本机硬件、真实拉取天气与每日简报、有分寸地主动提醒（久坐/深夜/定时），并记录成本账本。

【目标】
搭建后端核心服务骨架与阶段 2 所需全部数据/调度接口：
1. 项目基础底座：
   - `.env.example` 与配置加载器（`core/config.py`），严格从 `.env` 读取外部 Key，更新 `.gitignore` 忽略 `.env`、`data/`、`.venv/`、`__pycache__/`。
   - SQLite 数据库初始化（`core/db.py`，路径 `data/dongchen.db`，启用 WAL 模式），建好基础表：`settings`、`reminders`、`tts_cache`、`cost_ledger`、`user_profile`、`memories`（含 FTS5 虚表）、`conversations`、`health_logs`。
2. 真实硬件自检与遥测（`modules/telemetry.py`）：
   - `GET /api/system/health`：返回 CPU 使用率、内存占用/总量、系统盘剩余、网络连通性（5s 超时探测）、可选 NVIDIA GPU 温度/显存（用 `pynvml`，无卡或报错时优雅降级返回 `gpu: null`）。
   - WebSocket `/ws/events` 每 3 秒推送一次轻量 `telemetry` 事件，后台 CPU 占用 < 2%。
3. 每日简报聚合（`modules/briefing.py`）：
   - `GET /api/briefing/today`：聚合当前日期/星期/常见节日识别、真实天气（支持配置和风天气 Key，**未配置时自动走免 Key 的 Open-Meteo + 国内常见城市经纬度内置表兜底**，超时 5s 降级“暂未获取”）、真实硬件自检结论、当日待办/提醒条数。
   - 预留调用 `voice/` 台词组装函数的钩子（当 `voice/` 尚未就绪时使用内置标准东辰兜底模板，保证独立可测）。
4. 主动提醒引擎（`modules/reminders.py`）：
   - REST CRUD：`GET/POST/PATCH/DELETE /api/reminders`，支持单次/每日/每周提醒；支持 `POST /api/reminders/{id}/action`（动作：`ack` 知道了 / `snooze` 推迟 30 分钟 / `mute_today` 今日不再提醒）。
   - 内置**久坐提醒**（调用 Windows `GetLastInputInfo` 检测空闲时长：连续键鼠活跃超过阈值触发，空闲超 5 分钟自动清零计时；默认阈值 50 分钟，配置项可改为 1 分钟便于验收测试）与**深夜休息提醒**（默认 23:30 且用户活跃时触发一次）。
   - 实现**四道防打扰闸门**：免打扰时段（默认 `23:30–08:00`）、Windows 全屏应用检测（`GetForegroundWindow` + 窗口矩形比对屏幕尺寸，全屏时事件带 `silent: true`）、同类冷却时间（默认 45 分钟）、独立开关控制。
   - 触发提醒时通过 WebSocket `/ws/events` 广播 `reminder` 事件。
5. 成本账本基础服务（`core/cost.py`）：
   - 提供记录与查询当日/当月 TTS 字数与智能体 CLI 调用次数的接口 `GET /api/cost/summary` 及预算检查辅助方法。
6. 输出正式接口契约文档 `docs/api-contract.md`，作为前端与语音模块对接的唯一事实来源。

【输入文件】
- 读取当前目录的 `PLAN-v2.md`（重点看第 3、5.3、5.4、7、10 节）。

【输出文件】
- `requirements.txt`、`.env.example`、`.gitignore`（新建或补全）
- `core/main.py`、`core/config.py`、`core/db.py`、`core/ws.py`、`core/cost.py`
- `modules/telemetry.py`、`modules/briefing.py`、`modules/reminders.py`
- `docs/api-contract.md`
- `tests/test_stage2_backend.py`（pytest 自动化测试）

【约束】
1. 仅操作后端、`docs/api-contract.md`、根目录配置模板与 `tests/`，不要修改 `app/`、`PLAN.md`、`PLAN-v2.md`、`PROMPTS.md`。
2. 服务必须严格绑定 `127.0.0.1:18765`，禁止绑定 `0.0.0.0`；CORS 仅允许 `http://127.0.0.1:5173`、`http://localhost:5173` 与 Tauri 源。
3. 所有外部 HTTP 请求强制 `timeout=5.0`，任何外部异常必须捕获并优雅降级，绝不能导致接口 500 或主循环崩溃。
4. Windows 专属 API（`GetLastInputInfo`、`GetForegroundWindow`）用 `ctypes` 封装并加异常处理，保证接口优雅回退。
5. 提醒持久化到 SQLite，重启服务后未过期提醒自动重新注册进 `APScheduler`。

【验收标准】
1. 在独立虚拟环境安装 `requirements.txt` 后，执行 `uvicorn core.main:app --host 127.0.0.1 --port 18765` 正常启动，无报错。
2. `GET /api/system/health` 返回真实 CPU/内存/磁盘/网络数据；`GET /api/briefing/today` 在不填任何 API Key 情况下也能返回真实天气（Open-Meteo 兜底）与自检简报。
3. 执行 `pytest tests/test_stage2_backend.py` 全部通过，覆盖：SQLite 建表与重启持久化、天气超时降级、提醒 CRUD 与 snooze/mute_today、免打扰与冷却逻辑、成本账本计数。
4. `docs/api-contract.md` 清晰列出所有已实现 REST 与 WebSocket 字段示例。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（核心模块、数据库表、API 清单）
2. 怎么验证（实际运行的启动、接口实测与 pytest 命令及结果）
3. 遗留问题（如有需 MiniMax Code 或前端对齐的细节）
```

---

### Prompt P2-2：语音系统（MiniMax TTS + 缓存 + 本地 ASR）与东辰人设台词引擎
- **投喂对象**：MiniMax Code（语音/人设/台词）
- **优先级**：P0（基础必做）

```markdown
【背景】
我们在当前工作目录开发私人生活顾问“东辰（Dongchen）”。
- 固定人设（严禁修改）：助手叫“东辰”，称呼用户为“先生”；年轻男大学生感的动漫男主气质，沉稳靠谱、言简意赅、偶尔带一点少年气，重要事项先说结论，无播音腔、无客服套话。
- 固定音色（严禁修改）：MiniMax TTS `male-qn-jingying`（精英青年原版，`speed=1.0`，`pitch=0`，格式 `mp3`）。
- 后端使用 FastAPI（`core/`）+ SQLite（`data/dongchen.db`），已定义 `tts_cache` 与 `cost_ledger` 表（见 `core/db.py` 与 `docs/api-contract.md`）。

【目标】
在 `voice/` 目录下完整实现东辰的语音输出、语音输入与人设台词引擎，并挂载到 FastAPI 路由：
1. **MiniMax TTS 封装与成本硬控制**（`voice/tts.py`）：
   - 接入 MiniMax Speech API（从 `.env` 读取 `MINIMAX_API_KEY`、`MINIMAX_GROUP_ID`，兼容最新官方 HTTP 接口参数），默认锁定 `voice_id="male-qn-jingying"`, `speed=1.0`, `pitch=0`。
   - **本地 SHA256 永久缓存**：按 `sha256(text + voice_id + speed + pitch)` 将音频存至 `data/voice_cache/<hash>.mp3` 并在 `tts_cache` 表建索引；命中缓存直接返回本地音频路径，**不调 API、不计费**。
   - **字数预算与硬熔断**：合成前检查 `cost_ledger` 当日已用字数，默认上限 3,000 字（读取 `settings`）；超额、未配置 Key 或网络超时（> 8s）时，自动降级为 Windows 本地 `pyttsx3`/SAPI5 生成 wav 或返回 `fallback_text_only: true`（由前端仅展示字幕），绝不报错中断主流程。
   - 暴露路由：`POST /api/voice/tts`（返回 `{ audio_url, cached, chars_used, degraded, text }`）及静态音频访问路由 `GET /api/voice/audio/{filename}`。
2. **本地离线语音输入 ASR**（`voice/asr.py`）：
   - 使用 `faster-whisper`（默认 `small` INT8 CPU 量化模型，支持配置切换 `base`）接收前端上传的 `webm`/`wav` 音频文件并转写为简体中文。
   - 若本地尚未安装依赖或未下载模型，启动不崩溃，调用时返回清晰的中文引导错误码与安装说明。
   - 暴露路由：`POST /api/voice/asr`（multipart 上传音频，返回 `{ text, duration_ms }`）。
3. **东辰人设 Prompt 与台词引擎**（`voice/persona.py`、`voice/scripts.py`）：
   - 编写东辰系统人设 Prompt（`DONGCHEN_SYSTEM_PROMPT`），明确称呼“先生”、表达风格、停顿节奏、结论先行、禁止事项（不说教、不卑微、不冒充真人类）。
   - 编写分时段/节日开机问候与简报组装器：根据时段（清晨/上午/中午/下午/傍晚/深夜）与特殊日期（平安夜、元旦、春节、生日等）生成自然台词；自动将硬件自检、天气、待办组织为**≤ 180 字**的口播稿（带自然停顿标点，不一口气念死板参数）。
   - 编写主动提醒台词库（久坐、喝水、深夜休息、日程到期），每条严格 **≤ 40 字**，并支持多套自然变化模板（高频固定短句优先复用缓存）。
   - 对接 `modules/briefing.py` 的台词钩子，让 `/api/briefing/today` 直接输出东辰风格的口播稿。

【输入文件】
- `PLAN-v2.md`（第 1、3、5.2、5.3、10 节）
- `core/db.py`、`core/cost.py`、`core/main.py`、`modules/briefing.py`、`docs/api-contract.md`

【输出文件】
- `voice/__init__.py`、`voice/tts.py`、`voice/asr.py`、`voice/persona.py`、`voice/scripts.py`、`voice/router.py`
- 挂载路由至 `core/main.py` 并更新 `modules/briefing.py` 钩子、`requirements.txt`、`docs/api-contract.md`
- `tests/test_voice_persona.py`

【约束】
1. 不要修改 `app/`、`PLAN.md`、`PLAN-v2.md`、`PROMPTS.md`。
2. 严禁硬编码任何真实 API Key；所有密钥仅通过 `core/config.py` 从 `.env` 读取。
3. 严禁修改东辰名字、称呼“先生”或 `male-qn-jingying` 默认音色参数。
4. 必须严格执行字数上限检查：开机简报口播稿 ≤ 180 字、提醒台词 ≤ 40 字；单元测试需用 Mock 验证缓存命中、超预算熔断与降级路径，不要在自动化测试中无谓消耗真实 MiniMax 额度。

【验收标准】
1. `pytest tests/test_voice_persona.py` 全部通过，覆盖：TTS 哈希缓存命中（第二次调用 Mock HTTP 次数为 0）、预算超限自动降级、各时段与节日简报台词字数 ≤ 180 字且含“先生”、提醒台词 ≤ 40 字、ASR 接口健壮性处理。
2. 在本地配置好真实 `MINIMAX_API_KEY` 后，手动调用一次 `POST /api/voice/tts` 传入 `"先生，晚上好。"` 能生成 `data/voice_cache/*.mp3` 且第二次调用瞬间命中缓存。
3. `GET /api/briefing/today` 返回的口播稿自然流畅、有少年感、结论先行、无播音腔。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（语音模块、缓存/熔断逻辑、台词与人设设计）
2. 怎么验证（pytest 结果、缓存/降级验证、实测情况）
3. 遗留问题（如 `faster-whisper` 模型首次下载注意事项或 MiniMax 接口参数依赖）
```

---

### Prompt P2-3：前后端活人感联调（真实语音、实时遥测、按住说话与主动提醒）
- **投喂对象**：Antigravity（视觉界面）
- **优先级**：P0（基础必做）

```markdown
【背景】
东辰私人生活顾问已完成阶段 1 前端原型（`app/`）及阶段 2 后端服务（`core/`、`modules/`、`voice/`，监听 `http://127.0.0.1:18765`）。
现在需要将前端从 Mock 切换到真实后端，立住“开机先开口、实时语音交互、有分寸主动提醒”的活人感闭环。

【目标】
升级 `app/` 前端，完成与阶段 2 后端的全量对接：
1. **开机仪式真实联调**：
   - 启动时请求 `GET /api/system/health` 和 `GET /api/briefing/today`，在浅色简报段展示真实硬件自检与今日天气/待办。
   - 调用 `POST /api/voice/tts` 播放东辰开机问候与今日简报语音；浏览器若拦截自动播放，在界面中央给出显著且克制的“唤醒东辰”按钮（点击一次即解锁音频并开始播报）；同步滚动展示字幕，并保留“跳过”与“静音”按钮。
2. **WebSocket 实时同步**：
   - 连接 `ws://127.0.0.1:18765/ws/events`，自动断线重连（指数退避），在顶栏实时更新 CPU/内存/网络遥测，后端断连时显示清晰温和的“后端重连中”状态徽章。
   - 联动核心环状态（`idle` / `listening` / `thinking` / `speaking`）。
3. **按住说话语音输入（Push-to-Talk）**：
   - 按住底部麦克风按钮或长按快捷键 `Alt+Space` 调用浏览器 `MediaRecorder` 录音，核心环切为 `listening`；松手上传至 `POST /api/voice/asr`，将识别文本填入输入框（支持用户回车发送或直接自动发送，默认填入并聚焦以便核对）。
   - 处理麦克风权限被拒或 ASR 模型未就绪的友好内联提示（不弹阻塞 Alert）。
4. **主动提醒轻通知卡片**：
   - 收到 WebSocket `reminder` 事件时，在 HUD 右上角以非阻塞卡片展示提醒内容；若 `silent !== true` 且未全局静音，播放对应提醒短语音。
   - 卡片提供 3 个按钮：`知道了`、`推迟 30 分钟`、`今日不再提醒`，点击后调用 `POST /api/reminders/{id}/action` 并给出确认反馈。
5. **保留降级 Mock 模式**：当 URL 带 `?demo=1` 时仍可用阶段 1 Mock 数据演示，方便离线视觉调试。

【输入文件】
- `docs/api-contract.md`
- `app/src/` 现有前端代码
- `PLAN-v2.md`（第 4、5.1–5.4 节）

【输出文件】
- 更新 `app/src/services/api.ts`、`app/src/services/ws.ts`、`app/src/hooks/useVoiceRecorder.ts`、`app/src/hooks/useAudioPlayer.ts`
- 新增 `app/src/components/ReminderToast.tsx`
- 更新 `BootBriefing.tsx`、`DailyHud.tsx` 等联调组件

【约束】
1. 仅修改 `app/` 目录，不要改动后端 Python 文件。
2. 严禁使用浏览器原生 `alert()` / `confirm()`；所有状态与错误均以内联文案或轻通知呈现，说明原因与解决方式。
3. 严禁破坏阶段 1 的对比度（≥ 4.5:1）、键盘可达性、`prefers-reduced-motion` 与热区大小标准。
4. 音频播放队列必须防重叠：新语音开始播放前自动停止上一条音频，并立即同步更新字幕。

【验收标准】
1. 同时启动后端（`127.0.0.1:18765`）与前端（`npm run dev`），打开页面后真实展示本机硬件与天气，东辰自动（或点击一次唤醒后）开口播报今日简报且字幕同步。
2. 通过接口或 1 分钟久坐测试触发提醒，HUD 右上角出现提醒卡片，点击“推迟 30 分钟”网络请求返回 200 且卡片收起。
3. 按住麦克风按钮录音 3 秒松手，前端正确上传并处理返回文本或友好降级提示。
4. 停止后端进程后，前端不白屏崩溃，显示重连状态并在后端重启后自动恢复。
5. `npm run build` 0 报错通过。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（联调模块与新增交互组件）
2. 怎么验证（前后端联调步骤、构建结果、异常/断线测试结果）
3. 遗留问题（如有浏览器自动播放策略或接口字段建议）
```

---

## 阶段 3：功能模块逐个上线

### Prompt P3-1a：长期记忆与用户画像后端引擎
- **投喂对象**：Codex（后端大脑/记忆）
- **优先级**：P0（基础必做）

```markdown
【背景】
东辰私人生活顾问已完成阶段 2 后端与语音基础（`core/`、`voice/`、`data/dongchen.db`）。
现在进入阶段 3 第一个核心业务模块：长期记忆与用户画像，让东辰真正“记得住先生的喜好、忌口、重要日期与聊过的事”，且 100% 本地可控、可查可删。

【目标】
在 `memory/` 目录实现长期记忆与画像引擎，并暴露标准 REST API：
1. **用户画像管理**（`memory/profile.py`）：
   - 读写 `user_profile` 表（字段：称呼、常驻城市、饮食偏好、忌口列表、作息习惯、兴趣标签、自定义备注 JSON）。
   - 接口：`GET /api/profile`、`PATCH /api/profile`。
2. **长期记忆库与 FTS5 检索**（`memory/store.py`）：
   - 读写 `memories` 表（`id`, `category` [preference/taboo/date/event/fact], `content`, `tags`, `importance` 1–5, `source`, `created_at`, `updated_at`）并同步维护 SQLite FTS5 全文索引（支持中文按词/ngram 简单分词以便中文子串稳定召回）。
   - 提供 `search_memories(query: str, limit: int = 8)`：结合 FTS5 匹配度 + `importance` + 最近更新时间召回最相关记忆，并始终附带核心忌口与近 7 天内重要日期。
   - 接口：`GET /api/memories`（支持按分类/关键词筛选）、`POST /api/memories`、`PATCH /api/memories/{id}`、`DELETE /api/memories/{id}`、`DELETE /api/memories`（需传 `confirm=true` 清空全部）、`GET /api/memories/export`（导出完整 JSON）。
3. **对话历史与滚动摘要**（`memory/history.py`）：
   - 持久化保存每轮对话至 `conversations` 表（含 `session_id`, `role`, `content`, `voice_summary`, `created_at`）。
   - 提供 `get_recent_context(session_id, max_turns=10)` 供对话引擎使用。
4. **统一上下文打包函数**（`memory/context.py`）：
   - 提供 `build_memory_context(user_message: str, session_id: str)`，返回结构化字典（画像、召回记忆列表、近期对话历史），供 `MiniMax Code` 的陪聊引擎直接调用。

【输入文件】
- `PLAN-v2.md`（第 3、5.5、7 节）
- `core/db.py`、`core/main.py`、`docs/api-contract.md`

【输出文件】
- `memory/__init__.py`、`memory/profile.py`、`memory/store.py`、`memory/history.py`、`memory/context.py`、`memory/router.py`
- 挂载路由至 `core/main.py`，更新 `docs/api-contract.md`
- `tests/test_memory.py`

【约束】
1. 仅使用 Python 标准库 `sqlite3` 与现有依赖，严禁引入外部向量数据库服务。
2. 中文检索必须可靠：不要只依赖默认空格分词导致“不吃香菜”搜“香菜”查不到（可用 trigram/bigram 分词表或 FTS5 + LIKE 联合兜底）。
3. 删除记忆后必须立即同步从 FTS5 索引移除，确保删除即遗忘。
4. 不修改 `app/` 与 `voice/`。

【验收标准】
1. `pytest tests/test_memory.py` 全通过，覆盖：写入 3 条中文记忆（偏好、忌口、生日）→ 重建数据库连接后精准召回“香菜/忌口”→ 修改与删除后不再召回 → JSON 导出格式正确。
2. `build_memory_context("今晚吃什么", "default")` 能稳定返回包含饮食偏好与忌口的上下文结构。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（数据层、中文召回策略、接口清单）
2. 怎么验证（pytest 与接口实测命令及输出）
3. 遗留问题（如有与对话引擎对接的字段约定）
```

---

### Prompt P3-1b：东辰陪聊对话引擎（记忆注入 + 双版输出 + 自动记事）
- **投喂对象**：MiniMax Code（语音/人设/台词）
- **优先级**：P0（基础必做）

```markdown
【背景】
东辰私人生活顾问已完成 `voice/` 语音与人设模块及 `memory/` 长期记忆引擎。
现在需要实现东辰的核心陪聊大脑 `POST /api/chat`（Tier 1 日常对话链路），让东辰既能自然陪伴聊天、在回复中不着痕迹地记住并运用先生的喜好，又能省钱地控制语音字数。

【目标】
实现东辰对话与记忆抽取链路：
1. **核心对话引擎**（`voice/chat.py`）：
   - 接入 MiniMax 文本对话 API（从 `.env` 读取配置，支持超时 15s 与友好降级）。
   - 调用 `memory.context.build_memory_context(message, session_id)` 将用户画像、召回记忆、最近 10 轮历史拼入提示词，严格应用 `DONGCHEN_SYSTEM_PROMPT`（东辰人设、称呼“先生”、沉稳带少年气、重要事项先说结论）。
   - **双版输出机制**：要求模型或后处理输出两段内容：
     - `reply_text`：展示在屏幕上的完整清晰回答；
     - `voice_text`：供 TTS 播报的精简口语结论（**严格 ≤ 120 字**，去除 Markdown 符号、URL 和冗长列表，自然停顿）。
   - 支持轻量意图分流钩子（识别“设提醒/看简报/吃什么/看资讯/喝水打卡/办事任务”时，预留分派给对应模块的能力，普通聊天走陪聊链路）。
2. **自然语言记忆自动提取**（`voice/memory_extractor.py`）：
   - 当用户消息中出现明确长期信息（如“我不吃香菜”“我住在杭州”“下周五是我妈生日”“我平时喜欢喝美式”）时，异步或轻量提取为候选记忆条目写入 `memory/store.py`（做好去重，避免重复写入同一条喜好），并在响应中返回 `new_memories` 数组以便前端温和提示“东辰记下了：…（可撤销）”。
3. **统一对话接口**（`POST /api/chat`）：
   - 入参：`{ message, session_id?, need_voice?: true }`
   - 出参：`{ reply_text, voice_text, audio_url?, new_memories: [], cards: [], pending_confirmation?: null }`
   - 保存本轮对话至 `memory/history.py`，记录 Token/字数到 `core/cost.py`。

【输入文件】
- `PLAN-v2.md`（第 1、5.5、10 节）
- `voice/persona.py`、`voice/tts.py`、`memory/context.py`、`memory/store.py`、`memory/history.py`、`docs/api-contract.md`

【输出文件】
- `voice/chat.py`、`voice/memory_extractor.py`
- 挂载 `POST /api/chat` 至 `core/main.py`，更新 `docs/api-contract.md`
- `tests/test_chat_engine.py`

【约束】
1. 严禁破坏东辰人设（名称“东辰”、称呼“先生”、无客服腔、不啰嗦）。
2. `voice_text` 必须有硬性截断/清洗兜底：不含 `#`、`*`、代码块、链接，长度始终 ≤ 120 字。
3. 严禁把普通闲聊路由到 Codex CLI；本模块仅调用 MiniMax 文本 API（Tier 1）与本地记忆库（Tier 0）。
4. 自动化测试使用 Mock API，避免无谓额度消耗。

【验收标准】
1. `pytest tests/test_chat_engine.py` 全通过，验证：记忆上下文注入、双版输出清洗（`voice_text` ≤ 120 字且无 Markdown 符号）、明确喜好语句自动抽取并去重入库、API 超时友好降级。
2. 配置真实 Key 后进行 3 轮手工联调：第 1 轮说“我最近戒糖、不吃辣”，第 2 轮问“下午茶推荐什么”，东辰称呼“先生”、自然避开甜食和辣味、并输出精简语音版。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（对话链路、双版输出策略、记忆抽取与去重）
2. 怎么验证（pytest 结果与实测示例）
3. 遗留问题（如有意图路由扩展建议）
```

---

### Prompt P3-2：生活顾问与消费顾问模块
- **投喂对象**：Codex（后端大脑/数据）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问已有底座、语音、记忆与陪聊引擎。现在开发阶段 3 业务模块：生活顾问（吃喝玩乐/路线）与消费顾问（购物比价、订票订酒店、订餐参考）。

【目标】
实现两个独立、可单独验收的生活类顾问模块并接入对话意图分流：
1. **生活顾问**（`modules/life_advisor.py`）：
   - 接口：`POST /api/modules/life/recommend`（参数：`query`, `city?`, `budget?`, `category?` [food/play/route]）。
   - 自动读取 `memory/profile.py` 中的常驻城市与 `memory/store.py` 中的饮食偏好/忌口。
   - 数据源策略：若 `.env` 配置了高德地图 Key（`AMAP_API_KEY`），调用高德 POI 搜索/路径规划 API 获取真实地点与距离；**未配置 Key 时走免 Key 降级方案**（轻量网页检索 + 结合城市与忌口的 MiniMax 结构化整理），确保开箱即用。
   - 输出 3–5 张结构化卡片：`{ name, category, reason, budget_hint, address_hint, map_url, source_type }`（`map_url` 自动拼接高德/百度地图网页直达链接）+ `voice_summary`（≤ 100 字东辰口播）。
2. **消费顾问**（`modules/shopping_advisor.py`）：
   - 接口：`POST /api/modules/shopping/advise`（参数：`query`, `budget?`, `scene?` [goods/hotel/ticket/dining]）。
   - 数据源策略：公开网页检索摘要 + 结构化对比生成（至少给出 2–3 个具体选项、核心优缺点、参考价位、避坑提醒）+ 标准主流平台直达搜索链接（京东/淘宝/携程/12306/美团网页搜索 URL）。
   - 输出结构化对比卡片 + `disclaimer`（固定提醒：“参考信息与链接直达，实时价格、房态与下单请以平台页面为准”）+ `voice_summary`（≤ 100 字）。
3. **意图联动**：在 `voice/chat.py` 的意图分流钩子中注册生活与消费两类意图，使用户直接在聊天框问“今晚吃什么”“300 块买啥鼠标”也能自动返回结构化卡片。

【输入文件】
- `PLAN-v2.md`（第 5.6、5.8、10 节）
- `memory/profile.py`、`memory/store.py`、`voice/chat.py`、`docs/api-contract.md`

【输出文件】
- `modules/life_advisor.py`、`modules/shopping_advisor.py`
- 更新路由挂载（`core/main.py`）、意图挂钩（`voice/chat.py`）、`docs/api-contract.md`
- `tests/test_life_shopping.py`

【约束】
1. 消费顾问严守安全红线：**只做方案对比与平台链接直达，严禁任何自动下单、支付、保存账号密码逻辑**。
2. 所有外部检索/地图请求强制 `timeout=5.0`，失败自动降级并如实标明 `source_type="fallback"`，绝不编造虚假实时票价或库存。
3. 严禁修改 `app/`、`PLAN.md`、`PLAN-v2.md`、`PROMPTS.md`。

【验收标准】
1. `pytest tests/test_life_shopping.py` 全通过，覆盖：记忆忌口自动带入过滤、高德 Key 缺失时自动降级、地图与购物直达 URL 拼接合法性、超时容错。
2. 调用 `POST /api/modules/life/recommend` 与 `POST /api/modules/shopping/advise` 均返回规范 JSON 卡片与 ≤ 100 字语音摘要。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（模块设计、数据源与降级策略、API 列表）
2. 怎么验证（pytest 与实测样例）
3. 遗留问题（如有可选 API Key 申请说明）
```

---

### Prompt P3-3：资讯顾问模块（新闻、比赛、行情）
- **投喂对象**：Codex（后端大脑/数据）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问需要“用户关心什么就推什么”的资讯能力，并与每日简报打通。

【目标】
实现 `modules/news_advisor.py`（资讯顾问模块）：
1. **订阅源与主题管理**：
   - 在 SQLite 新增/维护 `news_subscriptions` 表（`id`, `topic_type` [news/sports/market], `name`, `source_url`, `keywords`, `enabled`）。
   - 内置开箱即用的免 Key 默认预设（中文科技/综合 RSS 源、主流指数/汇率/黄金公开行情接口配置）。
   - 接口：`GET/POST/PATCH/DELETE /api/modules/news/subscriptions`。
2. **资讯拉取、缓存与去重**：
   - 接口：`GET /api/modules/news/feed`（支持 `refresh=true` 强制刷新，默认走 10 分钟本地缓存防限流）。
   - 并发抓取已启用的 RSS 与行情源，单源超时 5s 自动跳过并记录源状态（不拖垮整体响应）。
   - 严格保留真实原始标题、时间与可点击 `url`，行情明确标注时间戳与涨跌幅，**严禁模型编造不存在的新闻或行情数字**。
3. **摘要与每日简报联动**：
   - 提供 `get_top_briefing_news(limit=3)`，供 `modules/briefing.py` 在每日简报中自动带出当日 Top 3 用户关注资讯。
   - 注册聊天意图（如“今天有什么科技新闻”“看看黄金行情”）。

【输入文件】
- `PLAN-v2.md`（第 5.3、5.7、10 节）
- `core/db.py`、`modules/briefing.py`、`docs/api-contract.md`

【输出文件】
- `modules/news_advisor.py`
- 更新 `core/db.py`、`core/main.py`、`modules/briefing.py`、`docs/api-contract.md`、`requirements.txt`
- `tests/test_news_advisor.py`

【约束】
1. 外部请求全部异步并发且单源超时 ≤ 5s；禁止高频轮询外部网站（至少 5–10 分钟缓存）。
2. 每条资讯必须带真实来源名称与原文链接；若所有源均断网不可达，返回最近缓存并标明 `stale: true` 及缓存时间。
3. 不修改 `app/`。

【验收标准】
1. `pytest tests/test_news_advisor.py` 全通过，覆盖：RSS 解析、单源超时跳过、关键词过滤、缓存命中与断网返回旧缓存、每日简报 Top 3 联动。
2. 实测 `GET /api/modules/news/feed` 能拉取到真实条目标题与原文链接。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（订阅表、抓取与缓存逻辑、简报联动）
2. 怎么验证（pytest 与实测拉取结果）
3. 遗留问题（如有不稳定源的替换建议）
```

---

### Prompt P3-4：健康生活模块（喝水、作息、运动打卡与统计）
- **投喂对象**：Codex（后端大脑/数据）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问已有 SQLite `health_logs` 表与主动提醒引擎（`modules/reminders.py`）。现在实现健康生活模块，覆盖喝水打卡、运动记录、作息记录与每日/7 日统计。

【目标】
实现 `modules/health.py` 并联动提醒与对话：
1. **打卡与记录接口**：
   - `POST /api/modules/health/checkin`（类型：`water` 杯数/ml、`exercise` 类型与分钟数、`sleep` 入睡/起床时间、`stretch` 久坐起身活动；支持补录日期）。
   - `DELETE /api/modules/health/checkin/{id}`（支持撤销误点）。
   - `GET /api/modules/health/summary?days=7`：返回今日目标进度（默认每日 8 杯水、运动 30 分钟、久坐活动 4 次，目标可在 `settings` 配置）以及最近 7 天每日汇总数组。
2. **与主动提醒联动**：
   - 当用户收到久坐提醒并点击“起身活动了”或完成一次 `stretch` 打卡时，自动记一条健康记录并重置久坐计时。
   - 若到达设定喝水检查点（如 15:00）当日喝水不足目标一半，可在非免打扰时段发一条温和喝水提醒（遵守冷却与防打扰规则）。
3. **对话自然语言打卡**：
   - 接入 `voice/chat.py` 意图识别（如“刚喝了一杯水”“今天慢跑了 25 分钟”），直接落库并由东辰给出简短带少年气的正向反馈。

【输入文件】
- `PLAN-v2.md`（第 5.9 节）
- `core/db.py`、`modules/reminders.py`、`voice/chat.py`、`docs/api-contract.md`

【输出文件】
- `modules/health.py`
- 更新 `core/main.py`、`modules/reminders.py`、`voice/chat.py`、`docs/api-contract.md`
- `tests/test_health.py`

【约束】
1. 数据全存本地 SQLite `health_logs`，不上传云端。
2. 严禁说教式健康警告；文案温和克制。
3. 不修改 `app/`。

【验收标准】
1. `pytest tests/test_health.py` 全通过，覆盖：喝水/运动/作息打卡、撤销误点、7 日汇总统计、与提醒联动重置计时。
2. 实测通过 `POST /api/chat` 说“喝了一杯水”，`GET /api/modules/health/summary` 今日喝水杯数即时 +1。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（接口、统计口径、提醒与聊天联动）
2. 怎么验证（pytest 与联调结果）
3. 遗留问题
```

---

### Prompt P3-5：办事能力（受控三家 CLI 路由）与系统管家模块
- **投喂对象**：Codex（后端大脑/调度）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问定位以生活为主，但保留“办事能力”（受控调用本机 `mcode` / `codex` / `agy` CLI）与“系统管家”（硬件、白名单软件启停、安全目录文件整理、定时任务）作为可靠底座。
安全与成本红线极其严格：绝不乱烧 Codex 额度、绝不误删用户文件、绝不未经确认执行破坏性操作。

【目标】
实现 `modules/task_router.py`（办事能力）与 `modules/sysadmin.py`（系统管家）：
1. **受控办事路由器**（`modules/task_router.py`）：
   - 实现三级任务分级：
     - Tier 0：本地 Python/SQLite 直接完成（0 token）；
     - Tier 1：日常查资料/写短文案走 MiniMax API；
     - Tier 2：需要本机执行复杂编码/脚本/多步生成时，按类型推荐路由对象（`codex` / `mcode` / `agy`），**绝不直接启动子进程**，而是生成 `pending_task`（含任务 ID、目标工具、完整命令摘要、预计耗时、今日剩余预算）返回前端等待确认。
   - `POST /api/modules/tasks/{task_id}/confirm`：校验当日预算未超限（默认 Codex 日上限 5 次，读取 `settings`）后，用 `asyncio.create_subprocess_exec` 异步启动子进程，强制超时 `120s`，实时通过 WebSocket 推送 `task_progress` 日志，完成后写入 `cost_ledger` 并返回结果摘要与产出文件路径。
   - `POST /api/modules/tasks/{task_id}/cancel`：允许执行前取消或执行中强杀子进程（含进程树清理）。
   - `GET /api/modules/tasks`：查看任务历史与状态。
2. **安全系统管家**（`modules/sysadmin.py`）：
   - **白名单软件启停**：`GET /api/modules/sysadmin/apps`、`POST /api/modules/sysadmin/apps/action`（`start` / `stop`）。只允许操作 `settings` 中明确配置的白名单应用；停止应用前需二次确认标记 `confirmed=true`。
   - **安全文件整理（强制 Dry-Run + 可回滚）**：
     - `POST /api/modules/sysadmin/files/preview`：输入目标目录与整理规则（如按后缀分类：文档/图片/压缩包），校验目录**严禁命中系统保护路径**（`C:\Windows`、`Program Files`、`Program Files (x86)`、用户根目录直接整盘、`AppData` 等），生成 `plan_id` 与逐条 `src -> dst` 预览清单，不触碰磁盘。
     - `POST /api/modules/sysadmin/files/apply`：凭 `plan_id` 与 `confirmed=true` 才执行移动（禁止任何永久删除），将操作明细存入 SQLite `file_op_logs`。
     - `POST /api/modules/sysadmin/files/rollback/{plan_id}`：按操作日志一键撤销还原文件位置。
   - **定时任务管理**：复用 `APScheduler` 提供只读查看与安全启停接口 `GET /api/modules/sysadmin/jobs`。

【输入文件】
- `PLAN-v2.md`（第 5.10、5.11、10 节）
- `core/db.py`、`core/cost.py`、`core/ws.py`、`docs/api-contract.md`

【输出文件】
- `modules/task_router.py`、`modules/sysadmin.py`
- 更新 `core/db.py`、`core/main.py`、`voice/chat.py`、`docs/api-contract.md`
- `tests/test_tasks_sysadmin.py`

【约束】
1. 严禁使用 `shell=True` 执行命令，防止命令注入；子进程全部用参数数组 `create_subprocess_exec`。
2. 严禁在代码中包含永久删除文件（`os.remove` / `shutil.rmtree` 清理用户目录）或清空回收站操作。
3. 自动化测试中对 CLI 调用使用安全替身命令（如 `python -c "print('ok')"`），不得消耗真实三家智能体额度。
4. 不修改 `app/`。

【验收标准】
1. `pytest tests/test_tasks_sysadmin.py` 全通过，覆盖：Tier 2 任务必须确认才执行、预算超限拦截、超时自动终止、系统保护目录拒绝整理、文件整理 Dry-Run 预览→应用→一键回滚后目录恢复原样、非白名单软件拒绝操作。
2. `docs/api-contract.md` 同步补全所有接口契约。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（分级路由、安全防护、文件回滚机制）
2. 怎么验证（pytest 覆盖项与实测命令结果）
3. 遗留问题（如 Windows 下 CLI 可执行文件路径探测注意点）
```

---

### Prompt P3-6：阶段 3 全部功能面板与交互前端集成
- **投喂对象**：Antigravity（视觉界面）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问阶段 3 的后端业务模块已全部完成（长期记忆、陪聊、生活/消费顾问、资讯顾问、健康打卡、办事任务路由、系统管家），接口契约已更新在 `docs/api-contract.md`。
现在需要把这些真实能力清晰、克制地集成进 `app/` 前端界面，保持“基础功能完备、视觉整洁不杂乱”。

【目标】
在 `app/` 现有日常 HUD 中，以**右侧渐进披露抽屉 + 对话内结构化卡片**的方式接入全部阶段 3 功能：
1. **对话区卡片渲染**（`app/src/components/cards/`）：
   - **生活/消费推荐卡片**：展示名称、推荐理由、预算/避坑提示、地图/平台直达外链按钮、参考免责说明。
   - **记忆新增提示条**：当回复返回 `new_memories` 时，在消息下方温和显示“东辰记住了：…”，附带一键“撤销”按钮。
   - **办事任务确认卡与进度卡**：当返回 `pending_confirmation` 时，醒目展示拟调用的智能体、任务摘要、今日剩余次数，提供“确认执行 / 取消”；执行中订阅 WebSocket `task_progress` 实时展示进度与“中止任务”按钮。
2. **右侧功能抽屉（不破坏主 HUD 简洁感）**：
   - **记忆档案 Tab**：查看/编辑用户画像（称呼、城市、忌口、作息）；搜索/新增/编辑/删除单条记忆；导出 JSON。
   - **资讯与简报 Tab**：查看按主题分组的资讯流（带来源与外链）、增删关注主题/关键词、一键刷新、一键重播今日简报。
   - **健康打卡 Tab**：今日喝水/运动/久坐活动进度条 + 一键打卡与撤销 + 7 日简明趋势列表。
   - **系统管家 Tab**：硬件实时详情、白名单软件启停按钮（停止带二次确认）、文件整理工具（选目录 → 先展示 Dry-Run 预览清单 → 确认执行 → 一键撤销回滚）、提醒列表管理。

【输入文件】
- `docs/api-contract.md`
- `app/src/` 现有代码
- `PLAN-v2.md`（第 4、5.5–5.11 节）

【输出文件】
- `app/src/components/DrawerPanel.tsx`
- `app/src/components/panels/MemoryPanel.tsx`、`NewsPanel.tsx`、`HealthPanel.tsx`、`SysAdminPanel.tsx`
- `app/src/components/cards/RecommendCard.tsx`、`TaskConfirmCard.tsx`、`MemoryNoticeBar.tsx`
- 更新 `app/src/services/api.ts`、`app/src/components/DailyHud.tsx`、`app/src/components/ChatPanel.tsx`

【约束】
1. 仅修改 `app/` 目录，不改动后端代码。
2. 保持视觉克制：主 HUD 默认仍只有核心环、顶栏简要读数、对话区和输入框；复杂管理界面全部收纳在可开关抽屉内，且所有列表均提供清晰的空状态引导。
3. 严守无障碍与交互规范：全部文字对比度 ≥ 4.5:1；按钮动词开头说清结果（如“保存偏好”“预览整理方案”“撤销此次整理”，不用含糊的“提交”）；破坏性操作（清空记忆、停止软件）必须带内联二次确认与取消键；继续保持 `prefers-reduced-motion` 支持与键盘操作。
4. 严禁直接把文件整理做成无预览一键执行。

【验收标准】
1. `npm run build` 0 报错通过，TypeScript 严格类型检查无错误。
2. 联调验证以下 5 条端到端路径均可跑通：
   - 聊天触发记忆自动写入 → 在记忆抽屉可见 → 删除后刷新消失；
   - 问“今晚吃什么” → 渲染生活推荐卡片并可点击外链；
   - 资讯抽屉可添加关键词并刷新；
   - 健康抽屉点击“喝水 +1”后进度条实时增长并可撤销；
   - 系统管家输入测试临时目录 → 先展示 Dry-Run 预览 → 点击应用 → 点击回滚恢复原状。
3. 对比度脚本校验新增样式无低于 4.5:1 的色对。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（新增卡片与 4 个抽屉面板清单）
2. 怎么验证（构建、对比度检查、5 条端到端路径实测结果）
3. 遗留问题
```

---

## 阶段 4：打包交付与设置页

### Prompt P4-1：设置页与用户控制中心
- **投喂对象**：Antigravity（视觉界面）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问已具备完整基础功能，进入阶段 4 打包交付准备。现在需要补齐清晰、可靠、一目了然的“设置中心”，让先生可以完全掌控东辰的称呼、提醒分寸、语音成本预算、开机自启与隐私数据。

【目标】
在 `app/` 实现设置面板/弹窗（`SettingsModal.tsx` 或独立设置视图），对接 `GET/PATCH /api/settings`、`GET /api/cost/summary` 与开机自启接口：
1. **基础与人设设置**：称呼（默认“先生”）、常驻城市、问候风格（沉稳/偏轻松）、是否每次开机播放简报仪式。
2. **提醒与防打扰设置**：免打扰起止时段（默认 `23:30–08:00`）、全屏应用自动静默开关、各类提醒独立开关与频率（久坐阈值、喝水间隔、深夜提醒时间）。
3. **语音与音色设置**：语音播报总开关、语速微调（`0.85–1.15`，默认 `1.0`）、音色展示（默认锁定 `male-qn-jingying` 精英青年，附带一键试听按钮）、离线语音识别模型状态展示。
4. **成本与额度仪表盘**：可视化展示当日/本月 MiniMax TTS 已用字数与预算进度条（支持修改日上限，默认 3,000 字）、当日三家智能体 CLI 调用次数与 Codex 日上限设置。
5. **系统与隐私设置**：开机自启开关（对接后端/桌面壳接口）、白名单软件路径管理、API Key 配置状态提示（仅展示“已配置/未配置”，绝不回显明文密钥，支持更新保存）、数据目录位置提示与“导出全部记忆”。

【输入文件】
- `docs/api-contract.md`
- `app/src/` 现有代码
- `PLAN-v2.md`（第 5.12、10 节）

【输出文件】
- `app/src/components/SettingsModal.tsx` 及子分组组件
- 更新 `app/src/services/api.ts`、`app/src/components/DailyHud.tsx`

【约束】
1. 仅修改 `app/`，如发现后端缺少某个设置字段，在验收报告中明确列出，不要擅改后端。
2. 表单体验遵循清晰原则：优先用开关/分段选择/步进器减少打字，动态校验输入合法性（如预算上限、时间格式），修改后清晰提示“已保存”并支持重置为默认值。
3. 严禁在前端明文展示或缓存用户真实 API Key；密码/Key 输入框采用掩码输入且不预填明文。
4. 遵循对比度 ≥ 4.5:1、键盘可达与 Esc 关闭弹层。

【验收标准】
1. `npm run build` 0 报错通过。
2. 在设置页修改免打扰时段、TTS 日预算、久坐分钟数并保存，刷新页面后配置持久化生效。
3. 成本仪表盘正确渲染当日 TTS 字数与智能体调用次数；点击试听语音可播放缓存短句。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（5 个设置分组与交互细节）
2. 怎么验证（构建与配置持久化实测）
3. 遗留问题（如有需阶段 4 打包壳补充的桥接项）
```

---

### Prompt P4-2：Tauri v2 Windows 桌面打包 + 托盘驻留 + 开机自启 + 端到端验收脚本
- **投喂对象**：Codex（后端大脑/打包与系统集成）
- **优先级**：P1（基础必做）

```markdown
【背景】
东辰私人生活顾问的前端（`app/`）与后端（`core/`、`voice/`、`memory/`、`modules/`）均已验收通过。
现在需要完成阶段 4 最终交付：使用 Tauri v2 打包成 Windows 桌面安装包，实现双击即用、托管 Python 后端生命周期、系统托盘驻留、可控开机自启，并提供一键冒烟验收脚本。

【目标】
1. **后端生产模式适配**：
   - 更新 `core/main.py`：生产模式下直接托管 `app/dist/` 静态资源或由 Tauri 加载前端构建产物，确保零跨域问题。
   - 补齐开机自启设置接口（Windows 注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 写入/删除 `DongchenAdvisor` 启动项，及只读查询状态）。
   - 补齐 `GET/PATCH /api/settings` 所需全部字段（对接 P4-1 设置页）及优雅退出接口。
2. **Tauri v2 桌面外壳**（`desktop/`）：
   - 初始化 Tauri v2 项目（配置应用名“东辰 · 私人生活顾问”、窗口默认尺寸 `1280×800`、最小尺寸 `1024×700`、支持全屏与常规窗口切换）。
   - **后端生命周期托管**：桌面程序启动时自动在后台静默拉起本地 Python FastAPI 后端（无黑框窗口 `CREATE_NO_WINDOW`），等待 `127.0.0.1:18765/api/system/health` 就绪；桌面程序退出时**彻底清理后端进程**，绝不留僵尸进程。
   - **系统托盘**：点击窗口关闭按钮默认隐藏至系统托盘（保留后台提醒能力）；托盘右键菜单含：`打开东辰`、`播报今日简报`、`静音/取消静音`、`退出程序`。
   - **打包脚本**：提供可重复执行的 Windows 构建脚本 `scripts/build-windows.ps1`（依次构建前端 `app/dist` → 准备嵌入式 Python 运行时或打包后端可执行文件 → 执行 Tauri NSIS 构建生成安装程序）。
3. **开发一键启动与全量冒烟验收脚本**：
   - `scripts/dev.ps1`：一键拉起前后端开发服务。
   - `scripts/smoke_test.py`：端到端冒烟验证脚本（检测健康接口、简报、记忆读写删、提醒、生活/资讯/健康、文件整理 Dry-Run 与回滚、成本账本，输出清晰 PASS/FAIL 报告）。
   - 更新根目录 `README.md`（环境要求、`.env` 配置说明、开发启动、打包构建、常见问题排查）。

【输入文件】
- `PLAN-v2.md`（第 3、5.12、7、10 节）
- `app/`、`core/`、`voice/`、`memory/`、`modules/`、`docs/api-contract.md`

【输出文件】
- `desktop/`（完整 Tauri v2 配置与 Rust 宿主源码）
- `scripts/dev.ps1`、`scripts/build-windows.ps1`、`scripts/smoke_test.py`
- 更新 `core/main.py`、`modules/sysadmin.py`（注册表自启辅助）、`README.md`

【约束】
1. 若当前机器缺少 Rust/Tauri CLI 工具链，不得破坏现有仓库代码；需明确检测依赖并在脚本与验收报告中给出精确安装命令，先确保后端托管逻辑、注册表自启单元测试与 `smoke_test.py` 全部通过。
2. 注册表开机自启仅操作当前用户 `HKCU`，严禁要求管理员权限（UAC）或写入 `HKLM`。
3. 进程清理必须验证：退出桌面应用后，端口 `18765` 与对应 Python 子进程完全释放。
4. 不修改 `PLAN.md`、`PLAN-v2.md`、`PROMPTS.md`。

【验收标准】
1. 运行 `python scripts/smoke_test.py` 全部基础模块检查项 PASS。
2. 开机自启开关单元测试/实测通过（开启写入 `HKCU\...\Run`，关闭后该键值彻底删除）。
3. 在具备 Rust/Tauri 工具链环境下执行 `scripts/build-windows.ps1` 成功产出 Windows 安装包，双击启动无黑框、托盘菜单可用、退出无僵尸进程。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（Tauri 外壳、进程托管、托盘与自启、验收脚本）
2. 怎么验证（`smoke_test.py` 结果、构建情况、进程清理验证）
3. 遗留问题（如本机工具链缺口或首包体积优化建议）
```

---

## 阶段 5（可选 · P2 炫酷增强，全部基础功能验收后再执行）

### Prompt P4-3：视觉氛围精修与高阶动效升级（致敬《ai的视觉"活人感"》）
- **投喂对象**：Antigravity（视觉界面）
- **优先级**：P2（可选增强，**仅在 P1-1 至 P4-2 全部验收通过后投喂**）

```markdown
【背景】
东辰私人生活顾问的全部基础功能（阶段 1–4）已稳定跑通并验收交付。
现在进入 P2 炫酷增强阶段，在**零破坏现有功能与无障碍底线**的前提下，全面强化致敬《ai的视觉"活人感"》的桌面视觉质感与仪式感。

【目标】
升级 `app/` 视觉表现层：
1. **浅色开机简报段电影级精修**：
   - 增加克制的浅灰白细线工程网格背景、四角定位准星框、红/橙色强调分割线。
   - 左右分栏遥测参数（`CORE PROFILE` / `CAPABILITY LEVEL` / `CHANNELS` / `MEMORY` / `NETWORK` / `SECURE LINK`）按序逐项刷出（数据全部绑定真实后端自检值，不做假数据）；底部增加滚动时间码。
2. **深色日常 HUD 与高阶莫比乌斯环核心**：
   - 将中央 `CoreRingCanvas` 升级为更细腻的立体莫比乌斯环轨迹与流动光点（Canvas 2D 高帧率优化或轻量 WebGL，保持独立空闲时 GPU/CPU 占用低）。
   - 接入 Web Audio API `AnalyserNode`，让东辰说话（`speaking`）时核心环随真实语音音量平滑呼吸律动。
   - 顶栏/侧边增加轻量实时硬件动态折线图（CPU/内存近 60 秒趋势）与红橙强调微光点。
3. **细节氛围与节日彩蛋**：
   - 支持开关“低功耗/简洁视觉模式”（一键切回基础静态环）。
   - 根据简报接口返回的特殊节日字段（如平安夜、春节），在开机简报页添加极克制的单点节日微视觉标记。

【输入文件】
- `PLAN-v2.md`（第 4、6 节）
- `app/src/` 现有完整前端代码

【输出文件】
- 升级 `app/src/components/BootBriefing.tsx`、`app/src/components/CoreRingCanvas.tsx`、`app/src/components/DailyHud.tsx` 及新增 `TelemetrySparkline.tsx`
- 更新 `docs/ui-tokens.md`

【约束】
1. **严禁破坏任何已有功能**：聊天、语音、字幕、提醒卡片、4 个功能抽屉、设置页全部交互保持 100% 正常。
2. **性能红线**：待机状态下前端渲染帧率流畅且单核 CPU 占用合理；页面最小化到托盘或 `document.hidden === true` 时必须自动暂停 `requestAnimationFrame` 动画循环，零空转耗电。
3. **无障碍红线不可退让**：新增网格、光点与折线图严禁降低文字可读性，正文与标签对比度继续保持 ≥ 4.5:1；`prefers-reduced-motion: reduce` 或开启简洁模式时自动关闭所有装饰动画与音频律动；开机动画仍可一键跳过。
4. 仅修改 `app/` 与 `docs/ui-tokens.md`。

【验收标准】
1. `npm run build` 0 报错通过，原有端到端功能全部回归正常。
2. 开机简报视觉呈现浅色工程简报感，日常 HUD 呈现深色莫比乌斯环 + 实时折线图，东辰说话时核心环随语音节奏律动。
3. 切换标签页或最小化窗口时，动画循环暂停；开启系统减少动态效果后自动降级静帧；对比度校验脚本全部通过（≥ 4.5:1）。

【完成后请输出简短验收报告】
按以下三段输出：
1. 做了什么（视觉精修点、音频律动与折线图实现、低功耗策略）
2. 怎么验证（构建、回归验证、隐藏页暂停与对比度检查结果）
3. 遗留问题
```
