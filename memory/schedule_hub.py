"""Unified local schedule view over reminders, memory neurons and triggers."""
from __future__ import annotations

import json
import re
from datetime import datetime
from difflib import SequenceMatcher
from itertools import pairwise

from core import db
from memory.temporal_parser import (
    extract_atomic_schedule_events,
    is_query_or_question,
    resolve_target_dates,
)


def detect_schedule_query_date(message: str, ref_dt: datetime | None = None) -> str | None:
    if not is_query_or_question(message):
        return None
    dates = resolve_target_dates(message, ref_dt)
    return dates[0]["date"] if dates else None


def _time_minutes(value: str | None) -> int:
    match = re.search(r"(\d{1,2})[:：](\d{2})", str(value or ""))
    return int(match[1]) * 60 + int(match[2]) if match else 9999


def _title_time(text: str, date_value: str) -> tuple[str, str, str, int]:
    events = extract_atomic_schedule_events(text, datetime.fromisoformat(date_value))
    if events:
        event = events[0]
        return event["time_label"], event["period"], event["title"], event["sort_minutes"]
    match = re.search(r"\b(\d{1,2}:\d{2})\b", text)
    time = match[1] if match else "待定"
    period = "晚上" if time != "待定" and int(time[:2]) >= 18 else "下午"
    return time, period, re.sub(r"\s+", " ", text).strip()[:100], _time_minutes(time)


def _similar_items(left: dict, right: dict) -> bool:
    if left["date"] != right["date"]:
        return False
    left_title = re.sub(r"\W", "", str(left["title"])).lower()
    right_title = re.sub(r"\W", "", str(right["title"])).lower()
    if not left_title or not right_title:
        return False
    same_title = (
        left_title == right_title
        or (min(len(left_title), len(right_title)) >= 3 and
            (left_title in right_title or right_title in left_title))
        or SequenceMatcher(None, left_title, right_title).ratio() >= 0.88
    )
    left_time, right_time = left["sort_minutes"], right["sort_minutes"]
    close_time = left_time == 9999 or right_time == 9999 or abs(left_time - right_time) <= 10
    return same_title and close_time


def get_unified_schedule(
    date_hint: str | None = None,
    *,
    target_date: str | None = None,
    ref_dt: datetime | None = None,
) -> dict:
    ref = ref_dt or datetime.now()
    hint = date_hint or target_date
    if not hint and not target_date:
        today = resolve_target_dates("今天", ref)[0]
        tomorrow = resolve_target_dates("明天", ref)[0]
        daily = [get_unified_schedule(target_date=item["date"], ref_dt=ref) for item in (today, tomorrow)]
        items = sorted((item for day in daily for item in day["items"]),
                       key=lambda item: (item["date"], item["sort_minutes"], item["title"]))
        conflicts = [item for day in daily for item in day["conflicts"]]
        return {
            "target_date": today["date"],
            "date_label": f"今天（{today['date']} {today['weekday']}）；明天（{tomorrow['date']} {tomorrow['weekday']}）",
            "is_holiday": today["is_holiday"], "holiday_name": today["holiday_name"],
            "items": items, "conflicts": conflicts,
            "counts": {"reminders": sum(day["counts"]["reminders"] for day in daily),
                       "memories": sum(day["counts"]["memories"] for day in daily), "total": len(items)},
        }
    dates = resolve_target_dates(hint, ref) if hint else [
        resolve_target_dates("今天", ref)[0], resolve_target_dates("明天", ref)[0]
    ]
    if not dates:
        dates = [resolve_target_dates("今天", ref)[0], resolve_target_dates("明天", ref)[0]]
    if target_date:
        try:
            dates = resolve_target_dates(target_date, ref) or dates
        except (TypeError, ValueError):
            pass
    target = dates[0]
    target_iso = target["date"]
    items: list[dict] = []
    counts = {"reminders": 0, "memories": 0, "triggers": 0}
    with db.connect() as con:
        reminders = con.execute(
            "SELECT id,title,repeat,at,nextAt,snoozeAt FROM reminders WHERE enabled=1"
        ).fetchall()
        for row in reminders:
            stamp = row["snoozeAt"] or row["nextAt"] or row["at"] or ""
            repeat = str(row["repeat"] or "")
            matches = target_iso in str(stamp)
            if repeat == "daily":
                matches = True
            elif repeat == "weekly" and re.match(r"\d{4}-\d{2}-\d{2}", str(stamp)):
                matches = matches or datetime.fromisoformat(target_iso).weekday() == datetime.fromisoformat(
                    str(stamp)[:10]
                ).weekday()
            if matches:
                time = re.search(r"T?(\d{2}:\d{2})", str(stamp))
                time_label = time[1] if time else "待定"
                items.append({"date": target_iso, "time": time_label,
                              "period": "晚上" if time_label != "待定" and int(time_label[:2]) >= 18 else "上午",
                              "sort_minutes": _time_minutes(time_label), "title": row["title"],
                              "source": "reminder", "source_label": "提醒"})
                counts["reminders"] += 1
        memories = con.execute(
            "SELECT n.id,n.content,n.tags,n.recorded_at,n.valid_from,COALESCE(m.category,n.kind) category "
            "FROM mem_neurons n LEFT JOIN memories m ON m.id=n.legacy_memory_id "
            "WHERE n.state='ACTIVE' AND (COALESCE(m.category,n.kind) IN ('event','date','episode') "
            "OR n.tags LIKE '%日程%' OR n.tags LIKE '%date:%')"
        ).fetchall()
        matched_neuron_ids: set[str] = set()
        for row in memories:
            tags = row["tags"] or "[]"
            recorded = row["recorded_at"] or row["valid_from"] or ref.isoformat()
            try:
                recorded_dt = datetime.fromisoformat(str(recorded)).replace(tzinfo=None)
            except ValueError:
                recorded_dt = ref
            try:
                parsed_tags = json.loads(tags)
            except (TypeError, ValueError):
                parsed_tags = []
            explicit = next((str(x)[5:] for x in parsed_tags if str(x).startswith("date:")), None)
            event_rows = extract_atomic_schedule_events(row["content"], recorded_dt)
            if event_rows:
                for event in event_rows:
                    if event["event_date"] == target_iso:
                        matched_neuron_ids.add(row["id"])
                        items.append({"date": target_iso, "time": event["time_label"],
                                      "period": event["period"], "sort_minutes": event["sort_minutes"],
                                      "title": event["title"], "source": "memory", "source_label": "记忆事件"})
                        counts["memories"] += 1
                continue
            content = str(row["content"])
            dynamic = explicit
            if not dynamic:
                resolved = resolve_target_dates(content, recorded_dt)
                dynamic = resolved[0]["date"] if resolved else None
            if dynamic == target_iso or target_iso in content:
                matched_neuron_ids.add(row["id"])
                time, period, title, minutes = _title_time(content, target_iso)
                items.append({"date": target_iso, "time": time, "period": period,
                              "sort_minutes": minutes, "title": title,
                              "source": "memory", "source_label": "记忆事件"})
                counts["memories"] += 1
        triggers = con.execute(
            "SELECT id,neuron_id,title,trigger_expr,created_at FROM prospective_triggers WHERE status='pending'"
        ).fetchall()
        for row in triggers:
            if row["neuron_id"] in matched_neuron_ids or is_query_or_question(row["title"]):
                continue
            try:
                expr = json.loads(row["trigger_expr"] or "{}")
            except (TypeError, ValueError):
                expr = {}
            trigger_date = expr.get("date")
            if not trigger_date:
                try:
                    created = datetime.fromisoformat(row["created_at"])
                except (TypeError, ValueError):
                    created = ref
                resolved = resolve_target_dates(row["title"], created)
                trigger_date = resolved[0]["date"] if resolved else None
            if trigger_date != target_iso:
                continue
            time = str(expr.get("time") or "待定")
            period = str(expr.get("period") or "")
            minutes = _time_minutes(time)
            if time == "待定":
                time, period, _, minutes = _title_time(row["title"], target_iso)
            if any(x["source"] == "memory" and x["title"] == row["title"] for x in items):
                continue
            items.append({"date": target_iso, "time": time, "period": period,
                          "sort_minutes": minutes, "title": row["title"],
                          "source": "trigger", "source_label": "待办"})
            counts["triggers"] += 1
    source_order = {"reminder": 0, "memory": 1, "trigger": 2}
    deduped = []
    for item in sorted(items, key=lambda x: (x["date"], x["sort_minutes"], source_order.get(x["source"], 9), x["title"])):
        if any(_similar_items(item, prior) for prior in deduped):
            continue
        deduped.append(item)
    conflicts = []
    timed = [x for x in deduped if x["sort_minutes"] != 9999]
    for left, right in pairwise(timed):
        gap = right["sort_minutes"] - left["sort_minutes"]
        if gap <= 60:
            conflicts.append({"first": left["title"], "second": right["title"], "gap_minutes": gap})
    return {
        "target_date": target_iso,
        "date_label": f"{target['label']}（{target_iso} {target['weekday']}）",
        "is_holiday": target["is_holiday"], "holiday_name": target["holiday_name"],
        "items": deduped, "conflicts": conflicts,
        "counts": {"reminders": counts["reminders"], "memories": counts["memories"],
                   "total": len(deduped)},
    }
