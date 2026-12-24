# 任务书：阶段 2 语音与人设（P2-2）

执行 PROMPTS.md 中的 Prompt P2-2（语音系统 MiniMax TTS + 缓存 + 本地 ASR 与东辰人设台词引擎），投喂对象为 MiniMax Code。

补充约束：
1. 先读 PLAN-v2.md、PROMPTS.md 的 P2-2 全文、docs/api-contract.md 与 docs/stage2-backend-report.md，再动手。后端已完成并在 127.0.0.1:18765 运行，不要改后端已有接口，只按契约扩展语音相关部分。
2. 音色锁定 MiniMax `male-qn-jingying`（speed 1.0、pitch 0）；MiniMax API Key 从 .env 读取（MINIMAX_API_KEY），.env.example 里补上该变量名；没有 Key 时优雅降级为纯字幕模式并在报告说明，不要卡住。
3. 台词人设：东辰称呼用户"先生"，沉稳靠谱、言简意赅、偶尔少年气；开机问候分时段，平安夜等节日有特别问候。
4. 完成后自测：台词引擎生成开机问候与简报口播文本；TTS 有 Key 时真实合成一句并验证缓存命中，无 Key 时验证降级路径。命令与结果写进验收报告 `docs/stage2-voice-report.md`，终端输出简短版。
