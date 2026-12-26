"""Lightweight runtime callback registry to prevent core/settings -> core/main cycles."""

from __future__ import annotations

from collections.abc import Callable

_hooks: dict[str, list[Callable[[], None]]] = {}


def register(event: str, callback: Callable[[], None]) -> None:
    callbacks = _hooks.setdefault(event, [])
    if callback not in callbacks:
        callbacks.append(callback)


def clear(event: str | None = None) -> None:
    if event is None:
        _hooks.clear()
    else:
        _hooks.pop(event, None)


def emit(event: str) -> None:
    for callback in list(_hooks.get(event, ())):
        callback()
