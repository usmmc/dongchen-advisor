from __future__ import annotations

import json
import sqlite3
from datetime import UTC, datetime
from typing import Any

from core import db
from memory import model_router as mr

CATEGORIES = {"preference", "taboo", "date", "event", "fact"}


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _json_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            if isinstance(parsed, list):
                return [str(item) for item in parsed]
        except json.JSONDecodeError:
            return [value]
        return [value]
    return [str(item) for item in value]


def _row(row) -> dict[str, Any]:
    item = dict(row)
    item["tags"] = _json_list(item.get("tags"))
    item["importance"] = int(item["importance"])
    return item


def list_memories(category: str | None = None, query: str | None = None) -> list[dict[str, Any]]:
    sql = "SELECT id, category, content, tags, importance, source, created_at, updated_at FROM memories WHERE 1=1"
    params: list[Any] = []
    if category:
        sql += " AND category = ?"
        params.append(category)
    if query:
        sql += " AND (content LIKE ? OR tags LIKE ? OR category LIKE ?)"
        needle = f"%{query}%"
        params.extend((needle, needle, needle))
    sql += " ORDER BY importance DESC, updated_at DESC, id DESC"
    with db.connect() as con:
        return [_row(row) for row in con.execute(sql, params).fetchall()]


def search_memories(query: str, limit: int = 8) -> list[dict[str, Any]]:
    query = (query or "").strip()
    if not query:
        return list_memories()[:limit]
    # The LIKE fallback keeps Chinese substring searches reliable on SQLite's default tokenizer.
    rows = list_memories(query=query)
    if not rows:
        with db.connect() as con:
            try:
                rows = [_row(row) for row in con.execute(
                    "SELECT m.id, m.category, m.content, m.tags, m.importance, m.source, m.created_at, m.updated_at "
                    "FROM memories_fts f JOIN memories m ON m.id = f.rowid WHERE memories_fts MATCH ? "
                    "ORDER BY m.importance DESC, m.updated_at DESC LIMIT ?", (query, limit)
                ).fetchall()]
            except sqlite3.Error:
                rows = []
    return rows[: max(1, min(limit, 100))]


def create_memory(data: dict[str, Any]) -> dict[str, Any]:
    category = str(data.get("category", "fact"))
    if category not in CATEGORIES:
        raise ValueError(f"category must be one of {sorted(CATEGORIES)}")
    content = str(data.get("content", "")).strip()
    if not content:
        raise ValueError("content is required")
    importance = int(data.get("importance", 3))
    if not 1 <= importance <= 5:
        raise ValueError("importance must be between 1 and 5")
    now = _now()
    tags = _json_list(data.get("tags"))
    embedded = mr.embed_texts([content])
    with db.connect() as con:
        cur = con.execute(
            "INSERT INTO memories(category, content, tags, importance, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (category, content, json.dumps(tags, ensure_ascii=False), importance, data.get("source", "manual"), now, now),
        )
        item = _row(con.execute("SELECT * FROM memories WHERE id=?", (cur.lastrowid,)).fetchone())
        from memory.neuro_engine import _emit_memory_updated, _put
        _put(con,item["content"],item["category"],item["tags"],item["importance"],item["source"],item["id"],embedded=embedded)
    _emit_memory_updated("created", 1)
    return item


def get_memory(memory_id: int) -> dict[str, Any] | None:
    with db.connect() as con:
        row = con.execute("SELECT * FROM memories WHERE id=?", (memory_id,)).fetchone()
    return _row(row) if row else None


def update_memory(memory_id: int, changes: dict[str, Any]) -> dict[str, Any] | None:
    allowed = {"category", "content", "tags", "importance", "source"}
    content = None
    fields = []
    values: list[Any] = []
    for key, value in changes.items():
        if key not in allowed:
            continue
        if key == "category" and value not in CATEGORIES:
            raise ValueError(f"category must be one of {sorted(CATEGORIES)}")
        if key == "content":
            content = value = str(value).strip()
            if not value:
                raise ValueError("content is required")
        if key == "tags":
            value = json.dumps(_json_list(value), ensure_ascii=False)
        if key == "importance":
            value = int(value)
            if not 1 <= value <= 5:
                raise ValueError("importance must be between 1 and 5")
        fields.append(f"{key}=?")
        values.append(value)
    if not fields:
        return get_memory(memory_id)
    current = get_memory(memory_id)
    if current is None:
        return None
    final_content = content or current["content"]
    embedded = mr.embed_texts([final_content])
    fields.append("updated_at=?")
    values.extend((_now(), memory_id))
    with db.connect() as con:
        cur = con.execute(f"UPDATE memories SET {', '.join(fields)} WHERE id=?", values)
        if not cur.rowcount:
            return None
        row = con.execute("SELECT * FROM memories WHERE id=?", (memory_id,)).fetchone()
        from memory.neuro_engine import _put
        if row["content"] != final_content:
            raise RuntimeError("Memory content changed during embedding; retry the update")
        _put(con, row["content"], row["category"], _json_list(row["tags"]),
             row["importance"], row["source"], memory_id, embedded=embedded)
    from memory.neuro_engine import _emit_memory_updated
    _emit_memory_updated("updated", 1)
    return get_memory(memory_id)


def delete_memory(memory_id: int) -> bool:
    with db.connect() as con:
        neuron = con.execute(
            "SELECT id FROM mem_neurons WHERE legacy_memory_id=?", (memory_id,)
        ).fetchone()
        cur = con.execute("DELETE FROM memories WHERE id=?", (memory_id,))
        if neuron:
            neuron_id = neuron["id"]
            con.execute(
                "DELETE FROM mem_fibers WHERE src_id=? OR dst_id=?",
                (neuron_id, neuron_id),
            )
            con.execute(
                "DELETE FROM mem_primed_capsules WHERE anchor_neuron_id=?",
                (neuron_id,),
            )
            con.execute(
                "DELETE FROM prospective_triggers WHERE neuron_id=?", (neuron_id,)
            )
            con.execute("DELETE FROM mem_neurons WHERE id=?", (neuron_id,))
    deleted = bool(cur.rowcount)
    if deleted:
        from memory.neuro_engine import _emit_memory_updated
        _emit_memory_updated("deleted", 1)
    return deleted


def clear_memories() -> None:
    with db.connect() as con:
        count = con.execute("SELECT count(*) FROM memories").fetchone()[0]
        neuron_ids = [
            row["id"]
            for row in con.execute(
                "SELECT id FROM mem_neurons WHERE legacy_memory_id IS NOT NULL"
            )
        ]
        for neuron_id in neuron_ids:
            con.execute(
                "DELETE FROM mem_fibers WHERE src_id=? OR dst_id=?",
                (neuron_id, neuron_id),
            )
            con.execute(
                "DELETE FROM mem_primed_capsules WHERE anchor_neuron_id=?",
                (neuron_id,),
            )
            con.execute(
                "DELETE FROM prospective_triggers WHERE neuron_id=?", (neuron_id,)
            )
        con.execute("DELETE FROM memories")
        con.execute("DELETE FROM mem_neurons WHERE legacy_memory_id IS NOT NULL")
    from memory.neuro_engine import _emit_memory_updated
    _emit_memory_updated("cleared", count)


def export_memories() -> dict[str, Any]:
    from memory.profile import get_profile
    return {"profile": get_profile(), "memories": list_memories()}
