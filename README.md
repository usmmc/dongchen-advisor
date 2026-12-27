# 东辰 · 私人生活顾问（Dongchen Advisor）

> 运行在本机的原生桌面私人生活 AI 顾问（v0.5.1）——**自进化的认知记忆森林，声画一体的流苏银全息管家**。  
> 以 **可自训练神经时态认知记忆森林（Neuro-Temporal Cognitive Memory Forest + Autonomous Trainer）** 与 **`MiniMax-M3` 原生自适应思考 + 工具调度大脑** 为核心，融合中文乱序多时段原子日程解析、记忆事件与定时计划双源日程中枢、隐式锚点联想与免 Key 国内多引擎联网搜索、强制开启的三级全息回答可视化、60 FPS 球体边缘发射长行程纯直线电路字幕、2.5D 流苏银全息 HUD 与 `Tone.js + uisfx` 全场景影院声学系统，并提供 macOS Apple Silicon Tauri v2 原生客户端与云端 Ed25519 签名 OTA 实时推送更新。

![Version](https://img.shields.io/badge/Version-0.5.1-E6ECF5?style=flat)
![Python](https://img.shields.io/badge/Python-3.11%2B-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115%2B-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)
![Tauri](https://img.shields.io/badge/Tauri-v2-FFC131?logo=tauri&logoColor=black)
![SQLite](https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5%20%2B%20NeuroGraph-003B57?logo=sqlite&logoColor=white)

> 注：本仓库原名 `jingzhao-advisor`（v1.0 立项代号「景照」），自 v2.0 起更名为 **东辰（`dongchen-advisor`）**。视觉灵感致敬抖音作者 VIZOR 的《ai的视觉"活人感"》。

---

## 最新版本亮点（v0.4.0 – v0.5.1）

- **对话大脑深度进化：乱序多时段拆解、双源日程中枢与 `MiniMax-M3` 原生工具调度（v0.5.1）**：
  - **中文乱序多时段原子解析**（`memory/temporal_parser.py`，复用 `cn2an` + `chinesecalendar`）：一口气乱序说完「晚上七点聚会、早上早八课、中午一点半检查、下午打球」，自动锚定公历日期、按早→晚原子拆存并重排全息时间轴卡片。
  - **严密「提问 vs 记事」门禁 + 脏记忆自愈**：精准拦截口语问句（如「明天要干啥 / 明天的日程」），杜绝误存为事件或提醒触发器，并通过 `data_curator.py` 自动清理历史脏数据。
  - **记忆事件 + 定时计划双源日程中枢**（`memory/schedule_hub.py`）：统一聚合 `reminders` 定时计划与 `mem_neurons`/`memories` 记忆事件并按 24 小时序去重排期、主动提示紧邻时段衔接。
  - **`MiniMax-M3` 原生 `thinking: adaptive` + Function Calling**：接通 `get_schedule` / `save_schedule_events` / `recall_memory` / `search_web` 4 工具与交错思考上下文保留，根治二进制向量导致的 JSON 序列化假性断连并自动过滤历史降级噪声。
- **全自动高强度记忆训练与持续数据自愈（v0.5.0）**：
  - **7 类记忆隐患自动巡检与修复**（`memory/data_curator.py`）：自动发现并修复活跃双时态冲突、近重复碎片、实体别名割裂（`春城↔昆明`、`我妈↔妈妈`）、孤立高价值节点、低信号噪声提取、失效向量/胶囊以及重复情景结晶；同步刷新本地动态 IDF 词权表。
  - **在线微训练 + 后台周期高强度巡检**（`memory/trainer.py`, `memory/weights.py`）：对话后异步采集 10 维召回特征与隐式纠偏/采纳信号，结合 L2 正则 Pairwise Logistic（AdaGrad）、赫布突触可塑性（STDP）与指向器坐标精调持续优化排序权重；默认开启后台全自动高强度巡检（每 15 分钟 + 凌晨 Sleep-Time）。
  - **64 项中文黄金基准与影子门禁回滚**（`memory/evaluator.py`）：内置 6 大套件 64 项评测用例 + 真实库对抗盲区自检；新权重必须通过 **忌口安全率 = 100%** 且综合分不降的影子验证才原子晋升，支持在记忆面板一键训练与原子回滚。
- **全场景流苏全息声学系统（v0.5.0）**：
  - 集成开源 **`Tone.js` (MIT) + `uisfx` (MIT 代码 + CC0 精选音色)** 双引擎（`app/src/lib/soundEngine.ts`），零外网离线发声：完整编排 **6.45 秒四幕开屏仪式精确音画同步配乐**、18 项 HUD 交互与状态音效、限频电路字幕导电微音、MiniMax TTS `-10 dB` 智能闪避，并在设置面板提供独立开关、音量、4 档音色主题与一键重播试听。
- **隐式锚点联想 + 免 Key 国内实时联网搜索 + 全息回答可视化（v0.4.0）**：
  - 核心锚点自动镜像与 PBR 隐式槽位解析（`memory/associator.py`）：已知居住地（如昆明）时，说「我要去曲靖」直接自动推导出发地并联网规划，绝不反复追问已知信息。
  - 内置免 Key 国内多引擎聚合检索（`modules/web_search.py`：360 / Bing CN / 百度有机解析 + 相关性加权 RRF + `trafilatura` 正文提取，可选接入博查 / 自建 SearXNG）。
  - 强制开启三级回答可视化（`HoloVisualCard` + `modules/visual_scene.py`）：毫秒级零 `shadowBlur` Canvas/SVG 拓扑（行程/日程/天气/比价/记忆星图）+ 流苏银透明纹章 + 异步意境插画与全屏灯箱预览。
- **60 FPS 球体发射长行程直线字幕与流苏银美术精雕（v0.3.1 – v0.5.0）**：
  - 左侧安全区纯直线电路字幕引擎（`circuitGlyphEngine.ts`）：右侧光束直接自中央球体左缘轮廓发射、上下左自视口边界长行程汇入，零节点零转折零 `shadowBlur`；叠加实时 7 柱冰银声学频谱轨。
  - 新增深空天球经纬纵深、球体 1:1 GPU 耦合菲涅尔光壳与 120 刻度游标星盘、开屏奇点超新星光爆与核心在线纹章、光刻折角全息卡片框架与声波共鸣环。

---

## 核心架构：神经时态认知记忆森林（v0.3.0 – v0.5.0）

东辰 v0.3.0 彻底重构了记忆系统，将 **Fast-Zep 双时态演化 + 海马体定向联想扩散 + A-MEM 局部突触预热 + Letta Sleep-Time 夜间巩固 + Mem0 事件因子主动预判** 五大前沿记忆机制融合进**单个本地 SQLite 文件（`data/dongchen.db`）**，零 Docker、零 Neo4j、零重型向量库依赖，兼具毫秒级离线可用性与外接大模型扩展能力。

> 完整算法公式、图谱表结构与测试验证详见专门文档：[`docs/neuro-memory-architecture.md`](docs/neuro-memory-architecture.md)。

### 1. 五层协同记忆架构

```text
对话写入 / 手动录入 / 异步 LLM 补全
        │
        ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ ① 基础层 · Fast-Zep 双时态与休眠联想链                                    │
│   · 记录 valid_from / valid_until / recorded_at 双时间轴                  │
│   · 搬家、忌口反转（如“爱喝冰美式→胃疼不喝冰美式”）、行程改期不丢旧记忆      │
│   · 旧事实转入 DORMANT + TEMPORAL(supersedes) 神经纤维                    │
│   · 默认召回严格隔离 DORMANT；仅在实体重逢/怀旧回溯/解禁复发/因果追问时唤醒 │
├──────────────────────────────────────────────────────────────────────────┤
│ ② 写入层 · A-MEM 门控局部突触预热（Synaptic Priming）                      │
│   · 高价值记忆写入时即在局部记忆树内建立 ASSOCIATIVE 关联与 2 跳捷径边      │
│   · 自动演化关联旧节点的语义标签，并生成带 tree_version & TTL 的预热胶囊    │
│   · 真实场景发生时经 mem_capsule_keys 倒排直达，显著降低联想跳数与耗时      │
├──────────────────────────────────────────────────────────────────────────┤
│ ③ 召回层 · 海马体三路混合检索 + 2 跳定向 PPR 指向器 + ACT-R 激活           │
│   · RRF 融合：词法子串匹配 + 向量余弦相似度 + 预热胶囊 + 安全锚点           │
│   · 2 跳定向 PPR 指向器（Steering Governor）：                            │
│     - 7 类意图路由（饮食/出行/健康/工作/家庭/消费/日程）定向引导扩散方向    │
│     - 语义对齐剪枝（低相关性跑偏路径自动衰减）+ 枢纽度阻尼 1/√deg          │
│     - 用户负反馈抑制掩码 (1 - inhibition)，越用越准                       │
│   · ACT-R 衰减重排，忌口/过敏等安全锚点（pinned=1）保底激活度 ≥ 1.5        │
├──────────────────────────────────────────────────────────────────────────┤
│ ④ 加深层 · Letta Sleep-Time 夜间六阶段巩固与动态记忆森林划分               │
│   · 每日闲时（默认 03:15，支持界面一键手动触发）批处理整理记忆：            │
│     1) 批量补全缺失 Embedding 向量   2) Deep-Zep 结合健康/事件漂移衰减     │
│     3) 全局 ACT-R 激活重算           4) 单域活跃节点 >40 自动裂变子树      │
│     5) 聚合健康/日程/熬夜习惯模式    6) 规则 + 深思考模型综合次日前瞻      │
├──────────────────────────────────────────────────────────────────────────┤
│ ⑤ 前瞻层 · Mem0 六类事件因子主动预判引擎                                   │
│   · 覆盖 time_window / weather / keyword / entity_reunion /              │
│     habit_deviation / idle 六类现实触发因子                               │
│   · 意愿度评估：willingness = confidence × value_score − interruption_cost│
│   · 采纳/忽略反馈闭环自动调节各领域打扰成本；每 15 分钟联合实时天气与时段   │
│     推送 HUD 预警卡片，超过阈值时自动调度 VoiceDispatcher 主动开口提醒      │
└──────────────────────────────────────────────────────────────────────────┘
```

### 2. 数据树家族与神经元图谱
- **五大根域记忆森林**（`mem_trees`）：`work`（工作与项目）、`family`（家庭与人际）、`health`（健康与作息）、`lifestyle`（饮食与消费品味）、`schedule`（行程与日常计划）；当任一根域活跃神经元超过 40 条且形成显著主题标签簇（≥ 8）时，夜间自动划分二级子树 `{root}:{tag}`。
- **四类神经元**（`mem_neurons`）：`anchor`（安全锚点/忌口）、`episode`（事件片段）、`fact`（长期事实）、`procedure`（习惯与流程）。
- **五类神经纤维**（`mem_fibers`）：`HIERARCHY`、`TEMPORAL`、`ASSOCIATIVE`、`PRIMED_SHORTCUT`、`TRIGGER`。

### 3. 三槽位可插拔外接模型路由（防止离线降智）
在设置抽屉与 `.env` 中可独立配置三个记忆模型槽位（全部支持 OpenAI / Ollama 兼容端点，零配置时依然 100% 本地离线可运行）：
- **向量槽位（`MEMORY_EMBED_*`）**：默认接入 MiniMax `embo-01`（`db`/`query` 模式），无 Key 或断网自动降级为确定性 192 维双字哈希向量（`local-hash-192`），以 `float32` BLOB 紧凑存入 SQLite。
- **快思考槽位（`MEMORY_FAST_*`）**：默认复用 MiniMax Chat，对话完成后异步后台执行结构化事实/冲突（`ADD`/`UPDATE`/`INVALIDATE`/`LINK`）与前瞻触发器抽取，零阻塞主对话体验。
- **深思考槽位（`MEMORY_DEEP_*`）**：供 Sleep-Time 夜间跨域综合复杂前瞻建议；支持独立接入强推理模型或本地 Ollama，且严格隔离 API Key（绝不向自定义域名透传默认密钥）。

### 4. 可视化记忆森林工作台（前端 `MemoryPanel`）
右侧记忆抽屉内内置完整的神经认知观测与操控界面：
- **记忆森林总览**：查看各域神经元计数、树版本、预热胶囊与强关联神经纤维；
- **前瞻雷达（Anticipation Radar）**：展示待触发事件、意愿度分数与一键「采纳 / 忽略」反馈闭环；
- **指向器召回调试台（Steering Recall Tester）**：输入查询即时观测意图路由、预热胶囊命中、扩散轨迹（`steering_trace`）、休眠历史唤醒链与毫秒级耗时；
- **休眠联想链与彻底抹除**：查看已退隐的旧事轨迹，支持一键永久擦除神经元并级联清理纤维/胶囊/触发器；
- **手动触发 Sleep-Time 巩固**：随时一键执行夜间巩固并查看回填/衰减/分叉/预判产出统计。

---

## 界面预览

| 主界面 · 2.5D 地球仪圆弧 HUD 与任务确认卡 | 右侧无边框抽屉 · 系统管家与安全文件整理预览 |
| :---: | :---: |
| ![主界面与对话富卡片](docs/shots/stage3-01-chat-cards.png) | ![系统管家与文件整理预览](docs/shots/stage3-05-sysadmin-preview.png) |

| 打开直达主界面 · 球面唤醒提示与遥测外弧 | 健康生活打卡与 7 日趋势抽屉 |
| :---: | :---: |
| ![打开直达深色主界面](docs/shots/arc-01-main-1920x1080.png) | ![健康打卡抽屉](docs/shots/stage3-04-health-drawer.png) |

---

## 其余核心能力（v0.2.0 – v0.3.0）

### 1. 「活人感」人设、优先语音调度与 TTS 冷启动分级缓存
- **固定人设**：称呼用户为「先生」，沉稳靠谱、言简意赅、带一点少年气；先说结论，无客服套话。
- **MiniMax 优先语音调度器（`voice/dispatcher.py`）**：统一协调简报、对话、提醒与前瞻预警的播报队列，支持 `.env` 热重载、免打扰静默与预算保护。
- **TTS 高频冷启动分级缓存（`voice/tts.py`, `voice/scripts.py`）**：
  - 标点与空白归一化哈希匹配 + 旧版哈希兼容回退；
  - 内置 26 条高频 `GOLDEN_PHRASES` 与高频语句（`hit_count >= 3`）自动置顶保护（`pinned=1`），非置顶缓存按 200 MiB LRU 自动清理；
  - 启动 18 秒后后台非阻塞冷启动预热（`tts_warmup_on_boot`），设置面板支持查看缓存命中率、一键预热与手动清理。
- **离线语音输入（ASR）**：按住麦克风按钮或 `Alt+Space` 录音，由本机 `faster-whisper` 离线转写，无后台常驻监听。

### 2. Tassel-Silver 全息圆弧 HUD 与两幕启动自检仪式
- **1:1 缩放联动 360° 轨道光环**：地球仪缩放时，360° 银色轨道环与底部状态弧 60fps 零 React 重渲染实时同步缩放，外围轨道文字沿法线弹性避让并钳位微缩（`0.94..1.07`）。
- **四向对侧半球停靠与有机神经脉络侧边栏**：展开任意方向抽屉时，地球仪以零卡顿 GPU 过渡滑向对侧边缘形成半球停靠，四向神经脉络画布（`NeuralVeinCanvas`）实时生长衔接。
- **全高防穿帮右弧对话流 + 底部触点直线指令栏**：基于完整包围盒求解器消除右弧文字穿帮；底部改为定制晶银触点（`CommandDock`），点击或按 `/` 展开纯水平直线输入条，`Esc` 收起。
- **两幕电影级启动与六子系统全息自检动画（`BootRitualOverlay` + `bootChoreography.ts`）**：包含极点体素聚合入场与全息雷达扫描波，实时展示 6 大子系统状态，支持右下角跳过或点击 `DONGCHEN // CORE` 随时重播。

### 3. macOS Apple Silicon 原生桌面包、云端推送与 Ed25519 签名 OTA
- **原生客户端（`desktop/`）**：基于 Tauri v2 + PyInstaller sidecar 打包为独立 `.app` / `.dmg`，内置系统托盘、本地后端托管与 `.env` 应用数据目录持久化。
- **独立云端推送与更新服务（`cloud_push/`）**：基于 FastAPI + SSE 长连接 + Bearer Token 鉴权，支持一键发布 Ed25519 签名更新包（`scripts/publish-mac.sh`），客户端实时收到新版本横幅通知并支持一键更新重启。

### 4. 多功能生活顾问与受控本地管家

| 模块 | 核心能力 | 降级与安全设计 |
|---|---|---|
| **每日简报** | 时段/节日问候、实时天气与穿衣建议、CPU/内存/磁盘/GPU/网络自检、今日待办与资讯摘要 | 默认免 Key Open-Meteo（支持和风天气）；单源超时 5s 不阻塞启动 |
| **主动提醒引擎** | 久坐监测、晚睡提醒、喝水、日程提醒（含 `.ics` 导出）与前瞻事件主动触发 | 免打扰时段、全屏静默与同类冷却防打扰 |
| **生活 / 消费 / 资讯 / 健康** | 避忌口吃喝玩乐推荐、三档消费方案比价链接、多 RSS 缓存资讯、饮水/运动/拉伸/睡眠 7 日打卡趋势 | **只建议不代付**；全量健康记录落盘本地 SQLite |
| **受控办事能力** | 分层路由：Tier 0 本地 → Tier 1 对话模型 → Tier 2 本机 CLI（`codex` / `mcode` / `agy`） | Tier 2 强制 `pending_confirmation` 二次确认、固定 `argv` 与 120s 超时限额 |
| **系统管家** | 3 秒硬件遥测、白名单软件启停、安全目录文件整理、后台调度查看 | 文件整理强制 **Dry-Run 预览 → 执行 → 一键回滚**，严禁永久删除 |

### 5. 分层解耦与构建性能优化
- 全项目 AST 依赖审计实现 **0 Python 循环依赖**、**0 TypeScript 循环依赖**、**0 UTF-8 BOM**；
- 引入 `core/runtime_hooks.py` 与 `config.register_setting_reader` 解耦内核双向依赖，`memory/` 严格仅依赖 `core/`；
- 前端 5 大抽屉面板采用 `React.lazy` 懒加载并配置 Vite `manualChunks`（`vendor-react`、`engine-visual`），首屏主包体积缩减 **61.1%**（`408.87 kB → 159.01 kB`）。

---

## 技术架构

```text
┌────────────────────────────────────────────────────────────────────────────┐
│  原生桌面壳 desktop/（Tauri v2 · macOS Apple Silicon · Ed25519 OTA）        │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ 前端 app/（React 18 + TS + Vite · 懒加载抽屉 · WebGL1/Canvas2D HUD） │  │
│  │ · 2.5D 地球仪 & 1:1 缩放联动光环 · 两幕启动自检 · 直线 CommandDock    │  │
│  │ · 记忆森林工作台（树谱/前瞻雷达/指向器调试/休眠链/Sleep-Time 触发）   │  │
│  └──────────────────────────┬────────────────────────▲──────────────────┘  │
└─────────────────────────────┼────────────────────────┼─────────────────────┘
                              │ REST /api/*            │ WebSocket /ws/events
                              ▼                        │（telemetry/reminder/anticipation/update）
┌────────────────────────────────────────────────────────────────────────────┐
│  本地后端 core/（FastAPI + Uvicorn @ 127.0.0.1:18765 + APScheduler）        │
├──────────────────────┬──────────────────────────────────┬──────────────────┤
│  memory/（认知记忆）  │  voice/（语音调度与对话）         │  modules/（业务） │
│  · neuro_engine.py   │  · dispatcher.py 优先调度         │  · briefing/提醒  │
│  · model_router.py   │  · tts.py 分级缓存+26条黄金预热    │  · 生活/消费/资讯 │
│  · extractor.py      │  · chat.py / asr.py / scripts.py  │  · 健康/办事/管家 │
│  · store/profile/ctx │                                  │  · cloud_push.py │
└──────────┬───────────┴───────────────┬──────────────────┴────────┬─────────┘
           ▼                           ▼                           ▼
 data/dongchen.db               data/voice_cache/          cloud_push/（可选云端 SSE）
（SQLite WAL + FTS5 + 认知图谱） （分级冷启动音频缓存）       （Ed25519 签名 OTA 分发）
```

---

## 目录结构

```text
dongchen-advisor/
├── README.md                          # 项目说明与快速启动指南
├── requirements.txt                   # Python 后端依赖
├── pytest.ini                         # Pytest 测试配置
├── .env.example                       # 环境变量配置模板（绝不提交真实 .env）
├── memory/                            # ★ 神经时态认知记忆森林核心包
│   ├── neuro_engine.py                #   Fast-Zep 双时态、2 跳定向 PPR、A-MEM 预热、Sleep-Time 巩固与前瞻引擎
│   ├── model_router.py                #   三槽位外接模型路由（embed / fast / deep）与 192 维本地语义回退
│   ├── extractor.py                   #   自然语言规则提取、疑问/假设过滤与去重
│   ├── context.py                     #   对话上下文构建（融合定向召回、安全锚点、休眠链与前瞻触发）
│   ├── store.py / profile.py / history.py / router.py
├── core/                              # FastAPI 入口、SQLite 图谱初始化、设置中心、成本账本、WS Hub、runtime_hooks
├── voice/                             # 东辰人设、台词库与 26 条黄金语料、优先语音调度、分级 TTS 缓存、离线 ASR
├── modules/                           # 遥测、简报、提醒、生活/消费/资讯/健康、办事路由、系统管家、云端推送客户端
├── app/                               # 前端应用（React 18 + TS + Vite + CSS Modules）
│   └── src/
│       ├── components/                #   GlobeCore、BootRitualOverlay、CommandDock、NeuralVeinCanvas、UpdateBanner、panels/
│       ├── lib/                       #   globeEngine、arcGeometry、bootChoreography、neuralVeinEngine、silkDustEngine
│       ├── assets/art/                #   Tassel-Silver 全息光环、启动星盘、自检脉冲弧与触点美术素材
│       └── services/                  #   REST API、WebSocket 与 Tauri desktopBridge
├── desktop/                           # Tauri v2 原生桌面端（Rust 宿主、Sidecar 托管、Updater 插件）
├── cloud_push/                        # 独立轻量云端 SSE 推送与 OTA 发版服务端（FastAPI + Dockerfile）
├── scripts/                           # PyInstaller spec、macOS 打包脚本（build-mac.sh）与签名发布脚本（publish-mac.sh）
├── tests/                             # 98 项后端单元与集成测试（零外部 API 消耗）
└── docs/
    ├── neuro-memory-architecture.md   # ★ 神经时态认知记忆森林架构详解
    ├── api-contract.md                # 前后端 REST & WebSocket 接口契约
    └── ui-tokens.md / planning/ / tasks/ / reports/ / shots/
```

---

## 快速开始

### 环境要求
- **操作系统**：macOS 13+（Apple Silicon 原生 Tauri 打包）或 Windows 10/11 / Linux（开发运行）
- **Python**：3.11 或以上
- **Node.js**：18 或以上（构建桌面客户端还需 Rust 工具链）

### 1. 克隆仓库并安装后端

```bash
git clone git@github.com:usmmc/dongchen-advisor.git
cd dongchen-advisor

python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env

# 启动本地后端服务（仅监听 127.0.0.1:18765）
.venv/bin/uvicorn core.main:app --host 127.0.0.1 --port 18765
```

### 2. 启动前端界面

```bash
cd app
npm install
npm run dev
```

- **完整联调模式**：`http://127.0.0.1:5173/`
- **纯前端离线演示模式**：`http://127.0.0.1:5173/?demo=1`

### 3. 构建 macOS Apple Silicon 桌面安装包（可选）

```bash
./scripts/build-mac.sh
# 若已部署 cloud_push 服务端并配置签名环境变量，可一键推送签名 OTA 更新：
./scripts/publish-mac.sh --notes "发布说明"
```

---

## 核心环境变量说明

完整模板见 [`.env.example`](.env.example)。**所有外部 API Key 均非必填**，未配置时全部自动离线降级：

| 变量分组 | 代表变量 | 说明与降级行为 |
|---|---|---|
| **MiniMax 语音与对话** | `MINIMAX_API_KEY`, `MINIMAX_TTS_MODEL`, `MINIMAX_CHAT_MODEL`, `TTS_WARMUP_ON_BOOT` | 留空时 TTS 降级本地语音/纯字幕，对话走本地记忆兜底；支持启动后预热 26 条高频黄金语料 |
| **记忆三槽位模型路由** | `MEMORY_EMBED_*`, `MEMORY_FAST_*`, `MEMORY_DEEP_*` | 可独立配置 Embedding / 快思考 / 深思考端点与模型；无配置时自动回退 192 维本地语义哈希与规则综合 |
| **主动预判与睡眠巩固** | `PROACTIVE_VOICE_ENABLED`, `PROACTIVE_WILLINGNESS_THRESHOLD`, `SLEEP_CONSOLIDATE_TIME` | 控制前瞻语音开口开关、意愿度阈值（默认 `0.55`）与每日 Sleep-Time 巩固时刻（默认 `03:15`） |
| **天气与生活服务** | `CITY`, `QWEATHER_HOST`, `QWEATHER_KEY`, `AMAP_API_KEY` | 缺省自动改用免 Key Open-Meteo 与高德外链推荐 |
| **云端推送与 OTA** | `CLOUD_PUSH_ENABLED`, `CLOUD_PUSH_URL`, `CLOUD_PUSH_TOKEN`, `UPDATE_MANIFEST_URL` | 连接自建 `cloud_push/` 服务接收实时推送与签名更新；未配置时静默跳过 |
| **提醒与预算限额** | `DND_START`, `DND_END`, `TTS_DAILY_LIMIT`, `TTS_MONTHLY_LIMIT`, `CODEX_DAILY_LIMIT` | 保护免打扰时段与日/月额度上限 |

---

## 开发测试与校验

```bash
# 后端单元测试（98 项，全量使用隔离临时 SQLite 与 Mock，零 API 消耗）
.venv/bin/pytest -q

# 后端静态代码检查
.venv/bin/ruff check core memory modules voice tests scripts cloud_push

# 前端类型检查与生产构建
cd app && npm run build

# Tauri Rust 桌面宿主单元测试
cd desktop/src-tauri && cargo test
```

---

## 路线图

- [x] **阶段 1–3**：2.5D 地球仪 HUD、FastAPI 本地大脑、主动提醒、生活/消费/资讯/健康/受控办事/系统管家
- [x] **v0.2.0**：Tassel-Silver 全息四向停靠 HUD、MiniMax 优先语音调度、macOS Apple Silicon Tauri v2 桌面端、自建云端 SSE 推送与 Ed25519 签名 OTA
- [x] **v0.3.0**：**神经时态认知记忆森林**（Fast-Zep 双时态 + 定向 PPR 指向器 + A-MEM 突触预热 + Letta Sleep-Time 六阶段巩固 + Mem0 六类前瞻引擎 + 三槽位模型路由）、TTS 高频冷启动分级缓存、缩放联动光环、直线指令栏、两幕电影级启动自检与全仓零循环依赖解耦
- [ ] **后续规划**：可选 HTTPS 域名与 TLS 反向代理加固、跨平台 Windows/Linux Tauri 打包分发、更多前瞻场景因子联动

---

## 相关文档

- **★ 神经时态认知记忆森林架构详解**：[`docs/neuro-memory-architecture.md`](docs/neuro-memory-architecture.md)
- **接口契约**：[`docs/api-contract.md`](docs/api-contract.md)
- **云端推送服务部署指南**：[`cloud_push/README.md`](cloud_push/README.md)
- **视觉 Token 与对比度规范**：[`docs/ui-tokens.md`](docs/ui-tokens.md)
- **产品执行计划书与历史验收报告**：[`docs/planning/`](docs/planning/) · [`docs/reports/`](docs/reports/)
