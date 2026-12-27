from __future__ import annotations

import json
from typing import Any

from core import db

PROFILE_FIELDS = (
    "nickname",
    "city",
    "dietary_preferences",
    "taboos",
    "routines",
    "interests",
    "notes",
)
DEFAULT_PROFILE = {
    "nickname": None,
    "city": None,
    "dietary_preferences": [],
    "taboos": [],
    "routines": [],
    "interests": [],
    "notes": {},
}


def _decode(value: str | None, key: str) -> Any:
    if value is None:
        return DEFAULT_PROFILE[key]
    if key in {"dietary_preferences", "taboos", "routines", "interests", "notes"}:
        try:
            return json.loads(value)
        except (TypeError, json.JSONDecodeError):
            return [] if key != "notes" else {}
    return value


def get_profile() -> dict[str, Any]:
    with db.connect() as con:
        rows = con.execute("SELECT key, value FROM user_profile").fetchall()
    result = dict(DEFAULT_PROFILE)
    for row in rows:
        if row[0] in result:
            result[row[0]] = _decode(row[1], row[0])
    return result


def update_profile(changes: dict[str, Any]) -> dict[str, Any]:
    aliases = {
        "name": "nickname",
        "称呼": "nickname",
        "城市": "city",
        "饮食偏好": "dietary_preferences",
        "忌口列表": "taboos",
        "作息习惯": "routines",
        "兴趣标签": "interests",
        "自定义备注": "notes",
    }
    with db.connect() as con:
        for raw_key, value in changes.items():
            key = aliases.get(raw_key, raw_key)
            if key not in PROFILE_FIELDS:
                continue
            if key in {"dietary_preferences", "taboos", "routines", "interests", "notes"}:
                value = json.dumps(value, ensure_ascii=False)
            elif value is not None:
                value = str(value).strip()
            con.execute("INSERT OR REPLACE INTO user_profile(key, value) VALUES (?, ?)", (key, value))
    return get_profile()


def mirror_anchors(con, updates: dict):
    """Mirror extracted facts using the caller's existing write transaction."""
    rows = dict(con.execute("SELECT key,value FROM user_profile"))
    notes = _decode(rows.get("notes"), "notes").copy()
    changes = {}
    for key, value in updates.items():
        if key == "residence_city":
            changes["city"] = value
            notes["residence"] = value
        elif key in {"workplace", "commute_mode"}:
            notes["workplace" if key == "workplace" else "commute"] = value
        elif key in {"taboo", "dietary_preference"}:
            field = "taboos" if key == "taboo" else "dietary_preferences"
            changes[field] = json.dumps(list(dict.fromkeys([*_decode(rows.get(field), field), value])), ensure_ascii=False)
    if updates:
        changes["notes"] = json.dumps(notes, ensure_ascii=False)
    con.executemany("INSERT OR REPLACE INTO user_profile(key,value) VALUES(?,?)", changes.items())
