from datetime import time
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
env = dotenv_values(ROOT / ".env", interpolate=False, encoding="utf-8-sig")
ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
]


def number(name, default, minimum=0):
    try:
        return max(minimum, int(env.get(name, default)))
    except (ValueError, TypeError):
        return default


def clock(name, default):
    try:
        return time.fromisoformat(env.get(name) or default).replace(tzinfo=None)
    except ValueError:
        return time.fromisoformat(default)


def enabled(category):
    return str(env.get(category.upper() + "_ENABLED", "true")).lower() not in {
        "0",
        "no",
        "false",
        "off",
    }
