"""Backward-compatible memory extraction entrypoints backed by pure memory.extractor."""

from __future__ import annotations

from typing import Any

from memory import store
from memory.extractor import (
    MAX_CONTENT,
    MAX_NEW,
    SPLIT,
    _candidates,
    _duplicate,
    _hedged,
    _is_question,
    _norm,
)

__all__ = [
    "MAX_CONTENT",
    "MAX_NEW",
    "SPLIT",
    "_candidates",
    "_duplicate",
    "_hedged",
    "_is_question",
    "_norm",
    "extract_and_store",
]


def extract_and_store(message: str, limit: int = MAX_NEW) -> list[dict[str, Any]]:
    """从一句用户消息里抽取长期信息并写入记忆库；失败或重复都静默跳过。"""
    text = str(message or "").strip()
    if not text or _is_question(text):
        return []
    existing = store.list_memories()
    seen = {_norm(item.get("content")) for item in existing}
    created: list[dict[str, Any]] = []
    for clause in SPLIT.split(text):
        clause = clause.strip()
        if not clause or _hedged(clause):
            continue
        for category, content, importance in _candidates(clause):
            if len(created) >= max(1, limit):
                return created
            content = content.strip()[:MAX_CONTENT]
            if len(content) < 2 or _norm(content) in seen:
                continue
            if _duplicate(category, content, existing):
                continue
            item = store.create_memory(
                {
                    "category": category,
                    "content": content,
                    "tags": ["auto"],
                    "importance": importance,
                    "source": "auto",
                }
            )
            created.append(item)
            existing.append(item)
            seen.add(_norm(content))
    return created
