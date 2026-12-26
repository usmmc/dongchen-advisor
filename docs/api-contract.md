# 东辰 · 私人生活顾问 API 契约

## 阶段 3 生活、资讯与健康模块

### `POST /api/modules/life/recommend`

请求体支持 `query`、`city`、`budget`、`category`（`food|play|route`），返回 `cards`（地点、理由、预算、地址、地图链接、`source_type`）和不超过 100 字的 `voice_summary`。配置 `AMAP_API_KEY` 时优先使用高德 POI；未配置或请求失败时返回 `source_type=fallback` 的免 Key 建议，默认城市为昆明。

### `POST /api/modules/shopping/advise`

请求体支持 `query`、`budget`、`scene`（`goods|hotel|ticket|dining`），返回至少三项方案卡片、京东/淘宝/携程/12306/美团搜索直达链接、固定 `disclaimer` 与口播摘要。模块只提供比较和链接，不执行下单或支付。

### 资讯订阅与资讯流

`GET/POST/PATCH/DELETE /api/modules/news/subscriptions` 管理 `news|sports|market` 订阅；`GET /api/modules/news/feed?refresh=true` 并发抓取启用 RSS，单源超时 5 秒，默认 10 分钟缓存，断网返回最近缓存并标记 `stale=true`。每条包含真实标题、来源、发布时间和原文 URL。

### 健康打卡

`POST /api/modules/health/checkin` 支持 `water|exercise|sleep|stretch`，可传 `date` 补录；`DELETE /api/modules/health/checkin/{id}` 撤销；`GET /api/modules/health/summary?days=7` 返回今日目标进度与逐日汇总。数据仅写入本地 SQLite `health_logs`。

单进程 `http://127.0.0.1:18765`，JSON UTF-8。浏览器允许源为 `http://127.0.0.1:5173`、`http://localhost:5173`、`tauri://localhost`、`http://tauri.localhost`、`https://tauri.localhost`。时段、日界、星期和账本按 Windows 本地时间计算；天气按城市当地时间。以下数值为示例。

## GET /api/system/health → 200

## 设置与日历导入

`GET /api/settings` 返回当前城市、称呼、语音速度、预算、提醒时段与开关、系统应用白名单、启动项支持状态和可选城市/应用。`PATCH /api/settings` 接受这些字段的部分更新，校验失败返回 422；城市与称呼同步到个人资料，城市变更会立即刷新简报天气缓存。启动项仅在 Windows 写入当前用户 Run 注册表。

`POST /api/reminders/import-ics` 接收 `{"ics_text":"..."}`，导入 RFC 5545 的 `VEVENT` 标题、开始时间和每日/每周重复规则。过去的单次事件计入 `skipped`，成功返回 201 及 `imported`、`skipped`、`reminders`。

```json
{
  "checkedAt":"2026-12-24T19:54:06+09:00","cpuPercent":12.5,
  "memoryUsedGb":5.71,"memoryTotalGb":7.96,"memoryPercent":71.8,
  "diskFreeGb":9.02,"diskTotalGb":111.79,
  "networkOnline":true,"networkLatencyMs":640,
  "gpu":{"temperatureC":54,"usedGb":0.59,"totalGb":2.0},
  "voiceServiceReady":true,"voiceEngineLabel":"MiniMax male-qn-jingying",
  "checks":[
    {"id":"cpu","label":"处理器","value":"12.5%","detail":"当前占用","status":"ok"},
    {"id":"memory","label":"内存","value":"71.8%","detail":"共 7.96 GB","status":"ok"},
    {"id":"disk","label":"系统盘","value":"9.02 GB","detail":"剩余空间","status":"warn"},
    {"id":"network","label":"网络","value":"在线","detail":"640 ms","status":"ok"},
    {"id":"voice","label":"语音","value":"在线","detail":"MiniMax male-qn-jingying","status":"ok"}
  ]
}
```

容量按 GiB，NVML 不可用时 `gpu:null`。网络表示 Open-Meteo 网站 HTTPS 探测结果，超时 5 秒，失败为 `false/0`，缓存 30 秒。语音项由 `voice.tts.ready()` 实时给出：已配置 `MINIMAX_API_KEY` 且额度未用尽时 `voiceServiceReady:true`、`voiceEngineLabel` 为 `MiniMax male-qn-jingying`；否则为 `false`，标签是 `字幕模式（未配置语音 Key）` 或 `字幕模式（语音额度已用尽）`，`checks` 中语音项 value 为 `字幕模式`、status `warn`。

## GET /api/briefing/today → 200

```json
{
  "dateText":"2026年12月24日","weekdayText":"星期四","holiday":"平安夜",
  "city":"昆明","weatherCondition":"多云","temperatureC":14.2,
  "tempRange":"7.0～17.5℃","clothingTip":"带件外套","weatherSource":"Open-Meteo",
  "todoCount":1,"todos":[{"id":"abc","time":"20:00","title":"取件","done":false}],
  "greetingTitle":"先生，晚上好。","highlights":["CPU 占用 12.5%，内存占用 71.8%，网络在线。","资讯暂未获取"],
  "spokenLines":["先生，晚上好。","今天星期四，平安夜。","昆明多云，14.2度，带件外套。","CPU 占用 12.5%，内存占用 71.8%，网络在线。","今天还有 1 条待办。"],
  "health":{"checkedAt":"2026-12-24T19:54:06+09:00","cpuPercent":12.5}
}
```

`health` 为上节完整结构（示例节选）。`todos` 为今日尚待触发的已启用规则，推迟优先。仅识别常见公历节日，其余 `holiday:null`。`voice.lines.build_briefing(context)`（`voice.scripts` 的兼容别名）同步返回非空字符串数组，拼接 ≤180 字且必含“先生”；缺失、异常或超长走内置台词。特殊节日（平安夜、元旦、春节、生日）用专属问候替换日期行。

根目录 `.env` 的 `CITY` 默认昆明（云南，也支持 `settings` 表 `city` 覆盖，设置页已预留入口说明），支持 `modules/briefing.py` 的 `CITIES`。默认免 Key Open-Meteo；设置 `QWEATHER_HOST`（控制台分配的域名，不含协议）和 `QWEATHER_KEY` 后用和风实时天气 `QWeather`，无日温区间。5 秒超时、未知城市或异常时 `temperatureC`、`weatherSource` 为 `null`，天气、温区、建议为“暂未获取”；不要显示为 0°C。成功缓存 10 分钟，失败缓存 30 秒。

## 提醒

`POST /api/reminders` 请求示例（201 返回完整记录）：

```json
{"title":"取件","at":"2027-01-04T20:00:00","repeat":"weekly","category":"schedule","enabled":true}
```

`title` 必填，去空格后 1–120 字；`at` 必填，ISO 日期时间，可带偏移，转本机时间。`repeat` 默认 `once`（须未来），`daily`/`weekly` 按首次时间及星期重复；`category` 默认 `schedule`，也可 `water`；`enabled` 默认 true。

`GET /api/reminders` → 200 数组；`GET /api/reminders/{id}` → 200 单条：

```json
{"id":"abc","title":"取件","at":"2027-01-04T20:00:00","repeat":"weekly","category":"schedule","enabled":true,"nextAt":"2027-01-04T20:00:00","snoozeAt":null,"mutedOn":null}
```

`nextAt` 为正常下次时间，已结束为 null；`snoozeAt` 为优先触发的临时时间，`mutedOn` 为静音日期或 null。`PATCH /api/reminders/{id}` 发送创建字段子集如 `{"enabled":false}` → 200 完整记录。`DELETE /api/reminders/{id}` → 204 空。找不到记录 404 `{"detail":"提醒不存在"}`，字段错误 422，`detail` 为说明或校验错误数组。

`POST /api/reminders/{id}/action` 发送 `{"action":"snooze"}` → 200 `{"ok":true,"reminderId":"abc","action":"snooze"}`。`ack` 确认并取消推迟，`snooze` 从现在推迟 30 分钟，`mute_today` 取消推迟并抑制当日后续事件。内置 `sedentary`、`sleep` 仅支持动作，不在 CRUD 列表内。

## WebSocket /ws/events

连接 `ws://127.0.0.1:18765/ws/events`，服务端单向推送，不重放。`telemetry` 每 3 秒一次，payload 同 health（下例节选）。`reminder` 到点广播：

```json
{"type":"telemetry","ts":"2026-12-24T20:00:00+09:00","payload":{"cpuPercent":12.5,"memoryPercent":71.8,"networkOnline":true}}
{"type":"reminder","ts":"2026-12-24T20:00:00+09:00","payload":{"id":"abc","category":"schedule","title":"取件","message":"先生，取件的时间到了。","createdAt":"2026-12-24T20:00:00+09:00","silent":false}}
```

`silent:true` 仅记角标，不弹窗、不播音。默认 23:30–08:00、全屏、同类 45 分钟冷却均静默；主动推迟绕过冷却。`*_ENABLED=false` 关闭该类事件。每 5 秒采样，空闲 ≥5 分钟重置久坐，默认 50 分钟，可设 `SEDENTARY_MINUTES=1`。23:30 活跃时发送一次休息事件，默认处于静默时段。修改 `.env` 后重启。

## GET /api/cost/summary → 200

```json
{"today":{"tts":120,"codex":1,"agy":0,"mcode":1,"cli":2},"month":{"tts":480,"codex":2,"agy":0,"mcode":1,"cli":3},"limits":{"ttsDaily":3000,"ttsMonthly":90000,"codexDaily":5},"warning":false}
```

`tts` 为计费字数，`cli` 为三家调用次数之和（`codex/agy/mcode`），`chat` 为对话引擎的 Token 用量（不计入 `cli`）；日或月 TTS 达 80% 时 `warning=true`。后端调用前用 `core.cost.allowed(kind, units)` 检查，实际消耗用 `record(kind, units)` 入账，缓存命中不计费；`kind` 取 `tts/codex/agy/mcode/chat`。检查不预扣。

## 语音（P2-2）

### POST /api/voice/tts → 200

请求：

```json
{"text":"先生，晚上好。","scene":"greeting","allow_cache":true}
```

`text` 必填，1–2000 字；`scene` 取 `greeting|briefing|reminder|chat`，默认 `chat`，按场景裁剪字数上限（60/180/40/120），超长时在句末标点处收尾并置 `clipped:true`；`allow_cache` 默认 true。空白文本返回 422。

成功响应（真实合成或缓存命中）：

```json
{
  "text":"先生，晚上好。","scene":"greeting",
  "voice_id":"male-qn-jingying","speed":1.0,"pitch":0,
  "hash":"11f0f7a718305550d7b5b9a3d19d032af49c870c96bd6a745056956a472cd637",
  "clipped":false,
  "audio_url":"/api/voice/audio/11f0f7a718305550d7b5b9a3d19d032af49c870c96bd6a745056956a472cd637.mp3",
  "cached":false,"chars_used":7,
  "degraded":false,"fallback_text_only":false,
  "engine":"minimax","reason":null
}
```

降级响应（无 Key、超额、超时或服务异常），一律 200 且零计费：

```json
{"text":"先生，晚上好。","audio_url":null,"cached":false,"chars_used":0,
 "degraded":true,"fallback_text_only":true,"engine":"text",
 "reason":"未配置 MINIMAX_API_KEY，暂以字幕播报。（本地语音也不可用）"}
```

`engine` 取 `minimax|pyttsx3|text`。本机 pyttsx3 可用时 `degraded:true`、`audio_url` 指向 `.local.wav` 且 `fallback_text_only:false`；pyttsx3 也不可用时为纯字幕，前端只展示字幕。

缓存键 `sha256(text|voice_id|speed|pitch|model|format)`，音频存 `data/voice_cache/<hash>.mp3`，索引写 `tts_cache(hash,path,chars,created_at)`。命中直接返回本地文件：不调 API、`chars_used:0`、不入账；`allow_cache:false` 强制重新合成。

预算：合成前检查 `cost_ledger` 当日/当月已用字数，日上限优先取 `settings` 表 `tts_daily_limit`，缺省 `TTS_DAILY_LIMIT`（3000）与 `TTS_MONTHLY_LIMIT`（90000）；超额即降级。合成成功后 `cost.record("tts", len(text))`。

固定参数：`voice_id=male-qn-jingying`、`pitch=0` 锁定；`speed` 默认 1.0，可用 `settings` 表 `tts_speed` 或 `TTS_SPEED` 在 0.85–1.15 微调。模型默认 `speech-02-hd`（`MINIMAX_TTS_MODEL`），接口默认 `https://api.minimaxi.com/v1/t2a_v2`（`MINIMAX_TTS_URL`），配置 `MINIMAX_GROUP_ID` 时自动追加 `?GroupId=`。超时 8 秒，超时或任何异常都降级，不抛 500。

### GET /api/voice/audio/{filename}

只接受 `[0-9a-f]{64}(\.local)?\.(mp3|wav)`，其余 404 `{"detail":"音频不存在"}`。

### GET /api/voice/status → 200

```json
{"ttsReady":false,"ttsLabel":"字幕模式（未配置语音 Key）","provider":"text",
 "voiceId":"male-qn-jingying","speed":1.0,"pitch":0,"model":"speech-02-hd",
 "cachedAudio":0,"cacheDir":"…/data/voice_cache","asrReady":false,"asrModel":"small"}
```

### POST /api/voice/asr

接受 `multipart/form-data`（字段 `audio` 或 `file`）或原始音频体（`audio/webm`、`audio/wav` 等）。成功 200：

```json
{"text":"明天早上八点叫我起床。","duration_ms":3120,"model":"small","language":"zh"}
```

失败返回 `{code,message,hint}`：

| code | 状态 | 含义 |
|---|---|---|
| `empty_audio` | 400 | 没有收到音频 |
| `asr_unavailable` | 503 | 未安装 faster-whisper，hint 给出安装命令 |
| `asr_model_missing` | 503 | 模型未下载或当前离线 |
| `multipart_unavailable` | 503 | 未安装 python-multipart |
| `asr_failed` | 500 | 解码或推理失败 |

识别引擎 `faster-whisper`，默认 `small` INT8 CPU（`ASR_MODEL` 可切 `base`），首次调用自动下载约 460 MB。

### 提醒台词

`reminder` 事件的 `message` 由 `voice.scripts.reminder_line()` 生成，≤40 字：内置 `sedentary`/`sleep` 用按天轮换的模板，自定义提醒为 `先生，{title}的时间到了。`（超长截断标题）。`voice` 模块缺失时回退旧文案。

## 受控任务与系统管家（P3-5）

`POST /api/modules/tasks` 请求 `{"task":"复杂办事任务","tool":"codex|mcode|agy"}`。Tier 0/1 返回本地处理或轻量建议；Tier 2 返回 `pending_task`，初始状态 `pending_confirmation`，包含任务 ID、工具、摘要和截止时间。创建请求不会启动 CLI。

`POST /api/modules/tasks/{task_id}/confirm` 请求 `{"confirmed":true}` 才会启动任务；`false` 拒绝执行。CLI 使用固定可执行程序及 argv、禁止 shell、超时 120 秒，Codex 默认日预算 5 次，并通过 `/ws/events` 的 `task_progress` 事件推送状态。`POST /api/modules/tasks/{task_id}/cancel` 取消待确认任务；`GET /api/modules/tasks` 返回任务历史。CLI 执行结果和消耗次数写入任务历史与 `cost_ledger`。

`GET /api/modules/sysadmin/apps` 只列出 `settings.sysadmin_allowed_apps` JSON 数组中的应用。`POST /api/modules/sysadmin/apps/action` 接收 `{"name":"白名单名称","action":"start|stop","confirmed":true}`；停止必须确认。`GET /api/modules/sysadmin/jobs` 只读列出 APScheduler 作业。

文件整理 `POST /api/modules/sysadmin/files/preview` 接收 `{"directory":"..."}`，返回待移动清单与 `plan_id`，拒绝系统/程序目录、用户目录根路径及 AppData。`POST /api/modules/sysadmin/files/apply` 必须带 `{"plan_id":"...","confirmed":true}`；只移动、不删除，操作记录写入 `file_op_logs`。`POST /api/modules/sysadmin/files/rollback/{plan_id}` 在原位置可恢复且目标未被占用时回滚。

系统管家不提供删除操作。应用白名单默认空；文件预览计划及任务历史仅保存在运行进程内，服务重启后失效。

## 阶段 3 记忆模块

### GET /api/profile
返回画像对象，字段包括 `nickname`、`city`、`dietary_preferences`、`taboos`、`routines`、`interests`、`notes`。

### PATCH /api/profile
请求体为上述字段的部分更新对象，返回更新后的完整画像。

### GET /api/memories
支持 `category`、`q` 或 `query` 筛选，返回按重要度和更新时间排序的记忆数组。

### POST /api/memories
请求体：`{"category":"preference|taboo|date|event|fact","content":"...","tags":[],"importance":1,"source":"manual"}`。成功返回 201 和记忆对象。

### PATCH /api/memories/{id}
更新记忆字段并返回更新后的对象。不存在返回 404。

### DELETE /api/memories/{id}
删除单条记忆，成功返回 204。

### DELETE /api/memories?confirm=true
清空全部记忆。缺少 `confirm=true` 返回 400，成功返回 204。

### GET /api/memories/export
返回 `{"profile": {...}, "memories": [...]}` JSON。

### 记忆上下文
`memory.context.build_memory_context(user_message, session_id)` 返回 `profile`、`memories`、`recent_history`，其中最近对话最多 10 轮，偏好和忌口会在上下文中稳定保留。

## 阶段 3 对话引擎（P3-1b）

### POST /api/chat → 200

请求：

```json
{"message":"我最近戒糖、不吃辣","session_id":"default","need_voice":true}
```

`message` 必填，去空格后不能为空，≤2000 字（超长截断）；`session_id` 默认 `default`；`need_voice` 默认 true，为 true 时顺带调用语音合成（scene=`chat`）。空白消息返回 422 `{"detail":"消息不能为空"}`。

响应：

```json
{
  "reply_text": "先生，下午茶按“无添加糖、低辣”来选……",
  "voice_text": "先生，下午茶选无糖豆浆或酸奶，配鸡蛋、全麦面包或少量原味坚果。",
  "audio_url": "/api/voice/audio/ba1ccbfd….mp3",
  "new_memories": [{"id":2,"category":"taboo","content":"戒糖","tags":["auto"],"importance":5,"source":"auto"}],
  "cards": [],
  "pending_confirmation": null,
  "session_id": "default",
  "intent": "food",
  "degraded": false,
  "reason": null,
  "model": "MiniMax-M3",
  "usage": {"total_tokens": 1337},
  "voice": {"engine":"minimax","cached":false,"chars_used":53,"degraded":false,"fallback_text_only":false,"reason":null}
}
```

字段说明：

- `reply_text`：屏幕展示的完整回答；模型未带“先生”时由后端补在句首。
- `voice_text`：语音版结论，硬清洗后恒 ≤120 字，不含 `# * _ ~ > | [ ] < >`、反引号、代码块与链接；`need_voice=false` 时不返回 `audio_url` 与 `voice`。
- `new_memories`：本轮自动记下的长期信息（已去重入库），前端可提示“东辰记下了：…”并支持撤销（`DELETE /api/memories/{id}`）。
- `cards` 与 `pending_confirmation`：预留，恒为 `[]` 与 `null`；本接口只走 MiniMax 文本 API 与本地记忆库，绝不调用任何 CLI。
- `intent`：轻量意图钩子，取 `chat|reminder|briefing|food|news|health|task`，仅作分派预留，普通聊天走陪聊链路。
- `degraded=true` 时 `reason` 说明原因、`model` 为 `null`，回复改用本地记忆兜底（仍称呼“先生”、仍返回 `voice_text`），零 Token 计费。

链路：先 `memory.context.build_memory_context(message, session_id)` 取画像、召回记忆（偏好与忌口稳定保留）和最近 10 轮历史，拼进 `DONGCHEN_SYSTEM_PROMPT`；要求模型只输出 `{"reply_text","voice_text"}` 的 JSON，非 JSON 时整段当作 `reply_text`。本轮用户与助手消息写入 `conversations`（助手行带 `voice_summary`），Token 用量以 `chat` 记账。

配置（`.env`）：`MINIMAX_API_KEY`（复用语音 Key）、`MINIMAX_CHAT_MODEL`（默认 `MiniMax-M3`，`MiniMax-M4` 亦可用）、`MINIMAX_CHAT_URL`（默认 `https://api.minimaxi.com/v1/text/chatcompletion_v2`）、`MINIMAX_GROUP_ID`（配置后自动追加 `?GroupId=`）。超时 15 秒；缺 Key、超时或服务异常一律降级，不抛 500。

自动记事规则（`voice/memory_extractor.py`）：只在非疑问句中提取，命中 `不吃/不喝/戒/忌口/过敏`→`taboo`、`喜欢/爱吃/偏好/习惯`→`preference`、`住在/定居/在…工作`→`fact`、含“生日/纪念日”→`date`、含“出差/考试/面试”等→`event`；与已有同分类记忆重复（含互相包含）即跳过，单轮最多 3 条，`source=auto`、`tags=["auto"]`。
