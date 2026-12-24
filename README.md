# 东辰 · 私人生活顾问（Dongchen Advisor）

> 运行在 Windows 本机的私人生活 AI 顾问——**他先开口，而不是等你发问**。  
> 以居中 2.5D 灰度圆角方块地球仪与无边框三段圆弧 HUD 为视觉载体，融合实时语音播报、每日简报、主动提醒、SQLite 长期记忆、吃喝玩乐/消费/资讯/健康生活模块，以及受控的本地系统管家与智能体办事能力。

![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5-003B57?logo=sqlite&logoColor=white)

> 注：本仓库原名 `jingzhao-advisor`（v1.0 立项代号「景照」），自 v2.0 架构起已正式更名为 **东辰（`dongchen-advisor`）**。视觉灵感致敬抖音作者 VIZOR 的《ai的视觉"活人感"》。

---

## 界面预览

| 主界面 · 2.5D 地球仪圆弧 HUD 与任务确认卡 | 右侧无边框抽屉 · 系统管家与安全文件整理预览 |
| :---: | :---: |
| ![主界面与对话富卡片](docs/shots/stage3-01-chat-cards.png) | ![系统管家与文件整理预览](docs/shots/stage3-05-sysadmin-preview.png) |

| 打开直达主界面 · 球面唤醒提示与遥测外弧 | 健康生活打卡与 7 日趋势抽屉 |
| :---: | :---: |
| ![打开直达深色主界面](docs/shots/arc-01-main-1920x1080.png) | ![健康打卡抽屉](docs/shots/stage3-04-health-drawer.png) |

---

## 核心特性

### 1. 「活人感」人设与语音体验
- **固定人设**：称呼用户为「先生」，沉稳靠谱、言简意赅、带一点少年气；重要事项先说结论，无客服套话。
- **双版输出策略**：语音播报只念精简口语结论（简报 ≤ 180 字、对话 ≤ 120 字、提醒 ≤ 40 字），屏幕同步展示完整文本与结构化卡片。
- **MiniMax TTS + 缓存 + 优雅降级**：锁定 `male-qn-jingying`（`speed=1.0`、`pitch=0`），高频台词按 SHA256 本地缓存实现零重复计费；断网、缺 Key 或达到日/月预算上限时自动降级为 `pyttsx3` 本地语音或纯字幕模式。
- **离线语音输入（ASR）**：按住麦克风按钮或 `Alt+Space` 录音，通过本机 `faster-whisper` 离线转写，无后台常驻监听。

### 2. 无边框三段圆弧 HUD 与 2.5D 地球仪核心
- **居中 2.5D 方块地球仪**：单 Pass WebGL1 着色器 + Canvas 2D 降级，支持 `idle`（缓转待机）、`listening`（聆听微聚）、`thinking`（经纬流波）、`speaking`（径向呼吸浮动）四态方块动力学与唤醒涟漪。
- **三段真圆弧无边框布局**：上半弧承载遥测与无选项卡导航，右半弧承载错落对话流与富卡片，下半弧承载实时字幕、快捷胶囊与语音/文本输入，左半边完整留空。
- **无障碍底线**：全界面文字与控件对比度经自动脚本校验均 ≥ 4.5:1（WCAG AA），完整保留 `:focus-visible` 焦点环，并支持 `prefers-reduced-motion` 自动静止降级。

### 3. 多功能生活顾问与本地管家（阶段 1–3 已完成）

| 模块 | 核心能力 | 降级与安全设计 |
|---|---|---|
| **每日简报** | 时段/节日问候、实时天气与穿衣建议、CPU/内存/磁盘/GPU/网络自检、今日待办与资讯摘要 | 默认免 Key Open-Meteo（支持和风天气）；单源超时 5s 不阻塞启动 |
| **主动提醒引擎** | 久坐监测（Win32 键鼠空闲检测）、晚睡提醒、喝水与单次/每日/每周日程提醒 | 免打扰时段、全屏游戏/视频自动静默，同类 45 分钟冷却防打扰 |
| **陪聊与长期记忆** | 多轮对话注入用户画像与记忆，自动抽取偏好/忌口/日期/事件，支持抽屉内增删改查与 JSON 导出 | 疑问句/假设句不误记；单条记忆可一键撤销，缺 Key 走本地记忆兜底 |
| **生活顾问** | 吃喝玩乐与路线建议，自动避开画像中已记录的忌口，附高德地图搜索直达链接 | 可选配置 `AMAP_API_KEY` 接入高德 POI；未配置时自动提供免 Key 通用建议 |
| **消费顾问** | 购物/酒店/票务/餐饮三档方案对比与主流平台搜索直达链接（京东/淘宝/携程/12306/美团） | **只给建议与跳转链接，绝不自动下单或触碰支付** |
| **资讯顾问** | 订阅管理（新闻/赛事/行情）、多 RSS 并发抓取与 10 分钟缓存 | 单源超时跳过，断网自动回退旧缓存并标注 `stale` |
| **健康生活** | 喝水、运动、拉伸、睡眠一键打卡/补录、误点撤销与近 7 日趋势统计 | 全量存于本地 SQLite `health_logs` |
| **受控办事能力** | 分层任务路由：Tier 0 本地处理 → Tier 1 对话模型 → Tier 2 本机 CLI（`codex` / `mcode` / `agy`） | Tier 2 必须经 `pending_confirmation` 二次确认、固定参数执行、120s 超时与预算限额 |
| **系统管家** | 3 秒实时硬件遥测、白名单软件启停、安全目录文件归类整理、后台调度作业查看 | 停软件需二次确认；文件整理强制 **Dry-Run 预览 → 确认执行 → 一键回滚**，严禁永久删除与触碰系统/用户根目录 |

---

## 技术架构

```text
┌───────────────────────────────────────────────────────────────────┐
│  前端界面 app/（React 18 + TypeScript + Vite + CSS Modules）        │
│  · 2.5D 地球仪引擎（WebGL1 / Canvas 2D）· 圆弧布局引擎               │
│  · 对话富卡片（生活 / 消费 / 资讯 / 健康 / 记忆提示 / 任务确认）       │
│  · 右侧无边框渐进披露抽屉（记忆 / 资讯 / 健康 / 管家）                 │
└──────────────────────────┬───────────────────────▲────────────────┘
                           │ REST /api/*           │ WebSocket /ws/events
                           ▼                       │（telemetry / reminder / task_progress）
┌───────────────────────────────────────────────────────────────────┐
│  本地后端 core/（FastAPI + Uvicorn @ 127.0.0.1:18765 + APScheduler）│
├──────────────────────────┬───────────────────────┬────────────────┤
│  voice/（语音与对话）      │  memory/（长期记忆）    │  modules/（业务）│
│  · MiniMax TTS + 缓存    │  · 用户画像 profile    │  · 遥测 & 简报  │
│  · faster-whisper ASR    │  · FTS5 全文记忆库     │  · 提醒引擎     │
│  · MiniMax 对话与记忆提取 │  · 会话历史 & JSON 导出 │  · 生活/消费/资讯│
│                          │                       │  · 健康/办事/管家│
└──────────────────────────┴───────────┬───────────┴────────────────┘
                                       ▼
                     data/dongchen.db（SQLite WAL + FTS5）
                     data/voice_cache/（SHA256 音频缓存）
```

---

## 目录结构

```text
dongchen-advisor/
├── README.md                 # 项目说明与快速启动指南
├── requirements.txt          # Python 后端依赖
├── .env.example              # 环境变量配置模板（绝不提交真实 .env）
├── .gitignore                # 忽略密钥、运行数据、缓存与构建产物
├── app/                      # 前端应用（React 18 + TS + Vite）
│   ├── src/
│   │   ├── components/       # DailyHud、GlobeCore、ChatPanel、DrawerPanel、cards/、panels/
│   │   ├── lib/              # globeEngine.ts（2.5D 地球仪）、arcGeometry.ts（圆弧布局）
│   │   ├── assets/motion/    # 动效曲线、唤醒涟漪素材与动效规范
│   │   ├── hooks/            # useAudioPlayer、useVoiceRecorder
│   │   ├── services/         # REST API 封装与 WebSocket 客户端
│   │   ├── styles/           # 语义色阶 Token 与全局样式
│   │   └── types/            # TypeScript 数据契约（dongchen.ts）
│   └── globe/                # 原始 2.5D 地球仪独立原型（保留参考）
├── core/                     # FastAPI 应用入口、配置、SQLite 初始化、成本账本、WS Hub
├── voice/                    # 东辰人设、台词引擎、MiniMax TTS/对话、本地 ASR、记忆提取
├── memory/                   # 用户画像、FTS5 长期记忆库、会话历史与导出路由
├── modules/                  # 遥测、每日简报、提醒引擎、生活/消费/资讯/健康、办事路由、系统管家
├── tests/                    # pytest 单元测试与阶段冒烟脚本
└── docs/
    ├── api-contract.md       # 前后端 REST & WebSocket 接口契约
    ├── ui-tokens.md          # 语义色阶与 WCAG 对比度实测记录
    ├── shots/                # 各阶段无头浏览器实测截图
    ├── planning/             # 产品规划书（PLAN-v2.md、PLAN.md）与分阶段提示词（PROMPTS.md）
    ├── tasks/                # 各阶段开发任务书归档（TASK-*.md）
    └── reports/              # 各阶段验收报告归档
```

---

## 快速开始

### 环境要求
- **操作系统**：Windows 10 / 11（久坐与全屏静默检测依赖 Win32 API；核心接口亦支持跨平台运行与降级）
- **Python**：3.11 或以上
- **Node.js**：18 或以上

### 1. 克隆仓库

```powershell
git clone git@github.com:usmmc/dongchen-advisor.git
cd dongchen-advisor
```

### 2. 配置后端并启动（窗口 1）

```powershell
# 创建并激活虚拟环境
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

# 复制环境变量模板（零 Key 也可直接启动运行）
Copy-Item .env.example .env

# 启动本地后端服务（仅监听 127.0.0.1:18765）
.\.venv\Scripts\python.exe -m uvicorn core.main:app --host 127.0.0.1 --port 18765
```

> 首次使用离线语音输入（ASR）时，`faster-whisper` 会按 `ASR_MODEL` 自动下载对应模型（`small` 约 460 MB）；不录音也可全程纯文字使用。

### 3. 启动前端界面（窗口 2）

```powershell
cd app
npm install
npm run dev
```

### 4. 打开应用
- **完整前后端联调模式**：`http://127.0.0.1:5173/`
- **纯前端离线演示模式（Mock 数据，无需启动后端）**：`http://127.0.0.1:5173/?demo=1`
- 首次进入若浏览器拦截音频自动播放，点击地球仪下方的「唤醒东辰」即可解锁当前会话语音。

---

## 环境变量说明

完整模板见 [`.env.example`](.env.example)。**所有外部 API Key 均非必填**，未配置时自动按如下规则降级：

| 变量名 | 默认值 | 说明 | 未配置时的降级行为 |
|---|---|---|---|
| `CITY` | `昆明` | 天气简报与生活推荐默认城市 | 使用内置国内常见城市经纬度映射 |
| `QWEATHER_HOST` / `QWEATHER_KEY` | 空 | 和风天气专属域名（不含协议）与 API Key | 自动改用免 Key Open-Meteo 实时天气 |
| `AMAP_API_KEY` | 空 | 高德 Web 服务 Key（生活顾问 POI） | 返回免 Key 通用建议 + 高德地图跳转链接 |
| `MINIMAX_API_KEY` / `MINIMAX_GROUP_ID` | 空 | MiniMax 语音（TTS）与对话（Chat）密钥 | TTS 降级为 `pyttsx3`/纯字幕；对话降级为本地记忆兜底回复 |
| `MINIMAX_TTS_MODEL` / `MINIMAX_TTS_URL` | `speech-02-hd` | MiniMax TTS 模型与自定义接口地址 | 使用官方默认端点 |
| `MINIMAX_CHAT_MODEL` / `MINIMAX_CHAT_URL` | `MiniMax-M3` | MiniMax 文本对话模型与自定义接口地址 | 使用官方默认端点 |
| `TTS_SPEED` | `1.0` | 语音播报语速 | — |
| `ASR_MODEL` | `small` | 本地 `faster-whisper` 模型规模 | 仅在触发录音时按需加载 |
| `DND_START` / `DND_END` / `SLEEP_AT` | `23:30` / `08:00` / `23:30` | 免打扰时段与晚睡提醒时间 | — |
| `SEDENTARY_MINUTES` / `COOLDOWN_MINUTES` | `50` / `45` | 久坐提醒阈值与同类提醒冷却分钟数 | — |
| `*_ENABLED` | `true` | `SEDENTARY` / `SLEEP` / `WATER` / `SCHEDULE` 提醒开关 | — |
| `TTS_DAILY_LIMIT` / `TTS_MONTHLY_LIMIT` / `CODEX_DAILY_LIMIT` | `3000` / `90000` / `5` | 语音日/月计费字数上限与 Codex 日调用上限 | 达 80% 提示预警，超限自动拒绝/降级 |

---

## 安全与隐私边界

- **纯本地数据存储**：后端仅绑定回环地址 `127.0.0.1:18765`，记忆库、对话历史、健康打卡与语音缓存全部保存在本地 `data/` 目录（已在 `.gitignore` 中忽略）。
- **只建议、不代付**：消费与生活顾问只输出结构化对比与主流平台搜索链接，绝不自动下单或保存支付凭据。
- **办事任务二次确认**：触发本机 CLI（`codex` / `mcode` / `agy`）前必须生成 `pending_confirmation` 确认卡，用户确认后以固定 `argv` 启动子进程（杜绝 Shell 注入），并受 120 秒超时与预算上限保护。
- **可回滚的文件整理**：系统管家禁止操作 `Windows`、`Program Files` 及当前用户主目录根路径，整理前强制生成 Dry-Run 移动预览并写入 `file_op_logs`，随时支持一键回滚，严禁自动永久删除文件。

---

## 开发测试与校验

```powershell
# 后端单元测试（全部使用隔离临时数据库与 Mock，零 API 额度消耗）
.\.venv\Scripts\python.exe -m pytest -q

# 后端静态代码检查
.\.venv\Scripts\python.exe -m ruff check core memory modules voice tests

# 前端类型检查与生产构建
cd app
npm run build
```

---

## 路线图

- [x] **阶段 1**：居中 2.5D 地球仪 HUD 原型与语义色阶 Token
- [x] **阶段 2**：FastAPI 本地大脑、硬件自检、天气简报、主动提醒引擎、MiniMax TTS/缓存与离线 ASR
- [x] **阶段 3**：SQLite FTS5 长期记忆、陪聊引擎、生活/消费/资讯/健康顾问、受控办事路由、系统管家与无边框三段圆弧 HUD 集成
- [ ] **阶段 4**：完整可视化设置中心（免打扰、预算阈值、白名单软件、开机自启）、Tauri v2 Windows 桌面安装包与系统托盘托管

---

## 相关文档

- **接口契约**：[`docs/api-contract.md`](docs/api-contract.md)
- **视觉 Token 与对比度规范**：[`docs/ui-tokens.md`](docs/ui-tokens.md)
- **动效规范与素材说明**：[`app/src/assets/motion/README.md`](app/src/assets/motion/README.md)
- **产品执行计划书（v2.0）**：[`docs/planning/PLAN-v2.md`](docs/planning/PLAN-v2.md)
- **各阶段开发任务书**：[`docs/tasks/`](docs/tasks/)
- **各阶段验收报告与实测截图**：[`docs/reports/`](docs/reports/) · [`docs/shots/`](docs/shots/)
