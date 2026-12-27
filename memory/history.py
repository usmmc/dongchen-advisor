from __future__ import annotations

from typing import Any

from core import db


def save_conversation(session_id: str, role: str, content: str, voice_summary: str | None = None) -> dict[str, Any]:
    with db.connect() as con:
        cur = con.execute(
            "INSERT INTO conversations(session_id, role, content, voice_summary) VALUES (?, ?, ?, ?)",
            (session_id, role, content, voice_summary),
        )
        row = con.execute("SELECT id, session_id, role, content, voice_summary, created_at FROM conversations WHERE id=?", (cur.lastrowid,)).fetchone()
    return dict(row)


def get_recent_context(session_id: str, max_turns: int = 10) -> list[dict[str, Any]]:
    max_turns = max(1, min(int(max_turns), 100))
    with db.connect() as con:
        rows = con.execute(
            "SELECT id, session_id, role, content, voice_summary, created_at FROM conversations "
            "WHERE session_id=? ORDER BY id DESC LIMIT ?", (session_id, max_turns)
        ).fetchall()
    return [
        dict(row) for row in reversed(rows)
        if not (
            row["role"] == "assistant"
            and str(row["content"] or "").startswith("先生，对话大脑这会儿连不上")
        )
    ]
