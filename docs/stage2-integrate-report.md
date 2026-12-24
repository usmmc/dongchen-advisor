# 东辰 P2-3 前后端活人感联调验收报告 · 2026-12-24

## 1. 做了什么

完成阶段 2 前后端全量联调（P2-3），将前端 `app/` 从 Mock 切换为真实本机后端 `http://127.0.0.1:18765` 与 `ws://127.0.0.1:18765/ws/events`，同时修正默认天气定位并重启后端使语音路由对外生效。地球仪 2.5D 核心（`GlobeCore`）保持不变，未做莫比乌斯环。

### 1.1 默认城市修正与后端重启
- **默认城市改为昆明（云南）**：
  - `modules/briefing.py`：默认城市由 `北京` 改为 `昆明`，新增 `resolve_city()` 支持 `settings.city` > `.env` 的 `CITY` > 默认 `昆明`（自动兼容 `昆明市` / `云南昆明` 写法）。
  - `.env.example`：更新为 `CITY=昆明` 并补充可配置城市说明。
  - `docs/api-contract.md`：同步默认城市与口播示例为昆明。
  - `app/src/components/DailyHud.tsx`：在「设置」预留抽屉中明确说明当前生效城市、`.env` 的 `CITY` 修改方式及阶段 4 可视化设置入口。
- **重启后端**：停掉旧 `uvicorn` 进程，使用 `.venv\Scripts\python.exe -m uvicorn core.main:app --host 127.0.0.1 --port 18765` 重新启动，验证 `/api/voice/tts`、`/api/voice/status`、`/api/voice/asr`、`/api/voice/audio/{filename}` 全部生效，且 `/api/briefing/today` 已输出昆明真实天气与东辰口播稿。

### 1.2 前端真实通信、语音与交互联调（`app/`）
- **接口层与类型（`app/src/services/api.ts`、`app/src/types/dongchen.ts`）**：
  - 默认对接真实后端 `http://127.0.0.1:18765`；保留 `?demo=1` 离线 Mock 演示模式。
  - 接入 `GET /api/system/health`、`GET /api/briefing/today`、`GET /api/voice/status`、`GET /api/cost/summary`、`POST /api/voice/tts`、`POST /api/voice/asr`、`GET/POST /api/reminders`、`POST /api/reminders/{id}/action`。
  - **输入框真实分发（明确标注）**：阶段 2 后端尚未挂载自由对话接口 `POST /api/chat`（计划阶段 3 P3-1b 上线）。当前输入框优先走已上线真实接口（查简报/天气/硬件 → `/api/briefing/today` + `/api/system/health`；查/新建提醒 → `GET/POST /api/reminders`；查语音与额度 → `/api/voice/status` + `/api/cost/summary`），其余输入会探测 `POST /api/chat`，若返回 404 则给出温和说明并在消息标签明确标注 `阶段 2 指令路由（/api/chat 待阶段 3 上线）`；阶段 3 上线后自动无缝接管。
- **WebSocket 实时事件与断线重连（`app/src/services/ws.ts`、`app/src/App.tsx`）**：
  - 建立 `ws://127.0.0.1:18765/ws/events` 长连接，支持指数退避自动重连（1s → 15s 上限）。
  - 实时消费 `telemetry` 刷新顶栏 CPU / 内存 / 网络读数；消费 `reminder` 推送主动提醒（`silent: true` 仅记录顶栏「静默提醒」角标，不弹窗、不播音；非静默则弹出 `ReminderToast` 并播报短语音）。
  - 后端断连时不白屏崩溃，顶栏温和显示「后端重连中…」，恢复后自动切回「后端在线」。
- **音频防重叠播放与“唤醒东辰”交互（`app/src/hooks/useAudioPlayer.ts`、`app/src/components/BootBriefing.tsx`）**：
  - 单通道音频队列防重叠，新语音起播或跳过/静音时自动中止前一条音频并同步字幕。
  - 有 `MINIMAX_API_KEY` 时真实合成并播放 `male-qn-jingying` 音频（复用本地 SHA256 缓存）；若浏览器拦截自动播放（`NotAllowedError`），在开机简报页中央展示克制醒目的「唤醒东辰」卡片，点击一次即解锁音频并继续播报。
  - 无 Key 或额度超限降级为 `fallback_text_only: true` 时，自动按字幕节奏平滑走完开机简报进入 HUD，同时展示字幕降级提示条与「唤醒东辰」预解锁按钮。
  - 正确处理 `temperatureC === null`（显示 `--` / `暂未获取`，绝不显示 `0°C`）、节日徽章与动态自检告警计数。
- **按住说话语音输入（`app/src/hooks/useVoiceRecorder.ts`、`app/src/components/DailyHud.tsx`）**：
  - 支持按住底部麦克风按钮或长按 `Alt+Space` 调用 `MediaRecorder` 录音，地球仪切为 `listening`，松手上传至 `POST /api/voice/asr` 并将识别文本回填输入框聚焦。
  - 麦克风权限被拒、设备缺失、录音过短或后端返回 `asr_unavailable` / `asr_model_missing` 等错误均以内联可关闭提示条展示原因与安装引导，全程零原生 `alert()` / `confirm()`。
- **提醒卡片健壮性（`app/src/components/ReminderToast.tsx`）**：
  - 格式化后端 ISO 时间戳；三个按钮（`知道了`、`推迟 30 分钟`、`今日不再提醒`）真实提交 `POST /api/reminders/{id}/action`，失败时内联提示不吞错。

---

## 2. 怎么验证

### 2.1 后端代码检查与单元测试
```powershell
.\.venv\Scripts\ruff check core modules voice tests
.\.venv\Scripts\pytest tests -q
```
- **结果**：Ruff `All checks passed!`；pytest **18 passed**（含新增的默认城市为 `昆明` 断言）。

### 2.2 前端构建与 WCAG AA 对比度检查
```powershell
Push-Location app; npm run build; Pop-Location
node "$env:USERPROFILE\.gemini\config\skills\apple-design\scripts\contrast.mjs" --fg ... --bg ...
```
- **构建结果**：`tsc -b && vite build` **0 报错**（产物 `dist/assets/index-DzkxfR8M.js` 226.96 kB，`index-CusucyFJ.css` 36.19 kB，耗时 2.08s）。
- **对比度校验**：浅色简报段与深色 HUD 段全部 13 组文本/状态前景色与背景色对均通过（最低 `5.59:1`，最高 `18.02:1`，全部满足 ≥ `4.5:1`）。

### 2.3 前后端真实联调自测（无头 Edge CDP 全链路实测）
同时启动真实后端（`http://127.0.0.1:18765`）与前端（`http://127.0.0.1:5173`），驱动本机 Microsoft Edge 实测完整交互链路：

| 验收项 | 实测结果 |
|---|---|
| 开机简报真实数据 | 页面展示 `昆明 · 阴 15.7°C (5.9～19.3℃ · Open-Meteo)`，无北京残留；自检项与东辰口播稿实时来自后端 |
| TTS 与“唤醒东辰” | 无 Key 阶段验证返回 `200 / engine=text / fallback_text_only=true / 零计费`；本机配置 `.env` Key 后实测 MiniMax `male-qn-jingying` 真实合成与本地缓存命中（已缓存 12 条 mp3），浏览器拦截自动播放时展示「唤醒东辰」，点击后解锁并完整播放 |
| 开机自动进 HUD | 播完 5 段简报语音 + 2 秒倒计时后自动淡入深色 HUD（缓存命中下耗时 `8.42s`），2.5D 地球仪 Canvas 正常渲染 |
| WebSocket 实时遥测 | 顶栏显示「后端在线」，连续采样 4 帧 CPU/内存读数随 3 秒推送实时变化（`50% → 100% → 100% → 87.5%`，内存 `76.4% → 77.1% → 76.7% → 76.4%`） |
| 输入框真实接口 | 输入「汇报今日简报」真实调用 `/api/briefing/today` + `/api/system/health` 并展示结构化卡片与接口来源标注 |
| 设置预留城市说明 | 点击「设置」抽屉正确显示当前生效城市 `昆明` 与 `.env` `CITY` 配置说明 |
| 主动提醒推送与动作 | 通过 `POST /api/reminders` 触发真实提醒：冷却期内 `schedule` 正确收入顶栏「静默提醒 1」角标；非冷却 `water` 提醒实时弹出右上角卡片并播报短语音，点击「推迟 30 分钟」返回 `HTTP 200` 并收起，测后已清理测试提醒 |
| 断连与自动重连 | 停止后端后 HUD 不白屏崩溃，顶栏切换为「后端重连中…」；重启后端后自动指数退避重连恢复为「后端在线」 |
| 语音输入 ASR 降级 | `POST /api/voice/asr` 在未装 `faster-whisper` 时返回 `503` 及中文引导，前端按内联提示条优雅降级 |
| 离线演示模式与零报错 | `?demo=1` 正常渲染演示模式；全流程浏览器 `page_exceptions = 0`、`console_errors = 0` |

---

## 3. 遗留问题与后续注意

- **自由陪聊接口（`/api/chat`）**：阶段 2 尚未实现，输入框已按真实简报/提醒/账本指令分发并明确标注；待阶段 3（P3-1b）上线 `POST /api/chat` 后，前端无需大改即可自动接管自由对话。
- **本地离线 ASR（`faster-whisper`）**：本机尚未安装 `faster-whisper`，按住说话松手后前端会显示清晰的内联安装指引；如需启用离线语音转写，在 `.venv` 执行 `pip install faster-whisper`（首次调用需联网下载约 460 MB `small` 模型）。
- **浏览器自动播放策略**：现代 Chromium/Edge 首次打开页面未发生用户点击前可能拦截音频播放，点击一次「唤醒东辰」即可在本次会话内永久解锁。

---

## 4. 用户本地打开的完整命令

在项目根目录 `C:\Users\Administrator\jingzhao-advisor` 下打开两个 PowerShell 窗口分别启动前后端：

### 窗口 1：启动后端（`127.0.0.1:18765`）
```powershell
cd C:\Users\Administrator\jingzhao-advisor
.\.venv\Scripts\python.exe -m uvicorn core.main:app --host 127.0.0.1 --port 18765
```

### 窗口 2：启动前端（`127.0.0.1:5173`）
```powershell
cd C:\Users\Administrator\jingzhao-advisor\app
npm run dev
```

### 浏览器访问地址
- **真实前后端联调模式**：`http://127.0.0.1:5173/`
- **离线 Mock 演示模式**：`http://127.0.0.1:5173/?demo=1`
- **切换天气城市**：在仓库根目录 `.env` 中设置 `CITY=昆明`（或其他国内城市如 `上海`、`杭州`）并重启窗口 1 后端即可生效。
