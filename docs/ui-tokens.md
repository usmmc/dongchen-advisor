# 东辰 · 私人生活顾问 — UI 颜色 Token 与无障碍对比度规范

> 源文件：`app/src/styles/tokens.css`
> 校验工具：`apple-design/scripts/contrast.mjs`（WCAG 2.1 相对亮度计算）
> 验收标准：浅色开机简报段与深色日常 HUD 段所有前景色/背景色对比度均 **≥ 4.5:1**（高于 Apple HIG 对大号/粗体文字 3:1 的最低要求，`accessibility.md › Vision`；采用 Apple Design Skill 的全文字 4.5:1 严格标准）。

---

## 一、设计原则与来源分类

- **零外部 CDN 字体**：使用系统无衬线字体栈（`--font-sans`）与系统等宽字体栈（`--font-mono`），遵循 `typography.md › Using system fonts`。
- **克制毛玻璃**：`backdrop-filter` 仅应用于浮动顶栏（`.topBar`）、主动提醒轻通知卡片（`ReminderToast`）、预留抽屉与调试弹层，严禁用于正文内容卡片（`materials.md › Liquid Glass` / `liquid-glass.md`）。
- **低动效与高对比响应**：支持 `@media (prefers-reduced-motion: reduce)`、`@media (prefers-contrast: more)`、`@media (prefers-reduced-transparency: reduce)`。
- **字号与热区**：正文 `14px–16px`，辅助遥测标签 `11px–12px`，禁用 Thin/Ultralight/Light 字重（`typography.md › Ensuring legibility`）；全部可点击控件热区 ≥ `28×28px`，主操作按钮高度 `36px–40px`（`accessibility.md › Mobility`）。

---

## 二、浅色开机简报段（Boot Briefing）Token 与对比度

| Token | 色值 | 语义用途 | 来源分类 |
|---|---|---|---|
| `--boot-bg` | `#f4f6f9` | 开机简报页主背景 | Skill suggestion |
| `--boot-surface` | `#ffffff` | 内容卡片与底部字幕条表面 | Skill suggestion |
| `--boot-surface-subtle` | `#eaeef4` | 日期徽章、次要填充与进度条底槽 | Skill suggestion |
| `--boot-glass` | `rgba(255, 255, 255, 0.86)` | 顶部浮动控制条毛玻璃底色（高对比/降透明回退 `#ffffff`） | Skill suggestion |
| `--boot-border` | `#cfd7e3` | 1px 细分隔线与卡片边框 | Skill suggestion |
| `--boot-border-strong` | `#94a2b8` | 悬停态控件边框 | Skill suggestion |
| `--boot-text-primary` | `#11161f` | 问候标题、正文与关键读数 | Computed |
| `--boot-text-secondary` | `#434e5f` | 副标题、次级说明与要点正文 | Computed |
| `--boot-text-muted` | `#525e71` | 辅助说明与进度提示 | Computed |
| `--boot-accent` | `#0c59c4` | 主按钮背景（跳过进入主界面）、温度高亮与链接色 | Computed |
| `--boot-accent-hover` | `#0947a1` | 主按钮悬停背景 | Computed |
| `--boot-accent-soft` | `#e6effc` | 穿衣建议提示框与待办计数徽章底色 | Skill suggestion |
| `--boot-on-accent` | `#ffffff` | 主按钮上的反白文字 | Computed |
| `--boot-ok` / `--boot-ok-bg` | `#126b43` / `#e6f4ed` | 自检“正常”状态文字与徽章底色 | Computed |
| `--boot-warn` / `--boot-warn-bg` | `#8f4f00` / `#fdf1df` | 自检“注意”状态文字与徽章底色 | Computed |
| `--boot-danger` / `--boot-danger-bg` | `#b52429` / `#fcebec` | 自检“异常”状态文字与徽章底色 | Computed |

### 浅色段实测 WCAG 对比度（`contrast.mjs`）

| 组合 | 前景 / 背景 | 实测对比度 | 结果 |
|---|---|---|---|
| 主文字 on 页面背景 | `#11161f` / `#f4f6f9` | **16.74:1** | PASS (AAA) |
| 主文字 on 卡片表面 | `#11161f` / `#ffffff` | **18.13:1** | PASS (AAA) |
| 主文字 on 次要填充 | `#11161f` / `#eaeef4` | **15.57:1** | PASS (AAA) |
| 次级文字 on 页面背景 | `#434e5f` / `#f4f6f9` | **7.78:1** | PASS (AAA) |
| 次级文字 on 卡片表面 | `#434e5f` / `#ffffff` | **8.42:1** | PASS (AAA) |
| 次级文字 on 次要填充 | `#434e5f` / `#eaeef4` | **7.23:1** | PASS (AAA) |
| 辅助文字 on 页面背景 | `#525e71` / `#f4f6f9` | **6.06:1** | PASS (AA) |
| 辅助文字 on 卡片表面 | `#525e71` / `#ffffff` | **6.57:1** | PASS (AA) |
| 辅助文字 on 次要填充 | `#525e71` / `#eaeef4` | **5.64:1** | PASS (AA) |
| 强调文字 on 卡片表面 | `#0c59c4` / `#ffffff` | **6.48:1** | PASS (AA) |
| 强调文字 on 浅蓝软底 | `#0c59c4` / `#e6effc` | **5.59:1** | PASS (AA) |
| 主按钮白字 on 强调底 | `#ffffff` / `#0c59c4` | **6.48:1** | PASS (AA) |
| 正常状态 on 绿底 | `#126b43` / `#e6f4ed` | **5.77:1** | PASS (AA) |
| 注意状态 on 黄底 | `#8f4f00` / `#fdf1df` | **5.73:1** | PASS (AA) |
| 异常状态 on 红底 | `#b52429` / `#fcebec` | **5.61:1** | PASS (AA) |

---

## 三、深色日常 HUD 段（Daily HUD）Token 与对比度

| Token | 色值 | 语义用途 | 来源分类 |
|---|---|---|---|
| `--hud-bg` | `#090b0f` | HUD 主背景与 2.5D 地球仪画布底色 | Skill suggestion |
| `--hud-surface` | `#12161e` | 对话面板、字幕条与底部输入坞站（不透明标准材质） | Skill suggestion |
| `--hud-surface-elevated` | `#191f2a` | 助手消息气泡、次级按钮与快捷胶囊表面 | Skill suggestion |
| `--hud-surface-hover` | `#222a38` | 控件悬停态背景 | Skill suggestion |
| `--hud-glass` | `rgba(18, 22, 30, 0.84)` | 顶栏、提醒浮层、侧边预览抽屉与调试面板毛玻璃底色 | Skill suggestion |
| `--hud-border` | `#283142` | 1px 结构边框 | Skill suggestion |
| `--hud-border-strong` | `#43526c` | 浮层与交互悬停边框 | Skill suggestion |
| `--hud-text-primary` | `#f2f5fa` | 主要文字、对话正文与实时字幕 | Computed |
| `--hud-text-secondary` | `#b8c2d4` | 次级标签、遥测读数与卡片说明 | Computed |
| `--hud-text-muted` | `#93a0b6` | 时间戳、占位符、快捷键提示与状态副说明 | Computed |
| `--hud-accent` | `#68b0ff` | 强调文字、路由徽章与焦点环 | Computed |
| `--hud-accent-fill` | `#1766d6` | 唯一主按钮（发送/确认）填充底色 | Computed |
| `--hud-accent-fill-hover` | `#1355b5` | 主按钮悬停底色 | Computed |
| `--hud-accent-soft` | `#13253e` | 用户消息气泡、选中入口与路由标签底色 | Skill suggestion |
| `--hud-ok` / `--hud-ok-bg` | `#4fd69e` / `#122921` | 成功/已打卡标签 | Computed |
| `--hud-listen` / `--hud-listen-bg` | `#6cb5ff` / `#132338` | `listening`（聆听）状态徽章 | Computed |
| `--hud-think` / `--hud-think-bg` | `#f0b65c` / `#2c2212` | `thinking`（思考）状态徽章 | Computed |
| `--hud-speak` / `--hud-speak-bg` | `#58dcb2` / `#112924` | `speaking`（播报）状态徽章 | Computed |
| `--hud-danger` / `--hud-danger-bg` | `#ff7b82` / `#311519` | 错误提示状态 | Computed |

### 深色段实测 WCAG 对比度（`contrast.mjs`）

| 组合 | 前景 / 背景 | 实测对比度 | 结果 |
|---|---|---|---|
| 主文字 on HUD 背景 | `#f2f5fa` / `#090b0f` | **18.02:1** | PASS (AAA) |
| 主文字 on 内容面板 | `#f2f5fa` / `#12161e` | **16.58:1** | PASS (AAA) |
| 主文字 on 气泡表面 | `#f2f5fa` / `#191f2a` | **15.12:1** | PASS (AAA) |
| 次级文字 on HUD 背景 | `#b8c2d4` / `#090b0f` | **10.98:1** | PASS (AAA) |
| 次级文字 on 内容面板 | `#b8c2d4` / `#12161e` | **10.10:1** | PASS (AAA) |
| 次级文字 on 气泡表面 | `#b8c2d4` / `#191f2a` | **9.21:1** | PASS (AAA) |
| 辅助文字 on HUD 背景 | `#93a0b6` / `#090b0f` | **7.45:1** | PASS (AAA) |
| 辅助文字 on 内容面板 | `#93a0b6` / `#12161e` | **6.85:1** | PASS (AA) |
| 辅助文字 on 气泡表面 | `#93a0b6` / `#191f2a` | **6.25:1** | PASS (AA) |
| 辅助文字 on 悬停表面 | `#93a0b6` / `#222a38` | **5.46:1** | PASS (AA) |
| 强调文字 on 内容面板 | `#68b0ff` / `#12161e` | **7.97:1** | PASS (AAA) |
| 强调文字 on 气泡表面 | `#68b0ff` / `#191f2a` | **7.27:1** | PASS (AAA) |
| 强调文字 on 强调软底 | `#68b0ff` / `#13253e` | **6.79:1** | PASS (AA) |
| 主按钮白字 on 主按钮底 | `#ffffff` / `#1766d6` | **5.37:1** | PASS (AA) |
| 主按钮白字 on 悬停底 | `#ffffff` / `#1355b5` | **7.01:1** | PASS (AAA) |
| 成功标签 on 成功底 | `#4fd69e` / `#122921` | **8.39:1** | PASS (AAA) |
| 聆听状态 on 聆听底 | `#6cb5ff` / `#132338` | **7.31:1** | PASS (AAA) |
| 思考状态 on 思考底 | `#f0b65c` / `#2c2212` | **8.59:1** | PASS (AAA) |
| 播报状态 on 播报底 | `#58dcb2` / `#112924` | **9.00:1** | PASS (AAA) |
| 错误状态 on 错误底 | `#ff7b82` / `#311519` | **6.72:1** | PASS (AA) |
