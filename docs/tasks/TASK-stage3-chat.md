# 任务书：阶段 3 陪聊对话引擎（P3-1b）

执行 PROMPTS.md 中的 Prompt P3-1b，投喂对象 MiniMax Code。
补充约束：
1. 先读 PLAN-v2.md、PROMPTS.md 的 P3-1b 全文、docs/api-contract.md、docs/stage3-memory-report.md 再动手；记忆后端已完成，按契约对接；不改前端，不动 app/globe/。
2. 对话大模型如需 Key 从 .env 读取；已有 MINIMAX_API_KEY，可用 MiniMax 对话模型；无可用模型时优雅降级并说明。
3. 东辰人设不变：称呼"先生"，沉稳靠谱、言简意赅、偶尔少年气；回复分口播版与展示版。
4. 改完重启后端自测 POST /api/chat 真实对话一轮（能记住刚说的信息），验收报告写入 docs/stage3-chat-report.md，终端输出简短版。
