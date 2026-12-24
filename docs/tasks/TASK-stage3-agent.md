# 任务书：阶段 3 办事能力与系统管家（P3-5）

执行 PROMPTS.md 中的 Prompt P3-5，投喂对象 Codex。
补充约束：
1. 先读 PLAN-v2.md、PROMPTS.md 的 P3-5 全文、docs/api-contract.md 再动手；不改前端，不动 app/globe/。
2. 三家 CLI 路由必须受控：任务先经确认（pending_confirmation）再执行，白名单命令、超时与成本记账齐全；本机三家 CLI 均已登录可用（mcode 在 ~/.minimax-code、codex 在 PATH、agy 在 %LOCALAPPDATA%\agy\bin）。
3. 系统管家只做安全操作：状态监控、软件启停白名单、文件整理需确认，禁止危险删除。
4. 改完重启后端自测：派一个只读小任务走完确认→执行→回结果全流程；跑全部测试无回归。
5. 验收报告写入 docs/stage3-agent-report.md，终端输出简短版。
