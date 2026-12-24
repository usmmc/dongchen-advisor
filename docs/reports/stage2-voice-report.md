# 东辰 P2-2 语音与人设验收报告 · 2026-12-24

## 1. 做了什么

在 `voice/` 下完成语音输出、语音输入与人设台词引擎，并按契约挂到 FastAPI；未改 `app/`、`PLAN.md`、`PLAN-v2.md`、`PROMPTS.md`，未改后端已有接口的字段形状。

**新增文件**

- `voice/persona.py`：锁定 `东辰 / 先生 / male-qn-jingying / speed 1.0 / pitch 0 / mp3`、字数上限（简报 180、提醒 40、对话语音 120）与 `DONGCHEN_SYSTEM_PROMPT`（称呼、结论先行、停顿节奏、禁止说教与客服套话、不冒充真人）。
- `voice/scripts.py`：台词引擎。分时段问候（清晨/上午/中午/下午/傍晚/晚上/深夜）、节日问候（平安夜、元旦、春节、生日、圣诞节等）、天气/硬件/待办分句、`build_briefing()`（非空数组、合计 ≤180 字、必含“先生”、超长自动降为紧凑版再硬裁剪）、`reminder_line()`（每条 ≤40 字，按天轮换模板以便复用缓存）、`spoken_summary()`（语音版结论 ≤120 字）。
- `voice/lines.py`：`docs/api-contract.md` 约定的 `voice.lines.build_briefing` 兼容别名，`modules/briefing.py` 无需改动即自动启用东辰口播稿。
- `voice/tts.py`：MiniMax TTS 封装。请求体 `model/text/voice_setting/audio_setting`，`base_resp.status_code` 校验，`data.audio` 支持 hex、base64 与 URL 三种返回；`sha256(text|voice_id|speed|pitch|model|format)` 永久缓存到 `data/voice_cache/<hash>.mp3` 并写 `tts_cache` 索引；命中不调 API、`chars_used=0`、不入账；合成前检查当日/当月字数（日上限可用 `settings.tts_daily_limit` 覆盖），超额、无 Key、8 秒超时或任何异常统一降级：先试本机 pyttsx3/SAPI5 生成 `.local.wav`，再退到纯字幕 `fallback_text_only:true`，全程 200 且零计费。
- `voice/asr.py`：本地 `faster-whisper`（`small` INT8 CPU，可配 `ASR_MODEL`）转写，懒加载；依赖或模型缺失时返回 `asr_unavailable` / `asr_model_missing` 及中文安装引导，不崩溃。
- `voice/router.py`：`POST /api/voice/tts`、`GET /api/voice/audio/{filename}`（白名单正则，防目录穿越）、`GET /api/voice/status`、`POST /api/voice/asr`（multipart 字段 `audio`/`file` 或原始音频体）。
- `tests/test_voice_persona.py`：11 个用例；`tests/smoke_stage2_voice.py`：真实自测脚本。

**改动文件**

- `core/main.py`：`app.include_router(voice_router)`。
- `modules/telemetry.py`：`voiceServiceReady` / `voiceEngineLabel` 与语音自检项改为 `voice.tts.ready()` 的真实状态（`在线` 或 `字幕模式`）。
- `modules/reminders.py`：`reminder` 事件 `message` 改由 `voice.scripts.reminder_line()` 生成（≤40 字），`voice` 缺失时回退旧文案。
- `requirements.txt`：新增 `python-multipart`、`faster-whisper`、`pyttsx3`；`.env.example`：补 `MINIMAX_GROUP_ID`、`MINIMAX_TTS_MODEL`、`MINIMAX_TTS_URL`、`TTS_SPEED`、`ASR_MODEL`（`MINIMAX_API_KEY` 原已存在）。
- `docs/api-contract.md`：新增“语音（P2-2）”章节，并同步健康检查语音字段、简报钩子与提醒 `message` 示例。

## 2. 怎么验证

Windows、Python 3.12.8、仓库根目录执行。

```powershell
.\.venv\Scripts\ruff check voice core modules tests
.\.venv\Scripts\pytest tests -q
.\.venv\Scripts\python -X utf8 tests\smoke_stage2_voice.py
```

| 命令 | 结果 |
|---|---|
| ruff | All checks passed |
| pytest（含后端回归） | **18 passed**，1 条 Starlette TestClient 弃用警告 |
| smoke_stage2_voice.py | **12/12 项通过** |

pytest 覆盖：人设常量锁定、24 小时问候、节日识别、简报口播 24 时段与缺失/超长/异常上下文均 ≤180 字且含“先生”、四类提醒 ≤40 字、缓存命中（三次调用仅 2 次 HTTP，命中那次零计费）、`allow_cache:false` 强制重合成、超额熔断、无 Key 降级、服务错误码 1004 与超时降级且零计费、场景裁剪、路由 422/404/503 与 ASR 引导、语音路由已挂载、健康检查语音状态随 Key 变化。

自测实测输出（无 Key 环境）：

```text
时段：晚上｜节日：平安夜
开机问候：先生，晚上好。
简报口播（运行中的后端 /api/briefing/today，97 字）：
    先生，晚上好。
    今晚平安夜，先生，记得吃个苹果。
    北京阴，-1.5度，注意保暖，穿厚外套。
    本机有一处要留意，CPU 4.3%，内存 72.7%，系统盘只剩 9.0 GB。
    今天没有待办，节奏自己把握。
提醒[sedentary]（9 字）：先生，起来走走吧。
提醒[water]（7 字）：先生，喝口水。
提醒[sleep]（12 字）：先生，夜深了，早点休息。
提醒[schedule]（11 字）：先生，取件的时间到了。
Key 已配置：False｜引擎：字幕模式（未配置语音 Key）｜模型：speech-02-hd
首次：14 ms，degraded=True，fallback_text_only=True，reason=未配置 MINIMAX_API_KEY，暂以字幕播报。（本地语音也不可用）
二次：7 ms，同上；当日计费字数：0 → 0
faster-whisper 已安装：False｜模型：small
运行中实例 POST /api/voice/tts → 404
```

结论要点：口播稿直接由运行中的后端返回，说明 `voice.lines` 钩子已生效；TTS 在无 Key 时走纯字幕降级且零计费；路由已挂载但运行中的进程启动于本次改动之前，需重启才对外暴露。

**未执行的验证**：本机 `.env` 未配置 `MINIMAX_API_KEY`（由 `core.config` 判定，未读取或打印密钥），因此**真实合成与真实缓存命中未实测**，仅由 Mock 传输层覆盖；pyttsx3 与 faster-whisper 未安装，本地语音降级与真实转写也未实测。

## 3. 遗留问题

- **需重启后端**：`POST /api/voice/tts` 等路由与新的语音健康状态要重启 `uvicorn core.main:app --host 127.0.0.1 --port 18765` 后才生效；本次未重启运行中的实例（端口 18765 仍由原进程监听）。
- **配 Key 后复测**：在 `.env` 填入 `MINIMAX_API_KEY` 后重跑 `tests/smoke_stage2_voice.py`，应看到真实 mp3、第二次命中缓存且响应 <200ms；海外账号需设 `MINIMAX_TTS_URL=https://api.minimax.io/v1/t2a_v2`。模型默认 `speech-02-hd`，可切 `speech-2.6-hd` / `speech-2.8-hd`。
- **ASR 首次下载**：`pip install faster-whisper` 后首次调用自动下载 `small` 模型（约 460 MB），需联网；未安装前接口返回 503 与中文引导，前端 P2-3 需按 `code` 提示。
- **本地语音兜底未装**：`pyttsx3` 未安装，当前降级直接落到纯字幕；安装后自动改走 SAPI5 wav。
- **缓存键扩展**：在任务书四要素基础上追加 `model` 与 `format`，避免换模型后命中旧音频；已写入契约。
- **春节与生日**：春节用内置公历日期表（2026–2030），超出年份需补充；生日问候需上游传入 `birthday`（MM-DD），当前简报未提供该字段。
- **P2-3 对接**：前端需处理 `degraded`、`fallback_text_only`、`clipped`、`engine` 字段与 `/api/voice/status`；提醒 `message` 文案已变为“先生，{标题}的时间到了。”。
