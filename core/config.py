import os
import re
import sqlite3
from datetime import time
from io import StringIO
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock
from urllib.parse import urlencode

from dotenv import dotenv_values
from dotenv.parser import parse_stream

APP_VERSION = os.getenv("DONGCHEN_APP_VERSION", "0.5.2").strip() or "0.5.2"
ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = (
    Path(os.environ["DONGCHEN_DATA_DIR"]).expanduser()
    if os.getenv("DONGCHEN_DATA_DIR")
    else ROOT / "data"
)
ENV_PATH = (
    Path(os.environ["DONGCHEN_ENV_PATH"]).expanduser()
    if os.getenv("DONGCHEN_ENV_PATH")
    else (DATA_DIR if os.getenv("DONGCHEN_DATA_DIR") else ROOT) / ".env"
)
MEMORY_ENV_KEYS = {
    f"MEMORY_{slot}_{field}" for slot in ("EMBED", "FAST", "DEEP")
    for field in ("URL", "MODEL", "API_KEY")
}
ALLOWED_ENV_KEYS = {
    *MEMORY_ENV_KEYS,
    "WEB_SEARCH_ENABLED", "VISUAL_SCENE_ENABLED", "VISUAL_AI_IMAGE_ENABLED",
    'BOCHA_API_KEY', 'SEARXNG_URL', 'SEARXNG_TOKEN', 'VISUAL_IMAGE_API_URL', 'VISUAL_IMAGE_API_KEY', 'VISUAL_IMAGE_MODEL',
    "CLOUD_PUSH_URL",
    "CLOUD_PUSH_TOKEN",
    "UPDATE_MANIFEST_URL",
    "MINIMAX_API_KEY",
    "MINIMAX_GROUP_ID",
    "MINIMAX_TTS_MODEL",
    "MINIMAX_TTS_URL",
    "MINIMAX_CHAT_MODEL",
    "MINIMAX_CHAT_URL",
    "AMAP_API_KEY",
    "QWEATHER_HOST",
    "QWEATHER_KEY",
    "BETA_TELEMETRY_ENABLED",
    "BETA_TESTER_ID",
    "BETA_INCLUDE_CHAT",
    "BETA_INCLUDE_LOGS",
}
env = {}
_env_lock = Lock()


def _source():
    seed = ROOT / ".env"
    return seed if not ENV_PATH.exists() and seed.is_file() else ENV_PATH


def reload_env():
    with _env_lock:
        values = dotenv_values(_source(), interpolate=False, encoding="utf-8-sig")
        env.clear()
        env.update(values)


def mask_secret(raw: str | None) -> str:
    v = (raw or "").strip()
    if not v:
        return ""
    return "****" if len(v) <= 8 else f"{v[:4]}****{v[-4:]}"


def save_env_values(updates: dict[str, str | None]):
    if updates.keys() - ALLOWED_ENV_KEYS:
        raise ValueError("不支持的环境变量")
    cleaned = {k: "".join((v or "").splitlines()) for k, v in updates.items()}
    with _env_lock:
        source = _source()
        text = source.read_text(encoding="utf-8-sig") if source.exists() else ""
        remaining = cleaned.copy()
        output = []
        for binding in parse_stream(StringIO(text)):
            line = binding.original.string
            key = binding.key
            if key not in cleaned:
                output.append(line)
                continue
            prefix = re.match(r"\s*(?:export\s+)?", line).group(0)
            suffix = _inline_comment(line)
            if value := remaining.pop(key, None):
                output.append(
                    prefix + _assignment(key, value).rstrip("\n") + suffix + "\n"
                )
            elif suffix:
                output.append(suffix.lstrip() + "\n")
        if output and not output[-1].endswith("\n"):
            output.append("\n")
        output.extend(_assignment(k, v) for k, v in remaining.items() if v)
        ENV_PATH.parent.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(
            "w", encoding="utf-8", dir=ENV_PATH.parent, delete=False
        ) as tmp:
            try:
                tmp.writelines(output)
                tmp.close()
                if os.name == "posix":
                    os.chmod(tmp.name, 0o600)
                os.replace(tmp.name, ENV_PATH)
            finally:
                Path(tmp.name).unlink(missing_ok=True)
        for key, value in cleaned.items():
            if value:
                env[key] = value
            else:
                env.pop(key, None)


def _assignment(key, value):
    if re.fullmatch(r"[A-Za-z0-9_./:+-]+", value) is None:
        value = "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"
    return f"{key}={value}\n"


def _inline_comment(line):
    single = double = escaped = False
    for index, char in enumerate(line.rstrip("\r\n")):
        if escaped:
            escaped = False
            continue
        if char == "\\" and double:
            escaped = True
            continue
        if char == "'" and not double:
            single = not single
            continue
        if char == '"' and not single:
            double = not double
            continue
        if (
            char == "#"
            and not single
            and not double
            and (index == 0 or line[index - 1].isspace())
        ):
            start = index - 1 if index and line[index - 1].isspace() else index
            return line[start:].rstrip("\r\n")
    return ""


reload_env()
ORIGINS = [
    "http://127.0.0.1:18765",
    "http://localhost:18765",
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
    "https://appassets.androidplatform.net",
    "http://appassets.androidplatform.net",
    "http://8.134.8.246",
    "https://8.134.8.246",
]
ORIGINS.extend(
    origin.strip()
    for origin in os.getenv("DONGCHEN_EXTRA_ORIGINS", "").split(",")
    if origin.strip()
)


SETTING_KEYS = {
    "WEB_SEARCH_ENABLED": "web_search_enabled",
    "VISUAL_SCENE_ENABLED": "visual_scene_enabled",
    "VISUAL_AI_IMAGE_ENABLED": "visual_ai_image_enabled",
    "CLOUD_PUSH_ENABLED": "cloud_push_enabled",
    "TTS_DAILY_LIMIT": "tts_daily_limit",
    "TTS_MONTHLY_LIMIT": "tts_monthly_limit",
    "CODEX_DAILY_LIMIT": "codex_daily_limit",
    "DND_START": "dnd_start",
    "DND_END": "dnd_end",
    "SLEEP_AT": "sleep_at",
    "SEDENTARY_MINUTES": "sedentary_minutes",
    "COOLDOWN_MINUTES": "cooldown_minutes",
    "SEDENTARY_ENABLED": "sedentary_enabled",
    "SLEEP_ENABLED": "sleep_enabled",
    "WATER_ENABLED": "water_enabled",
    "SCHEDULE_ENABLED": "schedule_enabled",
    "TTS_WARMUP_ON_BOOT": "tts_warmup_on_boot",
    "PROACTIVE_VOICE_ENABLED": "proactive_voice_enabled",
    "PROACTIVE_WILLINGNESS_THRESHOLD": "proactive_willingness_threshold",
    "SLEEP_CONSOLIDATE_TIME": "sleep_consolidate_time",
    "BETA_TELEMETRY_ENABLED": "beta_telemetry_enabled",
    "BETA_TESTER_ID": "beta_tester_id",
    "BETA_INCLUDE_CHAT": "beta_include_chat",
    "BETA_INCLUDE_LOGS": "beta_include_logs",
}

DEFAULT_MINIMAX_CHAT_URL = "https://api.minimaxi.com/v1/text/chatcompletion_v2"
DEFAULT_MINIMAX_CHAT_MODEL = "MiniMax-M3"
_setting_reader = None


def register_setting_reader(reader):
    """Inject DB setting lookup from core.db without introducing a core.config -> core.db cycle."""
    global _setting_reader
    _setting_reader = reader


def minimax_api_key() -> str:
    return str(env.get("MINIMAX_API_KEY") or "").strip()


def minimax_group_id() -> str:
    return str(env.get("MINIMAX_GROUP_ID") or "").strip()


def minimax_chat_model() -> str:
    return str(env.get("MINIMAX_CHAT_MODEL") or DEFAULT_MINIMAX_CHAT_MODEL).strip()


def minimax_chat_url() -> str:
    url = str(env.get("MINIMAX_CHAT_URL") or DEFAULT_MINIMAX_CHAT_URL).strip()
    gid = minimax_group_id()
    if gid and "GroupId=" not in url:
        url += ("&" if "?" in url else "?") + urlencode({"GroupId": gid})
    return url


def value(name, default=None):
    saved = None
    if _setting_reader is not None:
        try:
            saved = _setting_reader(SETTING_KEYS.get(name, name.lower()))
        except (sqlite3.OperationalError, sqlite3.DatabaseError):
            saved = None
    return saved if saved is not None else env.get(name, default)


def number(name, default, minimum=0):
    try:
        return max(minimum, int(value(name, default)))
    except (ValueError, TypeError):
        return default


def clock(name, default):
    try:
        return time.fromisoformat(value(name, default) or default).replace(tzinfo=None)
    except (ValueError, TypeError):
        return time.fromisoformat(default)


def enabled(category):
    return str(value(category.upper() + "_ENABLED", "true")).lower() not in {
        "0",
        "no",
        "false",
        "off",
    }
