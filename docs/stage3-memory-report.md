# 阶段 3 记忆模块验收报告

## 已完成

- 新增 `memory/profile.py`，实现用户画像的读取、部分更新和字段 JSON 持久化。
- 新增 `memory/store.py`，实现偏好、忌口、日期、事件、事实五类记忆的 SQLite CRUD、中文 LIKE/FTS5 检索、重要度排序、单条删除、全量清空和 JSON 导出。
- 新增 `memory/history.py`，实现会话消息持久化与最近 10 轮上下文读取，支持 `voice_summary` 字段。
- 新增 `memory/context.py`，统一返回画像、检索记忆和近期对话历史，保证饮食偏好与忌口可进入上下文。
- 新增 `memory/router.py`，接入 `/api/profile`、`/api/memories`、`/api/memories/export` REST API。
- 扩展 `core/db.py`，兼容已有数据库并自动补齐记忆字段和 `conversations.voice_summary`。
- 扩展 `core/main.py`，注册记忆路由。
- 补充 `tests/test_memory.py`，覆盖中文记忆写入、重连后检索、修改、删除、画像、上下文、导出和清空确认。

## 验证结果

- `.venv\Scripts\python.exe -m pytest -q tests/test_memory.py`：3 passed。
- `.venv\Scripts\python.exe -m pytest -q`：21 passed，1 个既有依赖弃用警告。
- `.venv\Scripts\python.exe -m ruff check core memory tests`：All checks passed。
- 实际启动 `uvicorn core.main:app --host 127.0.0.1 --port 18765` 后自测通过：健康检查 200、画像 PATCH 200、记忆创建 201、中文检索 200、导出 200。

## 范围说明

未修改 `app/` 与 `voice/`。SQLite 继续使用标准库 `sqlite3`，中文检索以 SQLite FTS5 为基础并保留 LIKE 子串回退，以覆盖默认分词器对中文短语的检索场景。
