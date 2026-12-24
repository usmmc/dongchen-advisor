import asyncio

import pytest
from fastapi import HTTPException

from core import db
from modules import sysadmin, task_router


@pytest.fixture(autouse=True)
def isolated_db(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    db.init()
    task_router.TASKS.clear()
    sysadmin.PLANS.clear()


def test_tier_two_waits_for_explicit_confirmation(monkeypatch):
    task = task_router.create(task_router.TaskRequest(task="实现复杂的多步骤自动化任务"))
    pending = task["pending_task"]
    assert pending["status"] == "pending_confirmation"
    assert asyncio.run(task_router.cancel(pending["id"]))["status"] == "cancelled"


def test_budget_and_fixed_exec_are_enforced(monkeypatch):
    task = task_router.create(task_router.TaskRequest(task="实现复杂的多步骤自动化任务"))
    monkeypatch.setattr(task_router.cost, "allowed", lambda *_: False)
    with pytest.raises(HTTPException) as error:
        asyncio.run(task_router.confirm(task["pending_task"]["id"], True))
    assert error.value.status_code == 429


def test_confirmation_executes_only_after_confirmation(monkeypatch):
    class Process:
        returncode = 0

        async def communicate(self):
            return b"read-only result", None

    async def spawn(*argv, **kwargs):
        assert argv[1:4] == ("exec", "--sandbox", "read-only")
        return Process()

    monkeypatch.setattr(task_router.cost, "allowed", lambda *_: True)
    monkeypatch.setattr(task_router.cost, "record", lambda *_: None)
    monkeypatch.setattr(task_router.shutil, "which", lambda _: "codex.exe")
    monkeypatch.setattr(task_router.asyncio, "create_subprocess_exec", spawn)
    pending = task_router.create(task_router.TaskRequest(task="分析复杂的只读资料任务"))
    row = asyncio.run(task_router.confirm(pending["pending_task"]["id"], True))
    assert row["status"] == "completed"
    assert row["result"] == "read-only result"


def test_file_organization_preview_apply_and_rollback(tmp_path, monkeypatch):
    monkeypatch.setattr(sysadmin, "BLOCKED", set())
    source = tmp_path / "notes.txt"
    source.write_text("safe", encoding="utf-8")
    plan = sysadmin.preview(str(tmp_path))
    assert len(plan["moves"]) == 1
    with pytest.raises(HTTPException):
        sysadmin.apply(plan["plan_id"], False)
    sysadmin.apply(plan["plan_id"], True)
    assert not source.exists()
    assert sysadmin.rollback(plan["plan_id"])["restored"] == 1
    assert source.read_text(encoding="utf-8") == "safe"


def test_system_paths_are_rejected(monkeypatch):
    monkeypatch.setattr(sysadmin, "BLOCKED", {sysadmin.Path("C:/Windows").resolve()})
    with pytest.raises(HTTPException) as error:
        sysadmin._safe_root(sysadmin.Path("C:/Windows"))
    assert error.value.status_code == 403


def test_app_stop_requires_confirmation(monkeypatch):
    monkeypatch.setattr(sysadmin, "apps", lambda: {"allowed": ["notepad"], "running": []})
    with pytest.raises(HTTPException) as error:
        asyncio.run(sysadmin.app_action("notepad", "stop", False))
    assert error.value.status_code == 409
