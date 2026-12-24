import ctypes
import sys
from ctypes import wintypes as win
from datetime import datetime, timedelta
from time import monotonic
from typing import Literal
from uuid import uuid4

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from core import config, db

BUILTINS = {
    "sleep": "先生，夜深了，早点休息吧。",
    "sedentary": "先生，起来走走，放松一下吧。",
}


class LastInput(ctypes.Structure):
    _fields_ = [("size", win.UINT), ("tick", win.DWORD)]


def idle_seconds():
    if sys.platform == "win32":
        try:
            info = LastInput(ctypes.sizeof(LastInput), 0)
            if ctypes.windll.user32.GetLastInputInfo(ctypes.byref(info)):
                return (
                    (ctypes.windll.kernel32.GetTickCount() - info.tick) & 0xFFFFFFFF
                ) / 1000
        except (AttributeError, OSError, ctypes.ArgumentError):
            return None
    return None


class Monitor(ctypes.Structure):
    _fields_ = [
        ("size", win.DWORD),
        ("screen", win.RECT),
        ("work", win.RECT),
        ("flags", win.DWORD),
    ]


def fullscreen():
    if sys.platform != "win32":
        return False
    try:
        api = ctypes.windll.user32
        api.GetForegroundWindow.restype = win.HWND
        api.MonitorFromWindow.restype = win.HANDLE
        hwnd = win.HWND(api.GetForegroundWindow())
        rect, info = win.RECT(), Monitor(ctypes.sizeof(Monitor))
        if not hwnd or not api.GetWindowRect(hwnd, ctypes.byref(rect)):
            return False
        monitor = win.HANDLE(api.MonitorFromWindow(hwnd, 2))
        if not api.GetMonitorInfoW(monitor, ctypes.byref(info)):
            return False
        screen = info.screen
        return (
            rect.left <= screen.left
            and rect.top <= screen.top
            and rect.right >= screen.right
            and rect.bottom >= screen.bottom
        )
    except (OSError, AttributeError, ctypes.ArgumentError):
        return False


def message(rid, category, title):
    """提醒台词：优先走 voice 台词库（≤40 字），缺失时回退内置文案。"""
    try:
        from voice.scripts import reminder_line

        if rid in BUILTINS:
            return reminder_line(rid)
        return reminder_line("schedule", title)
    except Exception:  # noqa: BLE001 - 语音模块缺失不影响提醒
        return title if rid in BUILTINS else ("先生，" + title)[:40]


def quiet(now):
    start, end = config.clock("DND_START", "23:30"), config.clock("DND_END", "08:00")
    t = now.time()
    return start <= t < end if start <= end else t >= start or t < end


def silent(category, now, requested=False):
    key = "last:" + category
    last = db.get(key)
    if fullscreen() or quiet(now):
        return True
    if (
        not requested
        and last
        and now - datetime.fromisoformat(last)
        < timedelta(minutes=config.number("COOLDOWN_MINUTES", 45, 45))
    ):
        return True
    db.put(key, now.isoformat())
    return False


class Rule(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=120)
    at: datetime
    repeat: Literal["once", "daily", "weekly"] = "once"
    category: Literal["schedule", "water"] = "schedule"
    enabled: bool = True


class Action(BaseModel):
    action: Literal["ack", "snooze", "mute_today"]


def upcoming(at, repeat, now):
    if at > now:
        return at.isoformat()
    if repeat == "once":
        return None
    period = timedelta(days=1 if repeat == "daily" else 7)
    return (at + period * ((now - at) // period + 1)).isoformat()


def rows():
    with db.connect() as con:
        return [
            {**r, "enabled": bool(r["enabled"])}
            for r in con.execute("SELECT * FROM reminders ORDER BY at")
        ]


def find(rid):
    with db.connect() as con:
        row = con.execute("SELECT * FROM reminders WHERE id=?", (rid,)).fetchone()
        if not row:
            raise HTTPException(404, "提醒不存在")
        return {**row, "enabled": bool(row["enabled"])}


def save(row):
    with db.connect() as con:
        con.execute(
            """INSERT OR REPLACE INTO reminders(id,title,category,repeat,at,enabled,nextAt,snoozeAt,mutedOn)
            VALUES(:id,:title,:category,:repeat,:at,:enabled,:nextAt,:snoozeAt,:mutedOn)""",
            row,
        )


class Engine:
    def __init__(self, broadcast):
        self.broadcast = broadcast
        self.scheduler = AsyncIOScheduler()
        self.started = None

    def start(self):
        self.scheduler.start()
        now = datetime.now()
        for row in rows():
            if row["nextAt"] and datetime.fromisoformat(row["nextAt"]) <= now:
                row["nextAt"] = upcoming(
                    datetime.fromisoformat(row["at"]), row["repeat"], now
                )
                save(row)
            self.register(row)
        for name in BUILTINS:
            self.builtin_job(name)
        self.scheduler.add_job(self.tick, "interval", seconds=5)

    def schedule(self, rid, stamp, func):
        if self.scheduler.get_job(rid):
            self.scheduler.remove_job(rid)
        if stamp:
            self.scheduler.add_job(
                func,
                "date",
                run_date=datetime.fromisoformat(stamp).astimezone(),
                id=rid,
                args=[rid, stamp],
                misfire_grace_time=None,
            )

    def register(self, row):
        stamp = row["snoozeAt"] or row["nextAt"]
        self.schedule(row["id"], stamp if row["enabled"] else None, self.fire)

    def write(self, rule, rid=None, old=None):
        at = rule.at.astimezone().replace(tzinfo=None) if rule.at.tzinfo else rule.at
        now = datetime.now()
        if not 1971 <= at.year <= 9998:
            raise HTTPException(422, "时间超出范围")
        row = {
            **rule.model_dump(),
            "at": at.isoformat(),
            "id": rid or uuid4().hex,
            "nextAt": upcoming(at, rule.repeat, now),
            "snoozeAt": None,
            "mutedOn": None,
        }
        if old and old["at"] == row["at"] and old["repeat"] == row["repeat"]:
            row.update(snoozeAt=old["snoozeAt"], mutedOn=old["mutedOn"])
        elif not row["nextAt"]:
            raise HTTPException(422, "单次提醒须晚于当前时间")
        save(row)
        self.register(row)
        return row

    def patch(self, rid, changes):
        old = find(rid)
        try:
            rule = Rule.model_validate(
                {**{k: old[k] for k in Rule.model_fields}, **changes}
            )
        except ValidationError as exc:
            raise HTTPException(422, "提醒字段无效") from exc
        return self.write(rule, rid, old)

    def delete(self, rid):
        find(rid)
        with db.connect() as con:
            con.execute("DELETE FROM reminders WHERE id=?", (rid,))
        self.schedule(rid, None, self.fire)

    def action(self, rid, action):
        now = datetime.now()
        snooze = (
            (now + timedelta(minutes=30)).isoformat() if action == "snooze" else None
        )
        today = now.date().isoformat()
        if rid in BUILTINS:
            db.put("snooze:" + rid, snooze or "")
            if action == "mute_today":
                db.put("mute:" + rid, today)
            self.builtin_job(rid)
        else:
            row = find(rid)
            row["snoozeAt"] = snooze
            if action == "mute_today":
                row["mutedOn"] = today
            save(row)
            self.register(row)
        return {"ok": True, "reminderId": rid, "action": action}

    def todos(self, day):
        result = []
        for row in rows():
            stamp = row["snoozeAt"] or row["nextAt"]
            if row["enabled"] and stamp and stamp[:10] == day.isoformat():
                result.append(
                    {
                        "id": row["id"],
                        "title": row["title"],
                        "time": stamp[11:16],
                        "done": False,
                    }
                )
        return sorted(result, key=lambda x: x["time"])

    async def emit(self, rid, category, title, now, requested=False):
        if config.enabled(category):
            await self.broadcast(
                "reminder",
                {
                    "id": rid,
                    "category": category,
                    "title": title,
                    "message": message(rid, category, title),
                    "createdAt": now.astimezone().isoformat(),
                    "silent": silent(category, now, requested),
                },
            )

    async def fire(self, rid, stamp):
        try:
            row = find(rid)
        except HTTPException:
            return
        if not row["enabled"] or stamp != (row["snoozeAt"] or row["nextAt"]):
            return
        now = datetime.now()
        requested = bool(row["snoozeAt"])
        row["snoozeAt"] = None
        row["nextAt"] = upcoming(
            datetime.fromisoformat(row["at"]),
            row["repeat"],
            max(now, datetime.fromisoformat(stamp)),
        )
        save(row)
        self.register(row)
        if row["mutedOn"] != now.date().isoformat():
            await self.emit(rid, row["category"], row["title"], now, requested)

    def builtin_job(self, name):
        self.schedule(name, db.get("snooze:" + name), self.wake)

    async def wake(self, name, stamp):
        if db.get("snooze:" + name) == stamp:
            db.put("snooze:" + name, "")
            await self.builtin(name, datetime.now(), True)

    async def builtin(self, name, now, requested=False):
        if db.get("mute:" + name) != now.date().isoformat() and not db.get(
            "snooze:" + name
        ):
            await self.emit(name, name, BUILTINS[name], now, requested)

    async def tick(self):
        idle = idle_seconds()
        if idle is None or idle >= 300:
            self.started = None
            return
        now, elapsed = datetime.now(), monotonic()
        if self.started is None:
            self.started = elapsed
        if elapsed - self.started >= 60 * config.number("SEDENTARY_MINUTES", 50, 1):
            self.started = elapsed
            await self.builtin("sedentary", now)
        if now.time().replace(second=0, microsecond=0) == config.clock(
            "SLEEP_AT", "23:30"
        ):
            today = now.date().isoformat()
            if db.get("sleepDay") != today:
                db.put("sleepDay", today)
                await self.builtin("sleep", now)
