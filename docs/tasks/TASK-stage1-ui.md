# 任务书：阶段 1 界面原型（P1-1 + 地球仪核心修正）

执行 PROMPTS.md 中的 Prompt P1-1（阶段 1：基础两段式界面原型），并遵守以下用户最新修正（优先级高于 PROMPTS.md 原文）：

1. **主界面核心不用莫比乌斯环、不用 Canvas 状态环**，改用用户已做好的 2.5D 灰度旋转地球仪，源码在 `app/globe/`（earth.js / index.html / styles.css）。把它集成为日常 HUD 中央核心组件（如 `GlobeCore`），保留其灰度旋转效果；4 种状态（idle/listening/thinking/speaking）通过地球仪转速/亮度/光晕变化表达即可，不必大改其内部实现。
2. 莫比乌斯环相关内容全部暂缓，不要实现。
3. 其余 P1-1 要求不变：浅色开机简报段、深色日常 HUD、顶栏、字幕条、对话区、底部输入框、快捷胶囊、Mock 调试条、无障碍底线、api.ts 抽象层。
4. 注意 `app/globe/` 里可能有 .git 目录，不要动它、不要在其中运行 git 命令；集成时只引用/复制三个源文件。
5. 完成后按 P1-1 要求输出验收报告，并实际运行 `npm install` 与 `npm run build` 验证 0 报错，把结果写进报告。

先读 PLAN-v2.md 相关章节与 PROMPTS.md 的 P1-1，再动手。
