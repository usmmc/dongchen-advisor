# 任务书：阶段 2 前后端联调（P2-3）

执行 PROMPTS.md 中的 Prompt P2-3（前后端活人感联调），投喂对象为 Antigravity。

补充约束：
1. 先读 PLAN-v2.md、PROMPTS.md 的 P2-3 全文、docs/api-contract.md、docs/stage2-backend-report.md、docs/stage2-voice-report.md，再动手。
2. 后端在 127.0.0.1:18765，语音路由需重启后端才生效：联调前先重启 uvicorn（停掉旧进程，用 .venv 里的 python 启动 core.main:app）。
3. 天气默认定位在北京是错的：改为可配置城市，默认昆明（云南），配置项写入 .env.example 并在设置预留入口说明；简报口播随之更新。
4. 前端 app/ 把 Mock 换成真实接口：开机简报走真实自检+天气+台词，HUD 读数走 WebSocket 遥测，输入框走真实对话接口（如尚无对话接口则走简报/提醒相关接口并明确标注），提醒卡片走真实提醒推送。地球仪核心保持不变，莫比乌斯环不做。
5. TTS 无 Key 时走字幕降级并给出"唤醒东辰"交互解锁自动播放；有 Key 时真实播放。
6. 完成后实际启动前后端自测：构建 0 报错、页面能走完开机简报进 HUD、读数实时变化。验收报告写入 docs/stage2-integrate-report.md，终端输出简短版，并写明用户本地打开的完整命令。
