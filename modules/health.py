from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from core import db

DEFAULT_TARGETS = {"water": 8, "exercise": 30, "stretch": 4}


def _day(value: str | None) -> str:
    if not value: return date.today().isoformat()
    return date.fromisoformat(value).isoformat()


def checkin(kind: str, value: float = 1, day: str | None = None, **extra) -> dict[str, Any]:
    if kind not in {"water", "exercise", "sleep", "stretch"}: raise ValueError("kind must be water, exercise, sleep or stretch")
    stamp = _day(day) + "T" + datetime.now().strftime("%H:%M:%S")
    amount = float(value)
    with db.connect() as con:
        cur = con.execute("INSERT INTO health_logs(kind,value,created_at) VALUES(?,?,?)", (kind, amount, stamp))
    return {"id": cur.lastrowid, "kind": kind, "value": amount, "created_at": stamp, **extra}


def delete_checkin(item_id: int) -> bool:
    with db.connect() as con: cur = con.execute("DELETE FROM health_logs WHERE id=?", (item_id,))
    return bool(cur.rowcount)


def summary(days: int = 7) -> dict[str, Any]:
    days = max(1, min(int(days), 30)); today = date.today(); start = today - timedelta(days=days - 1)
    with db.connect() as con:
        rows = [dict(r) for r in con.execute("SELECT id,kind,value,created_at FROM health_logs WHERE date(created_at)>=? ORDER BY created_at", (start.isoformat(),))]
    daily = []
    for offset in range(days):
        d = start + timedelta(days=offset); selected = [r for r in rows if str(r["created_at"])[:10] == d.isoformat()]
        daily.append({"date": d.isoformat(), "water": sum(r["value"] for r in selected if r["kind"] == "water"), "exercise": sum(r["value"] for r in selected if r["kind"] == "exercise"), "stretch": sum(r["value"] for r in selected if r["kind"] == "stretch"), "sleep": [r for r in selected if r["kind"] == "sleep"]})
    current = daily[-1]
    return {"days": days, "targets": DEFAULT_TARGETS, "today": current, "daily": daily}
