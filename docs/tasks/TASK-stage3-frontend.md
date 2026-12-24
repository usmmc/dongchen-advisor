# 任务书：阶段 3 前端集成（P3-6）

执行 PROMPTS.md 中的 Prompt P3-6，投喂对象 Antigravity。
补充约束：
1. 先读 PLAN-v2.md、PROMPTS.md 的 P3-6 全文、docs/api-contract.md、docs/ui-arc-report.md 再动手；后端模块已全部完成（记忆/陪聊/生活消费/资讯/健康/办事/系统管家）。
2. 保持现有圆弧布局与无边框风格：地球仪居中、上/右/下三段圆弧、左半边留空（功能面板从上半弧入口以无边框抽屉/悬浮层打开，不要占左半边常驻）。
3. 对话卡片（food/news/health 等）、任务确认卡片（pending_confirmation 确认/取消）、记忆查看、健康打卡都要能在界面操作并走真实接口。
4. 不改后端接口，不动 app/globe/。
5. 构建 0 报错，无头浏览器实测主要流程并截图 docs/shots/stage3-*.png；验收报告写入 docs/stage3-frontend-report.md，终端输出简短版。
