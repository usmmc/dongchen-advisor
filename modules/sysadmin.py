"""Allowlisted system inspection, app control, reversible file organization."""
import asyncio
import os
import shutil
import sys
import uuid
from pathlib import Path

import psutil
from fastapi import HTTPException

from core import db

PLANS: dict[str, list[dict]] = {}
APP_CATALOG = {
    "notepad": "记事本",
    "calculator": "计算器",
    "code": "Visual Studio Code",
    "explorer": "文件资源管理器",
    "edge": "Microsoft Edge",
    "chrome": "Google Chrome",
    "wechat": "微信",
}
APP_PREFIXES = {
    "notepad": "notepad",
    "calculator": "calculator",
    "code": "code",
    "explorer": "explorer",
    "edge": "msedge",
    "chrome": "chrome",
    "wechat": "wechat",
}


def _resolve_windows_app(name: str) -> str | None:
    if sys.platform != "win32":
        return None

    program_files = os.getenv("ProgramFiles", r"C:\Program Files")
    program_files_x86 = os.getenv("ProgramFiles(x86)", r"C:\Program Files (x86)")
    local_app_data = os.getenv(
        "LOCALAPPDATA", str(Path.home() / "AppData" / "Local")
    )
    windows_dir = os.getenv("WINDIR", r"C:\Windows")
    candidates = {
        "calculator": [Path(windows_dir) / "System32" / "calc.exe"],
        "edge": [
            Path(program_files_x86)
            / "Microsoft"
            / "Edge"
            / "Application"
            / "msedge.exe"
        ],
        "chrome": [
            Path(program_files)
            / "Google"
            / "Chrome"
            / "Application"
            / "chrome.exe"
        ],
        "code": [
            Path(local_app_data)
            / "Programs"
            / "Microsoft VS Code"
            / "Code.exe"
        ],
        "wechat": [
            Path(program_files)
            / "Tencent"
            / "WeChat"
            / "WeChat.exe",
            Path(program_files_x86)
            / "Tencent"
            / "WeChat"
            / "WeChat.exe",
        ],
    }.get(name, ())
    return next((str(path) for path in candidates if path.is_file()), None)


BLOCKED = {
    Path(os.environ.get(name, fallback)).resolve()
    for name, fallback in (
        ("WINDIR", r"C:\Windows"),
        ("ProgramFiles", r"C:\Program Files"),
        ("ProgramFiles(x86)", r"C:\Program Files (x86)"),
        ("USERPROFILE", str(Path.home())),
        ("LOCALAPPDATA", str(Path.home() / "AppData" / "Local")),
    )
}


def apps():
    configured = db.get("sysadmin_allowed_apps") or "[]"
    import json
    try:
        names = json.loads(configured)
    except ValueError:
        names = []
    rows = []
    for name in names:
        if name not in APP_PREFIXES:
            continue
        try:
            processes = psutil.process_iter(["name"])
            rows.extend(
                {"pid": process.pid, "name": process.info.get("name")}
                for process in processes
                if (process.info.get("name") or "").lower().startswith(APP_PREFIXES[name])
            )
        except (OSError, psutil.Error):
            continue
    return {"allowed": names, "running": rows}


async def app_action(name: str, action: str, confirmed: bool = False):
    if name not in APP_PREFIXES or name not in (apps()["allowed"]):
        raise HTTPException(403, "应用不在设置白名单中")
    if action not in ("start", "stop"):
        raise HTTPException(422, "不支持的操作")
    if action == "stop" and not confirmed:
        raise HTTPException(409, "停止应用需要 confirmed=true")
    if action == "start":
        executable = shutil.which(APP_PREFIXES[name])
        if not executable:
            executable = _resolve_windows_app(name)
        if not executable:
            raise HTTPException(503, "应用未安装或不可执行")
        await asyncio.create_subprocess_exec(executable)
        return {"ok": True, "action": action, "name": name}
    targets = [p for p in psutil.process_iter(["name"]) if (p.info.get("name") or "").lower().startswith(APP_PREFIXES[name])]
    for process in targets:
        process.terminate()
    _, alive = psutil.wait_procs(targets, timeout=3)
    if alive:
        raise HTTPException(409, "部分进程未能安全停止")
    return {"ok": True, "action": action, "name": name, "count": len(targets)}


def _safe_root(path: Path) -> Path:
    target = path.resolve(strict=False)
    if any(target == blocked or blocked in target.parents for blocked in BLOCKED):
        raise HTTPException(403, "目标目录不允许整理")
    try:
        target = path.resolve(strict=True)
    except (FileNotFoundError, OSError) as exc:
        raise HTTPException(404, "目标目录不存在") from exc
    if not target.is_dir():
        raise HTTPException(404, "目标目录不存在")
    return target


def preview(directory: str):
    root = _safe_root(Path(directory))
    buckets = {".pdf": "文档", ".doc": "文档", ".docx": "文档", ".txt": "文档", ".png": "图片", ".jpg": "图片", ".jpeg": "图片", ".zip": "压缩包", ".7z": "压缩包"}
    plan_id = uuid.uuid4().hex
    moves = []
    for source in root.iterdir():
        if source.is_file() and source.suffix.lower() in buckets:
            folder = root / buckets[source.suffix.lower()]
            destination = folder / source.name
            if not destination.exists():
                moves.append({"src": str(source), "dst": str(destination)})
    PLANS[plan_id] = moves
    return {"plan_id": plan_id, "moves": moves}


def apply(plan_id: str, confirmed: bool):
    if not confirmed:
        raise HTTPException(409, "执行文件整理需要 confirmed=true")
    moves = PLANS.get(plan_id)
    if moves is None:
        raise HTTPException(404, "整理计划不存在或已失效")
    done = []
    try:
        for move in moves:
            src, dst = Path(move["src"]), Path(move["dst"])
            _safe_root(src.parent)
            dst.parent.mkdir(exist_ok=True)
            if dst.exists():
                raise FileExistsError(dst)
            shutil.move(str(src), str(dst))
            done.append(move)
    except Exception:
        for move in reversed(done):
            shutil.move(move["dst"], move["src"])
        raise
    with db.connect() as con:
        con.execute("CREATE TABLE IF NOT EXISTS file_op_logs(plan_id TEXT, src TEXT, dst TEXT)")
        con.executemany("INSERT INTO file_op_logs VALUES(?,?,?)", [(plan_id, x["src"], x["dst"]) for x in done])
    PLANS.pop(plan_id, None)
    return {"plan_id": plan_id, "moved": len(done)}


def rollback(plan_id: str):
    with db.connect() as con:
        rows = con.execute("SELECT src,dst FROM file_op_logs WHERE plan_id=? ORDER BY rowid DESC", (plan_id,)).fetchall()
        for row in rows:
            src, dst = Path(row["src"]), Path(row["dst"])
            if not dst.exists() or src.exists():
                raise HTTPException(409, "回滚目标已变化，未执行")
        for row in rows:
            Path(row["src"]).parent.mkdir(parents=True, exist_ok=True)
            shutil.move(row["dst"], row["src"])
        con.execute("DELETE FROM file_op_logs WHERE plan_id=?", (plan_id,))
    return {"plan_id": plan_id, "restored": len(rows)}


def jobs(scheduler):
    return [{"id": job.id, "next_run_time": job.next_run_time.isoformat() if job.next_run_time else None} for job in scheduler.get_jobs()]
