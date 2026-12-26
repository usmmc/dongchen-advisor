"""Lazy package exports for memory domain (prevents circular eager imports)."""

from __future__ import annotations

from importlib import import_module

_EXPORTS = {
    "build_memory_context": ("memory.context", "build_memory_context"),
    "get_profile": ("memory.profile", "get_profile"),
    "update_profile": ("memory.profile", "update_profile"),
    "get_recent_context": ("memory.history", "get_recent_context"),
    "save_conversation": ("memory.history", "save_conversation"),
    "search_memories": ("memory.store", "search_memories"),
}

__all__ = list(_EXPORTS)


def __getattr__(name: str):
    if name in _EXPORTS:
        module_name, attr = _EXPORTS[name]
        return getattr(import_module(module_name), attr)
    raise AttributeError(f"module 'memory' has no attribute {name!r}")
