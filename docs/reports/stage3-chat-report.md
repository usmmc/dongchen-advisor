# 阶段 3 陪聊对话引擎验收报告（P3-1b）

## 一、做了什么

### 1. 核心对话引擎 `voice/chat.py`（新增）
- 接入 MiniMax 文本对话 API（Tier 1），Key 与参数全部从 `.env` 读取：`MINIMAX_API_KEY`（复用语音 Key）、`MINIMAX_CHAT_MODEL`（默认 `MiniMax-M3`）、`MINIMAX_CHAT_URL`（默认 `https://api.minimaxi.com/v1/text/chatcompletion_v2`）、`MINIMAX_GROUP_ID`（配置后自动追加 `?GroupId=`）；超时 15 秒。
- 每轮先调 `memory.context.build_memory_context(message, session_id)`，把用户画像、召回记忆（偏好与忌口稳定保留）和最近 10 轮历史拼进 `DONGCHEN_SYSTEM_PROMPT`；历史以真实多轮消息形式注入，不塞进系统提示。
- **双版输出**：要求模型只返回 `{"reply_text","voice_text"}` 的 JSON；非 JSON 时整段降级为 `reply_text`。`voice_text` 走硬清洗 `clean_voice_text()`：去代码块、去链接、去列表符号、去 `# * _ ~ > | [ ] < >` 与反引号，再按句末标点裁剪，**恒 ≤ 120 字**；`reply_text` 若缺“先生”由后端补在句首。
- **优雅降级**：缺 Key、超时、服务异常（含 `base_resp.status_code != 0`）一律不抛 500，改用本地记忆兜底回复（仍称呼“先生”、仍返回 `voice_text`），`degraded=true` 且 `reason` 说明原因，零 Token 计费。
- **意图分流钩子** `detect_intent()`：识别 `reminder / briefing / food / news / health / task`，仅在响应里返回 `intent` 作分派预留；普通聊天走陪聊链路，**绝不调用任何 CLI**。
- 本轮用户与助手消息写入 `memory/history.py`（助手行带 `voice_summary`），Token 用量以 `chat` 记账；`need_voice=true` 时顺带调用既有 TTS（scene=`chat`）返回 `audio_url`。

### 2. 自然语言记忆自动提取 `voice/memory_extractor.py`（新增）
- 只在**非疑问句**中提取（命中“吗/呢/是不是/还记得/什么/怎么…”即整句跳过），并跳过“如果/假如/可能/听说”等假设句。
- 规则：`不吃/不喝/不碰/不能吃/戒/忌口/对…过敏` → `taboo`（重要度 5）；`喜欢/爱吃/爱喝/偏好/习惯/常喝` → `preference`（4，否定式如“不喜欢”不误判）；`住在/定居在/生活在/在…工作` → `fact`（3）；含“生日/纪念日” → `date`（5）；含“出差/考试/面试/体检/搬家”等 → `event`（3）。
- **去重**：与已有同分类记忆做规范化比对，相同或互相包含即跳过；单轮最多 3 条；写入 `source=auto`、`tags=["auto"]`，响应 `new_memories` 返回完整对象，前端可提示“东辰记下了：…”并用 `DELETE /api/memories/{id}` 撤销。

### 3. 接口挂载与账本
- `core/main.py` 挂载 `POST /api/chat`（入参 `message / session_id? / need_voice?`，空白消息 422）。
- `core/cost.py` 新增 `chat` 计费类型（记录对话 Token），并把 `cli` 改为显式只累加 `codex/agy/mcode`，既有账本语义与前端字段不变。
- `docs/api-contract.md` 新增「阶段 3 对话引擎」章节（请求/响应/字段/配置/降级/记事规则），并补充成本账本的 `chat` 字段说明。

### 4. 自动化测试 `tests/test_chat_engine.py`（新增，12 例，全部 Mock，零额度消耗）

## 二、怎么验证

### 1. 自动化测试与静态检查（实际运行结果）
- `.venv\Scripts\python.exe -m pytest -q tests/test_chat_engine.py` → **12 passed**。覆盖：记忆上下文注入（系统提示含人设与忌口、历史多轮顺序正确）、双版输出清洗（`voice_text` ≤120 字且无 Markdown 符号与链接）、非 JSON 输出兜底、明确喜好自动抽取与去重、抽取规则边界、超时降级、缺 Key 降级（零 HTTP 调用）、服务错误码降级、语音合成联动、意图钩子、账本 `cli` 不被污染、`/api/chat` 挂载与 422。
- `.venv\Scripts\python.exe -m pytest -q` → **33 passed**（原 21 项无回归）。
- `.venv\Scripts\python.exe -m ruff check core memory voice tests modules` → **All checks passed**。

### 2. 真实 Key 三轮联调（重启后端 `uvicorn core.main:app --host 127.0.0.1 --port 18765` 后实测）
模型：`MiniMax-M3`（实测 `MiniMax-M3`/`MiniMax-M4` 可用；`MiniMax-Text-01`、`abab6.5s-chat`、`MiniMax-M2`、`MiniMax-M2.1` 等均返回 2069 “no longer available”）。

| 轮次 | 用户输入 | 结果 |
|---|---|---|
| 1 | 我最近戒糖、不吃辣 | 200，17.9s；`new_memories` 写入 `戒糖`、`不吃辣`（taboo）；回复以“先生，”开头 |
| 2 | 下午茶推荐什么 | 200，16.0s；回复全程避开甜食与辣味（推荐无糖豆浆/酸奶、原味坚果，明确“先避开奶茶、甜点、辣味坚果”）；`voice_text` 53 字；`intent=food` |
| 3 | 你还记得我刚说过的忌口吗？ | 200，12.3s；答“记得，先生。你最近在戒糖、不吃辣。”；疑问句不触发记事 |

- 三轮 `degraded=false`，`voice_text` 长度 46 / 53 / 33 字，均 ≤120 且无 Markdown 符号。
- 语音为真实合成：`engine=minimax`，`audio_url` 可访问（HTTP 200，`audio/mpeg`，137 KB / 188 KB / 108 KB）。
- 落库核对：`conversations` 写入 6 行（user/assistant 各 3，助手行 `voice_summary` 非空）；`cost_ledger` 记 `chat` 3530 Token、`tts` 1263 字（后者含历史用量），`cli` 仍为 0。
- 自测产生的 2 条自动记忆与 6 行会话已清理，未污染真实数据库。

## 三、遗留问题

1. **模型可用性**：`MiniMax-Text-01` 等旧模型已下线，默认锁定实测可用的 `MiniMax-M3`；如需更强推理可在 `.env` 设 `MINIMAX_CHAT_MODEL=MiniMax-M4`（更慢、Token 更多）。
2. **单轮耗时 12–18 秒**（模型推理 + 语音合成串行），前端目前无流式输出；后续可考虑流式或“文字先出、语音后到”。
3. **意图仅作钩子**：`reminder/briefing/food/news/health/task` 只返回 `intent`，尚未真正分派到对应模块；`cards` 与 `pending_confirmation` 恒为空，等 P3-2～P3-5 模块就绪后接入。
4. **记事规则为正则**、偏保守：疑问句与假设句一律不记，复杂表述（如“我其实不太能吃辣”）可能漏记；未做相对日期解析（“下周五”原样存为 `date`）。
5. **未做对话日预算熔断**：目前只记账不限额，建议后续加 `CHAT_DAILY_TOKENS` 上限。
6. **真实库既有脏数据**：`memories` 表中 id=1 有一条历史手工记忆内容为乱码 `?????`（非本次产生，未改动），建议总指挥确认后清理。
7. 未修改 `app/`（前端已自带 `POST /api/chat` 探测逻辑，上线后自动接管）；未触碰 `app/globe/`。
