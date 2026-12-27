# 神经时态认知记忆森林（Neuro-Temporal Cognitive Memory Forest）架构设计

> 本文档详述 `dongchen-advisor` v0.3.0 核心记忆引擎的架构设计、算法细节、SQLite 单文件图谱表结构、外接三槽位模型路由与前后端接口契约。  
> 核心代码位于 [`memory/neuro_engine.py`](../memory/neuro_engine.py)、[`memory/model_router.py`](../memory/model_router.py)、[`memory/extractor.py`](../memory/extractor.py)、[`memory/context.py`](../memory/context.py) 与 [`memory/router.py`](../memory/router.py)。

---

## 1. 设计目标与零依赖单文件哲学

传统 AI 记忆系统往往面临两大痛点：
1. **重型基础设施依赖**：需要额外部署 Neo4j、Qdrant、Docker 等后台服务，难以打包进桌面端离线应用；
2. **「能存不能忘、能查不能想」**：只会扁平检索旧记录，无法处理现实生活中的事实演变（搬家、忌口变化、行程改期），更容易在多跳联想时跑偏，缺乏主动预判能力。

东辰 v0.3.0 的记忆系统全部运行在**单文件 `data/dongchen.db`（SQLite WAL + FTS5 + `float32` 打包向量 BLOB）**中，零 Docker、零 Neo4j、零 `numpy` 硬依赖，既可在完全离线环境下以毫秒级延迟运行，也可按需插拔外部 Embedding / 快思考 / 深思考模型增强语义深度。

---

## 2. 五大认知核心机制

```text
                       ┌─────────────────────────────────────────────┐
                       │         用户对话 / 手动录入 / 异步 LLM 补全    │
                       └──────────────────────┬──────────────────────┘
                                              ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ① 基础层 · Fast-Zep 双时态冲突裁决与休眠联想链                                             │
│   · 每条记忆神经元携带双时间轴 (valid_from, valid_until) × recorded_at                      │
│   · 冲突事实（搬家、饮食偏好↔忌口反转、行程改期/取消、工作变更）不物理删除                      │
│   · 旧神经元转入 state='DORMANT'，并建立 TEMPORAL(supersedes) 神经纤维                      │
│   · 默认召回严格隔离 DORMANT，仅在实体重逢 / 怀旧回溯 / 复发解禁 / 因果追问时按需唤醒          │
└─────────────────────────────────────────────┬───────────────────────────────────────────┘
                                              ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ② 写入层 · A-MEM 门控局部突触预热与预热胶囊（Synaptic Priming）                              │
│   · 仅对高价值节点（importance≥4 / pinned 安全锚点 / 含日程与人际线索）触发局部图扩展          │
│   · 写入最多 12 条 ASSOCIATIVE 神经纤维（跨域上限 3 条），反向演化旧关联节点标签               │
│   · 预计算 2 跳 PRIMED_SHORTCUT 捷径边（weight=0.85）并物化为 mem_primed_capsules            │
│   · 胶囊绑定 tree_version 与 7 天 TTL，经 mem_capsule_keys 倒排表实现真实发生时零搜索损耗      │
└─────────────────────────────────────────────┬───────────────────────────────────────────┘
                                              ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ③ 召回层 · 海马体三路混合检索 + 2 跳定向 PPR 指向器（Steering Governor）+ ACT-R 激活         │
│   · 三路种子融合（RRF）：词法子串匹配 + 向量余弦相似度 + 预热胶囊(+0.04) & 安全锚点(+0.02)     │
│   · 2 跳定向 PPR 扩散：                                                                   │
│       flow = mass × weight × (1/√out_degree) × max(0.05, 1-inhibition) × gain × route   │
│     - 意图路由（food/travel/health/work/family/shopping/schedule）加权目标域与纤维类型       │
│     - 语义对齐剪枝：align < 0.06 且非捷径/非目标域衰减至 0.05，彻底抑制发散跑偏                │
│     - 枢纽度阻尼 1/√deg 与用户反馈抑制掩码 (1-inhibition)                                    │
│   · ACT-R 重排：ln(1+recall_count) + 1/√(1+days) + 0.25×importance（安全锚点保底 ≥ 1.5）     │
└─────────────────────────────────────────────┬───────────────────────────────────────────┘
                                              ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ④ 加深层 · Letta Sleep-Time 夜间六阶段记忆巩固与动态记忆森林划分                             │
│   · 每日闲时（默认 03:15，可配置并支持手动触发）执行六阶段批处理：                              │
│     1) 缺失/待处理神经元批量 Embedding 回填                                                │
│     2) Deep-Zep 漂移衰减（结合近 7 日事件与健康打卡趋势，置信度 < 0.35 自动休眠归档）          │
│     3) 全局 ACT-R 激活度重算                                                              │
│     4) 动态森林分叉：根域活跃神经元 > 40 且主导标签簇 ≥ 8 时自动裂变子树 `{root}:{tag}`       │
│     5) 习惯模式聚合（health_logs / 周期提醒 / 深夜活跃频次 → habit_patterns）                │
│     6) 跨领域次日前瞻综合（规则引擎 + 可选深思考模型 → prospective_triggers）                 │
└─────────────────────────────────────────────┬───────────────────────────────────────────┘
                                              ▼
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│ ⑤ 前瞻层 · Mem0 六类事件因子主动预判引擎（Proactive Anticipation Dispatcher）                │
│   · 六类事件因子：time_window / weather / keyword / entity_reunion / habit_deviation / idle │
│   · 主动意愿评分：willingness = confidence × value_score − interruption_cost               │
│   · 动态打扰成本闭环：用户点击「采纳」降低该域 interruption_cost (−0.04)，「忽略」升高 (+0.06) │
│   · 每 15 分钟结合实时天气、本地时段与空闲时长评估：                                          │
│     - willingness ≥ threshold − 0.18：推送 HUD 静默预警卡片                                 │
│     - willingness ≥ threshold（默认 0.55）且非免打扰：联动 VoiceDispatcher 主动语音开口       │
│   · 原子更新 status='fired' 与 fired_at，杜绝重复触发                                        │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. SQLite 认知森林图谱 Schema

全部表结构定义于 [`core/db.py`](../core/db.py)，启用 `PRAGMA journal_mode=WAL` 与全量触发器自动同步：

| 数据表 | 角色 | 关键字段与索引 |
|---|---|---|
| `mem_trees` | 记忆森林树谱 | `id`（预置 5 棵根域树：`work`、`family`、`health`、`lifestyle`、`schedule`；动态子树 `{root}:{tag}`）、`parent_id`、`weight`、`tree_version`、`neuron_count` |
| `mem_neurons` | 记忆神经元 | `kind`（`anchor` / `episode` / `fact` / `procedure`）、`state`（`ACTIVE` / `DORMANT` / `DELETED`）、双时态 `valid_from` / `valid_until` / `recorded_at` / `superseded_by`、`pinned`、`activation`、`confidence`、`embedding`（`float32` BLOB）、`embed_model`、`pending_consolidation` |
| `mem_neurons_fts` | FTS5 全文索引 | 经 `INSERT/UPDATE/DELETE` 触发器与 `mem_neurons(content, summary, tags)` 实时同步 |
| `mem_fibers` | 神经纤维边 | `fiber_type`（`HIERARCHY` / `TEMPORAL` / `ASSOCIATIVE` / `PRIMED_SHORTCUT` / `TRIGGER`）、`relation`、`weight`、`inhibition`、`hit_count`、唯一约束 `(src_id, dst_id, fiber_type, relation)` |
| `mem_primed_capsules` | 预热联想胶囊 | `anchor_neuron_id`、`tree_id`、`tree_version`（版本自动失效）、`trigger_keywords`、`capsule_json`、`expires_at`、`hits` |
| `mem_capsule_keys` | 胶囊关键词倒排表 | `WITHOUT ROWID` 主键 `(keyword, capsule_id)`，删除胶囊时触发器级联清理 |
| `prospective_triggers` | 前瞻事件触发器 | `trigger_type`（6 类事件因子）、`trigger_expr`、`spoken_prompt`、`confidence`、`value_score`、`status`（`pending`/`fired`/`accepted`/`dismissed`/`expired`）、`fired_at`、`feedback` |
| `habit_patterns` | 用户习惯与打扰成本 | `domain`、`pattern_key`、`pattern_json`、`interruption_cost`（`[0.05, 0.85]` 动态自适应） |

> 兼容性保障：`mem_neurons.legacy_memory_id` 与旧版 `memories` 表双向同步，手动增删改查或彻底清除（`DELETE /api/memory/neurons/{id}`）均自动级联清理关联纤维、胶囊、触发器及旧表记录。

---

## 4. 三槽位可插拔外接模型路由（`memory/model_router.py`）

为避免纯本地规则导致语义降智，同时保持无外网/零 Key 时稳定可用，系统实现了**三槽位模型路由器**与严格凭据隔离策略：

| 槽位 | 环境变量前缀 | 默认策略 | 用途与降级机制 |
|---|---|---|---|
| **Embedding 向量槽位** | `MEMORY_EMBED_*` | 默认复用 `MINIMAX_API_KEY` + `embo-01`（`type="db"` / `"query"`），支持 OpenAI / Ollama 兼容 `/embeddings` | 神经元写入与查询向量化；未配置或网络异常时自动无缝降级为本地确定性 192 维双字/词元哈希向量 (`local-hash-192`) |
| **快思考槽位（Fast）** | `MEMORY_FAST_*` | 默认继承 `MINIMAX_CHAT_URL` / `MiniMax-M3` | 对话后在后台异步执行 `enrich_message_async`，输出结构化 `ADD / UPDATE / INVALIDATE / LINK` 事实操作与前瞻触发器，不阻塞实时回复 |
| **深思考槽位（Deep）** | `MEMORY_DEEP_*` | 默认继承快思考槽位，可独立指向强推理模型或本地 Ollama | Sleep-Time 夜间执行跨领域复杂关联综合，生成高价值次日前瞻提醒；无配置时自动退回规则综合 |

**安全与成本边界**：
- **防凭据泄露**：当用户配置自定义 `MEMORY_*_URL` 时，路由器绝不将默认 MiniMax API Key 转发给自定义域名；
- **预算受控**：所有记忆模型调用均接入 `core/cost.py` 的 `memory_llm` 额度检查与计费记账。

---

## 5. REST API 契约速览

| 端点 | 方法 | 功能说明 |
|---|---|---|
| `/api/memory/forest` | `GET` | 返回完整记忆森林快照：树谱、汇总指标、活跃神经元、休眠历史链、强关联纤维、待触发前瞻、习惯模式与三槽位路由状态 |
| `/api/memory/recall` | `POST` | 执行定向 PPR 认知召回（入参 `query`, `intent`, `limit`），返回活跃记忆、唤醒休眠链、预热胶囊命中标识、指向器追踪轨迹（`steering_trace`）、激活纤维与毫秒延迟 |
| `/api/memory/anticipations` | `GET` | 实时评估所有 `pending` 前瞻事件并返回意愿度排序列表 |
| `/api/memory/anticipations/{id}/feedback` | `POST` | 提交前瞻提醒反馈（`accepted` / `dismissed`），闭环调整该领域 `interruption_cost` |
| `/api/memory/feedback` | `POST` | 对指定 `neuron` / `fiber` / `trigger` 提交强化或抑制反馈，实时调整神经纤维 `weight` 与 `inhibition` |
| `/api/memory/sleep-consolidate` | `POST` | 立即手动触发一次 Sleep-Time 六阶段夜间巩固并返回巩固统计 |
| `/api/memory/neurons/{id}` | `DELETE` | 永久抹除指定神经元并级联清除其纤维、预热胶囊、触发器及旧表记录 |

---

## 6. 自动化测试覆盖

[`tests/test_neuro_memory.py`](../tests/test_neuro_memory.py) 使用隔离临时 SQLite 数据库与 Mock Provider 完整覆盖：
- Fast-Zep 双时态冲突退隐（含搬家、饮食偏好与忌口反转、不相关饮食防误判、行程改期）与休眠链隔离/按需唤醒；
- 2 跳定向 PPR 指向器意图路由、语义剪枝、枢纽阻尼与用户反馈抑制闭环；
- A-MEM 门控预热胶囊命中、`tree_version` 自动失效与旧节点标签演化；
- Letta Sleep-Time 六阶段巩固（向量回填、漂移衰减、>40 节点自动分叉子树、习惯模式与跨领域预判）；
- Mem0 主动触发器意愿度计算、打扰成本更新与端到端 HTTP API 契约验证。


---

## v0.5.0 演进：全自动高强度训练与持续数据自愈闭环

在 v0.3.0 五层认知图谱与 v0.4.0 实体桥/核心锚点自动联想的基础上，v0.5.0 将所有静态检索与扩散参数升级为**可在线微调 + 后台高强度全自动巡检优化**的自学习体系（纯 Python + SQLite 实现，零 PyTorch 重依赖）：

1. **6 张训练与自检扩展表**（`core/db.py`）：
   - `mem_recall_episodes`：记录每轮对话的 10 维召回特征快照与隐式反馈奖励；
   - `mem_learned_weights`：版本化保存 10 维排序权重、领域路由偏置、扩散剪枝阈值与第 2 跳衰减系数；
   - `mem_training_runs`：记录每次高强度训练的前后指标、修复隐患数、晋升/回滚审计；
   - `mem_diagnostic_issues`：记录自动发现与自愈的记忆问题清单；
   - `mem_entity_aliases` / `mem_idf_stats`：持久化动态实体别名归一表与语料 IDF 词权表。
2. **7 类记忆隐患自动巡检与修复**（`memory/data_curator.py`）：
   - `contradiction`、`near_duplicate`、`entity_alias`、`orphan_neuron`、`noisy_extraction`、`stale_artifact`、`episodic_crystallization`。
3. **高强度训练与影子门禁**（`memory/trainer.py`, `memory/evaluator.py`）：
   - 对话后后台采集纠偏/采纳隐式奖励并执行在线 Pairwise Logistic + 赫布突触可塑性（STDP）更新；
   - 后台每 15 分钟自动执行高强度巡检与 10 轮 AdaGrad 排序优化 + 对抗盲区自动补桥修复；
   - 每次晋升均需通过 **64 项中文黄金评测集 + 真实库对抗探针** 的影子 A/B 验收，强制满足 **忌口安全率 = 100%** 且综合分不降，支持随时一键回滚至历史验证权重版本。
