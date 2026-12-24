# P3-5 验收报告

1. **做了什么**
   - 新增三级任务路由。Tier 2 先生成 `pending_confirmation`；确认后才启动指定 CLI，采用固定 argv 与 `create_subprocess_exec`，设置 120 秒超时、Codex 日预算检查、成本记账、进度事件和取消能力。
   - 新增系统管家接口：仅管理设置白名单中的应用，停止需确认；文件整理先预览、确认后移动、写操作日志并支持回滚；拒绝系统/程序目录及用户目录根路径；不提供删除操作。
   - 在 `core/main.py` 接入任务与系统管家接口，在数据库初始化中创建文件操作日志表，并补充 API 契约。
2. **怎么验证**
   - `python -m ruff check modules/task_router.py modules/sysadmin.py core/db.py core/main.py tests/test_tasks_sysadmin.py`：通过。
   - `python -m pytest tests/test_tasks_sysadmin.py -q`：6 项通过，覆盖确认门、CLI 预算、文件预览/应用/回滚、系统目录拒绝与应用停止确认；CLI 执行链通过模拟进程验证。
   - `python -m pytest -q`：45 项通过，1 条 Starlette 依赖弃用警告。
   - 未运行真实已登录 CLI 的端到端办事任务：需要在运行界面确认 `pending_confirmation` 任务，不能在验收测试中替用户确认或产生 CLI 消耗。
3. **遗留问题**
   - 任务历史和文件预览计划保存在进程内，后端重启后不保留。
   - `mcode` 与 `agy` 的固定参数格式需按本机 CLI 版本做一次确认；Codex 采用只读沙箱。
   - 真实 CLI 确认、执行及成本账本核对尚待用户在 UI 中确认一条只读小任务后完成。
