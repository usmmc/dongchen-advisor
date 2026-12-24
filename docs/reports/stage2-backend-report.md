# 东辰 P2-1 后端验收报告 · 2026-12-24

## 1. 做了什么

完成本机 FastAPI 服务、SQLite WAL 初始化、硬件自检、天气简报、主动提醒与成本账本。仅监听 `127.0.0.1:18765`。未修改 `app/` 和计划文件。

- `core/`：配置、数据库、成本检查、WebSocket 和服务生命周期。`data/dongchen.db` 包含 settings、reminders、tts_cache、cost_ledger、user_profile、memories、conversations、health_logs，另有 memories_fts 和同步触发器。
- `modules/`：CPU、内存、系统盘、网络和可选 NVML；免 Key 天气、节日、待办、口播兜底；APScheduler 恢复单次/每日/每周规则，支持久坐、深夜、全屏、免打扰、冷却和分类开关。
- [接口契约](../api-contract.md)：GET `/api/system/health`、`/api/briefing/today`、`/api/cost/summary`；GET/POST `/api/reminders`，GET/PATCH/DELETE `/api/reminders/{id}`，POST `/api/reminders/{id}/action`；WS `/ws/events`。

## 2. 怎么验证

Windows、Python 3.12.8，在仓库根目录执行。服务已后台运行，复现时不要重复占用端口。

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -q -r requirements.txt --disable-pip-version-check
.\.venv\Scripts\python -m pip check
.\.venv\Scripts\ruff check core modules tests
.\.venv\Scripts\pytest tests/test_stage2_backend.py
.\.venv\Scripts\uvicorn core.main:app --host 127.0.0.1 --port 18765
```

依赖一致，Ruff 通过，pytest **7 passed**（Starlette TestClient 使用 AnyIO 旧别名，1 条弃用警告）。覆盖 WAL/FTS5、账本日月边界和预算、天气超时、提醒 CRUD/重启注册/推迟/静音、跨夜免打扰、冷却、全屏、空闲重置、深夜单次和跨年重复计算。自动化测试使用临时库。

另开终端执行真实 HTTP 和 WebSocket 冒烟：

```powershell
.\.venv\Scripts\python -X utf8 tests/smoke_stage2.py
```

| 项目 | 最终实测 |
|---|---|
| health | 200；CPU 4.2%，内存 5.73/7.96 GiB，系统盘剩余 9.02 GiB，网络在线 563 ms，显存 0.59/2 GiB |
| briefing | 200；无 Key，Open-Meteo 北京多云 −1.6°C，−4.3～1.0°C，星期四、平安夜、0 条待办 |
| cost | 200；本日、本月 TTS 与 CLI 均为 0 |
| 提醒 | 新增 201、列表 200、修改 200，约 5 秒后收到修改后的 reminder；snooze、mute_today、ack 均 200；删除 204、复查 404，测试提醒已清除 |
| 遥测和负载 | 连续 5 帧间隔 2.989、3.013、2.997、2.995 秒；混合请求首轮 3.2%，复测 1.5%。单独保持 WS，psutil 对监听进程采样 34.14 秒、12 帧，平均 CPU 0.4%，满足后台 <2% |

首次网络探测遇证书主机名不匹配，换用 HTTPS 可达端点。后台启动分别重定向 stdout 和 stderr 后，`data/stage2-access.log`、`data/stage2-server.log` 复核无异常。

## 3. 遗留问题

- P2-2 接入 `voice.lines.build_briefing` 和语音状态；当前使用内置台词。P2-3 前端仍为 Mock，接入时处理 `temperatureC:null`、`silent:true`。资讯待后续模块。
- 未提供和风 Key，未实测付费或鉴权路径。驱动返回 GPU 温度 0°C，不能据此认定实际温度。久坐和全屏边界使用模拟输入验证，未进行 50 分钟真人久坐或全屏游戏实测。
