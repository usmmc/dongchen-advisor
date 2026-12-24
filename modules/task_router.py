"""Confirmation-gated, bounded routing for local tasks."""
import asyncio
import shutil
from datetime import datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

from core import cost

TASKS: dict[str, dict] = {}
PROCESSES: dict[str, asyncio.subprocess.Process] = {}
TIMEOUT_SECONDS = 120


class TaskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    task: str = Field(min_length=1, max_length=4000)
    tool: str = Field(default="codex", pattern="^(codex|mcode|agy)$")


def route(text: str) -> str:
    lowered = text.lower()
    if any(word in lowered for word in ("天气", "提醒", "打卡", "记忆", "硬件")):
        return "tier0"
    if len(text) < 80 and any(word in text for word in ("写", "润色", "总结", "翻译")):
        return "tier1"
    return "tier2"


def create(request: TaskRequest) -> dict:
    tier = route(request.task)
    if tier != "tier2":
        return {"tier": tier, "status": "local" if tier == "tier0" else "suggest_tier1"}
    task_id = uuid4().hex
    row = {
        "id": task_id, "tool": request.tool, "task": request.task,
        "summary": request.task[:240], "status": "pending_confirmation",
        "created_at": datetime.now().astimezone().isoformat(),
        "deadline": (datetime.now().astimezone() + timedelta(seconds=TIMEOUT_SECONDS)).isoformat(),
        "result": None,
    }
    TASKS[task_id] = row
    return {"tier": tier, "pending_task": row.copy()}


def list_tasks():
    return sorted((row.copy() for row in TASKS.values()), key=lambda r: r["created_at"], reverse=True)


async def _broadcast(broadcast, row, message):
    if broadcast:
        await broadcast("task_progress", {"task_id": row["id"], "status": row["status"], "message": message})


async def confirm(task_id: str, confirmed: bool, broadcast=None) -> dict:
    row = TASKS.get(task_id)
    if not row:
        raise HTTPException(404, "任务不存在")
    if row["status"] != "pending_confirmation":
        raise HTTPException(409, "任务已确认或已结束")
    if not confirmed:
        row["status"] = "cancelled"
        return row.copy()
    key = row["tool"]
    if not cost.allowed(key, 1):
        raise HTTPException(429, "今日 CLI 预算已用尽")
    executable = shutil.which({"codex": "codex", "mcode": "mcode", "agy": "agy"}[key])
    if not executable:
        raise HTTPException(503, f"{key} CLI 不可用")
    row["status"] = "running"
    await _broadcast(broadcast, row, "任务已确认，正在执行")
    # Fixed argv; task text is a single argument and never interpreted by a shell.
    argv = {
        "codex": [executable, "exec", "--sandbox", "read-only", row["task"]],
        "mcode": [executable, "--prompt", row["task"]],
        "agy": [executable, "--prompt", row["task"]],
    }[key]
    process = None
    try:
        process = await asyncio.create_subprocess_exec(
            *argv, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT
        )
        PROCESSES[task_id] = process
        output, _ = await asyncio.wait_for(process.communicate(), TIMEOUT_SECONDS)
        text = output.decode("utf-8", errors="replace")[-12000:]
        row["status"] = (
            "cancelled" if row.get("cancel_requested")
            else "completed" if process.returncode == 0 else "failed"
        )
        row["result"] = text
        cost.record(key, 1)
    except TimeoutError:
        if process and process.returncode is None:
            process.kill()
            await process.wait()
        row.update(status="timeout", result="执行超时，进程已终止")
        cost.record(key, 1)
    except asyncio.CancelledError:
        if process and process.returncode is None:
            process.kill()
            await process.wait()
        row.update(status="cancelled", result="任务已取消")
        raise
    except Exception as exc:  # noqa: BLE001 - expose provider failures as task status
        row.update(status="failed", result=str(exc)[:1000])
    finally:
        PROCESSES.pop(task_id, None)
    await _broadcast(broadcast, row, row["status"])
    return row.copy()


async def cancel(task_id: str):
    row = TASKS.get(task_id)
    if not row:
        raise HTTPException(404, "任务不存在")
    if row["status"] == "pending_confirmation":
        row["status"] = "cancelled"
    elif row["status"] == "running":
        row["cancel_requested"] = True
        process = PROCESSES.get(task_id)
        if process and process.returncode is None:
            process.kill()
            await process.wait()
    return row.copy()
