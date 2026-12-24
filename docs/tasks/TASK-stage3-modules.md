# 任务书：阶段 3 生活/消费 + 资讯 + 健康模块（P3-2、P3-3、P3-4）

依次执行 PROMPTS.md 中的 Prompt P3-2（生活顾问与消费顾问）、P3-3（资讯顾问）、P3-4（健康生活），投喂对象 Codex。
补充约束：
1. 先读 PLAN-v2.md、PROMPTS.md 对应全文、docs/api-contract.md 再动手；不改前端，不动 app/globe/。
2. 外部数据优先免 Key 方案；需 Key 的优雅降级并在报告说明，不要卡住。默认城市昆明。
3. 对话意图钩子（food/news/health）要真正分派到对应模块并返回 cards。
4. 改完重启后端自测各模块主要接口，跑全部测试无回归。
5. 验收报告写入 docs/stage3-modules-report.md，终端输出简短版。
