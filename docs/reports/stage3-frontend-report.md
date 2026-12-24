# 东辰 · 阶段 3 前端集成（P3-6）验收报告

> 日期：2026-12-24
> 执行范围：仅改动 `app/src/` 前端代码与 `docs/` 验收报告及截图；**未改动任何后端接口（`core/`、`modules/`、`memory/`、`voice/`），未改动 `app/globe/` 原文件**。

---

## 一、做了什么

### 1. 数据契约与通信层升级
- [`app/src/types/dongchen.ts`](../../app/src/types/dongchen.ts)：补充阶段 3 全量 TypeScript 类型（用户画像、长期记忆、生活/消费推荐、资讯订阅与资讯流、健康打卡与 7 日汇总、受控办事任务、系统管家应用/文件整理/调度作业、富对话卡片联合类型 `RichChatCard`）。
- [`app/src/services/api.ts`](../../app/src/services/api.ts)：接入阶段 3 全部真实 REST 接口（`/api/profile`、`/api/memories*`、`/api/modules/life/recommend`、`/api/modules/shopping/advise`、`/api/modules/news/*`、`/api/modules/health/*`、`/api/modules/tasks*`、`/api/modules/sysadmin/*`、`/api/reminders*`），并实现 `sendChatMessage` 对话与业务模块统一分发（含静音态自动传 `need_voice: false` 节省 TTS 额度）。
- [`app/src/services/ws.ts`](../../app/src/services/ws.ts) 与 [`app/src/App.tsx`](../../app/src/App.tsx)：接入 WebSocket `task_progress` 实时事件订阅，贯穿主对话区与系统管家抽屉。

### 2. 对话内结构化卡片（`app/src/components/cards/`）
保持无边框（`border: 0`）、正文内容层不使用 `backdrop-filter`（遵守 `liquid-glass.md` 分层原则）：
- [`RecommendCard.tsx`](../../app/src/components/cards/RecommendCard.tsx)：统一渲染生活推荐卡（名称、分类、预算、地址、高德地图外链与降级营业状态提示）、消费顾问卡（三档方案优缺点对比、参考价、京东/淘宝/携程/12306/美团直达链接与“只建议不代付”免责声明）、资讯摘要卡（清洗 RSS HTML 标签并附原文外链）、健康今日进度卡（附一键“喝水 +1 杯”与直达健康面板按钮）及通用信息卡。
- [`MemoryNoticeBar.tsx`](../../app/src/components/cards/MemoryNoticeBar.tsx)：当对话返回 `new_memories` 时在消息下方温和提示“东辰记住了：…”，每条附分类徽标与一键“撤销”按钮（调用 `DELETE /api/memories/{id}` 并同步刷新记忆抽屉）。
- [`TaskConfirmCard.tsx`](../../app/src/components/cards/TaskConfirmCard.tsx)：当返回 `pending_confirmation` 时展示拟调用智能体（`codex` / `mcode` / `agy`）、任务摘要、当日剩余配额与 120s 超时说明，提供“确认执行 / 取消任务”；执行中通过 WebSocket `task_progress` 实时更新状态并提供“中止任务”按钮。

### 3. 右侧无边框渐进披露功能抽屉与 4 个业务面板
保持原有地球仪居中、上/右/下三段圆弧与左半边完全留空风格；从上半弧「功能 / 记忆」入口呼出位于右半区的无边框毛玻璃抽屉（`width: min(440px, calc(100vw - 40px))`，抽屉打开时右上自检异常浮标自动让位避免遮叠）：
- [`DrawerPanel.tsx`](../../app/src/components/DrawerPanel.tsx) & [`DrawerPanel.module.css`](../../app/src/components/DrawerPanel.module.css)：4 标签页（记忆 / 资讯 / 健康 / 管家）切换与 `Esc` 关闭。
- [`panels/MemoryPanel.tsx`](../../app/src/components/panels/MemoryPanel.tsx)：用户画像编辑（称呼、城市、忌口、饮食偏好、作息）与“保存偏好”；记忆关键词搜索与分类筛选；手动新增、行内编辑、单条删除、导出 JSON；清空全部记忆配内联二次确认条与取消键。
- [`panels/NewsPanel.tsx`](../../app/src/components/panels/NewsPanel.tsx)：订阅列表与外部 RSS 抓取独立并发加载（本地订阅毫秒级即出）；支持快速追加关键词、增删/启停订阅源（含新闻/赛事/行情分类）、一键刷新（离线回退缓存提示 `stale`）、一键重播今日简报，以及按来源分组展示清洗后的原文外链资讯流。
- [`panels/HealthPanel.tsx`](../../app/src/components/panels/HealthPanel.tsx)：今日喝水/运动/久坐活动进度条与一键打卡（含日期补录）、最近打卡一键撤销（`DELETE /api/modules/health/checkin/{id}`）及近 7 日趋势列表。
- [`panels/SysAdminPanel.tsx`](../../app/src/components/panels/SysAdminPanel.tsx)：硬件实时详情与当日额度、**安全文件整理（强制 Dry-Run 预览清单 → 确认执行整理 → 一键撤销此次整理回滚，严禁无预览执行与永久删除）**、受控办事任务发起与历史（复用 `TaskConfirmCard`）、白名单软件启停（停止带内联二次确认）、自定义提醒 CRUD（删除带二次确认）及后台调度作业列表。

### 4. 主 HUD 与右半弧对话流集成
- 更新 [`DailyHud.tsx`](../../app/src/components/DailyHud.tsx) 与 [`ChatPanel.tsx`](../../app/src/components/ChatPanel.tsx)：将上半弧「功能」「记忆」入口对接 `DrawerPanel`，下半弧快捷胶囊更新为「今日简报」「今晚吃什么」「消费比价」「喝水打卡」，右半弧无缝挂载全部结构化卡片、记忆新增提示条与办事确认卡。

---

## 二、怎么验证

### 1. 构建与边界核验
- `cd app && npm run build`（`tsc -b && vite build`）：**0 报错**（产物 `dist/assets/index-B8lRXPqp.css` 45.14 kB，`dist/assets/index-BZMw-YuM.js` 302.98 kB，耗时 `2.24s`）。
- 范围核验：后端目录（`core/`、`modules/`、`memory/`、`voice/`）及 `app/globe/` 均 **0 修改**。

### 2. WCAG AA 对比度校验（`apple-design/scripts/contrast.mjs`）
全部 18 组新增抽屉、表单、状态徽标与卡片色对 **100% PASS（≥ 4.5:1）**：
- 正文 `#f2f5fa` / 面板 `#11151e`：**`16.71:1`**；次级 `#c1cbe0` / `#171d29`：**`10.36:1`**；辅助 `#98a6be` / `#171d29`：**`6.86:1`**
- 强调蓝 `#73baff` / `#13253e`：**`7.49:1`**；成功绿 `#52daa2` / `#122921`：**`8.73:1`**；提醒琥珀 `#f2bb63` / `#2c2212`：**`8.97:1`**
- 警示红 `#ff8289` / `#311519`：**`7.03:1`**（悬停 `#461e24`：**`5.98:1`**）；主按钮 `#ffffff` / `#1766d6`：**`5.37:1`**（悬停 `#1355b5`：**`7.01:1`**）

### 3. 无头浏览器端到端实测（Microsoft Edge Headless + 真实后端 `127.0.0.1:18765`）

| 验收路径 | 实测结果 |
|---|---|
| 1. 聊天自动记事 → 记忆抽屉可见 → 删除后刷新消失 | 发送“我不吃香菜，喜欢喝清淡菌菇汤”→ 渲染 `MemoryNoticeBar`（“东辰记住了：忌口 不吃香菜”）；记忆抽屉可见 → 删除（id=4）→ 刷新页面重开抽屉确认 `stillExistsAfterReload = false`（PASS） |
| 2. 对话结构化卡片（生活推荐 / 消费比价 / 办事任务确认） | 问“今晚吃什么，预算60”渲染 4 张生活卡片含高德外链；问“预算 300 买无线静音鼠标”渲染 3 档比价卡含京东/淘宝外链与免责声明；发起“用脚本批量重命名照片文件夹里的文件”渲染 `TaskConfirmCard`（`pending_confirmation`），点击“取消任务”后真实转为 `cancelled`（PASS） |
| 3. 资讯抽屉添加关键词并刷新 | 在资讯抽屉追加关键词“量子计算”并持久化至订阅源，点击“刷新资讯”实测拉取 `10 条` 真实 RSS 资讯并清洗 HTML 标签，原文外链可点击（PASS） |
| 4. 健康抽屉打卡与撤销 | 喝水初始 `0 / 8 杯` → 点击“喝水 +1”实时增至 `1 / 8 杯` 并刷新进度条与最近打卡列表 → 点击“撤销”准确回退至 `0 / 8 杯`（PASS） |
| 5. 系统管家文件整理 Dry-Run → 应用 → 回滚 | 输入测试目录 `C:\Temp\dongchen_stage3_test`（3 个测试文件）→ 先展示 3 项 Dry-Run 移动预览 → 点击“确认执行整理”核验磁盘已归档至 `文档/图片/压缩包` → 点击“撤销此次整理”核验 3 个文件全部恢复原位（PASS） |
| 6. 圆弧无边框布局与双分辨率适配 | `1920×1080`：`borderedCount = 0`，球心偏移 `0px`，抽屉右半区 `left = 1460px`；`1024×700`：`borderedCount = 0`，抽屉 `left = 564px > 512px`，左半边全程 0 侵入；控制台与页面错误均为 `0`（PASS） |

---

## 三、验收截图（`docs/shots/`）

1. 主界面对话区富卡片与任务确认卡（`1920×1080`）：[`docs/shots/stage3-01-chat-cards.png`](../shots/stage3-01-chat-cards.png)
2. 记忆档案与用户画像抽屉：[`docs/shots/stage3-02-memory-drawer.png`](../shots/stage3-02-memory-drawer.png)
3. 资讯订阅与刷新流抽屉：[`docs/shots/stage3-03-news-drawer.png`](../shots/stage3-03-news-drawer.png)
4. 健康生活打卡与 7 日趋势抽屉：[`docs/shots/stage3-04-health-drawer.png`](../shots/stage3-04-health-drawer.png)
5. 系统管家安全文件整理 Dry-Run 预览与任务历史抽屉：[`docs/shots/stage3-05-sysadmin-preview.png`](../shots/stage3-05-sysadmin-preview.png)
6. `1024×700` 紧凑桌面适配（抽屉位于右半区，左半边完整留空）：[`docs/shots/stage3-06-compact-1024x700.png`](../shots/stage3-06-compact-1024x700.png)

---

## 四、遗留问题

1. **阶段 4 设置中心**：顶部圆弧「设置」入口目前仍展示只读配置说明，完整的免打扰时段、TTS 预算滑块、白名单软件编辑与开机自启设置将在阶段 4（P4-1）落地。
2. **文件整理路径保护说明**：后端 `modules/sysadmin.py` 的安全白名单将系统目录及当前用户主目录（`%USERPROFILE%`）整体纳入保护范围，整理这些路径下的子目录会返回 403；前端已在错误提示中明确告知，后续如阶段 4 允许放开桌面/下载等指定子目录可在后端调整。
3. **跨会话健康打卡撤销**：`GET /api/modules/health/summary` 目前返回按日聚合的喝水/运动/活动数值（未返回单条 `water/exercise/stretch` 的 `id` 列表），前端通过 `sessionStorage` 保存当次会话打卡 `id` 以支持随时撤销；如需刷新浏览器后仍可撤销历史单条饮水记录，可在后续后端增加明细列表接口。
