from __future__ import annotations

from typing import Any

from memory.history import get_recent_context
from memory.profile import get_profile
from memory.store import list_memories, search_memories


def build_memory_context(user_message: str, session_id: str) -> dict[str, Any]:
    recalled = search_memories(user_message, limit=8)
    seen = {item["id"] for item in recalled}
    for item in list_memories():
        if item["category"] in {"preference", "taboo"} and item["id"] not in seen:
            recalled.append(item)
            seen.add(item["id"])
    recalled = sorted(
        recalled,
        key=lambda item: (item["importance"], item["updated_at"], item["id"]),
        reverse=True,
    )[:8]
    return {
        "profile": get_profile(),
        "memories": recalled,
        "recent_history": get_recent_context(session_id, max_turns=10),
    }
