"""Runtime settings API backed by SQLite and environment defaults."""

import ipaddress
import json
import os
import plistlib
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException

from core import config, db, runtime_hooks
from memory.profile import get_profile
from modules import sysadmin
from modules.briefing import CITIES, resolve_city
from voice import chat, tts

MAC_LAUNCH_AGENT_PATH = Path.home() / "Library/LaunchAgents/com.dongchen.advisor.plist"
SERVICE_FIELDS = {'visual_image_model', 'visual_image_api_key', 'bocha_api_key', 'searxng_token', 'searxng_url', 'visual_image_api_url'}
MEMORY_FIELDS = {key.lower() for key in config.MEMORY_ENV_KEYS}
CLEAR_KEYS = {"clear_" + key for key in SERVICE_FIELDS} | {"clear_" + key for key in MEMORY_FIELDS if key.endswith("_api_key")}
ENV_FIELDS = {
    *MEMORY_FIELDS, *SERVICE_FIELDS,
    "cloud_push_url",
    "cloud_push_token",
    "update_manifest_url",
    "minimax_api_key",
    "minimax_group_id",
    "minimax_tts_url",
    "minimax_tts_model",
    "minimax_chat_model",
}
router = APIRouter()
TRAINING_FIELDS = {'memory_auto_train','memory_train_intensity','memory_train_interval_min','sfx_enabled','sfx_volume','sfx_theme'}
TRAINING_DEFAULTS = {'memory_auto_train':'true','memory_train_intensity':'high','memory_train_interval_min':'15','sfx_enabled':'true','sfx_volume':'0.68','sfx_theme':'tassel_holo'}
TIME_FIELDS = {"sleep_consolidate_time", "dnd_start", "dnd_end", "sleep_at"}
LIMIT_FIELDS = {"tts_daily_limit", "tts_monthly_limit", "codex_daily_limit"}
INT_FIELDS = LIMIT_FIELDS | {"sedentary_minutes", "cooldown_minutes"}
BOOL_FIELDS = {
    "web_search_enabled", "visual_scene_enabled", "visual_ai_image_enabled",
    "tts_warmup_on_boot", "proactive_voice_enabled",
    "cloud_push_enabled",
    "sedentary_enabled",
    "sleep_enabled",
    "water_enabled",
    "schedule_enabled",
    "beta_telemetry_enabled", "beta_include_chat", "beta_include_logs",
}


def _value(key, default):
    saved = db.get(key)
    return saved if saved is not None else default


def _int_setting(name, default, minimum=0):
    try:
        return max(minimum, int(_value(name, config.env.get(name.upper(), default))))
    except (TypeError, ValueError):
        return default


def get_settings():
    profile = get_profile()
    try:
        allowed = json.loads(db.get("sysadmin_allowed_apps") or "[]")
    except (TypeError, ValueError):
        allowed = []
    allowed = [name for name in allowed if name in sysadmin.APP_PREFIXES]
    from modules import beta_telemetry
    return {
        **{k: config.env.get(k.upper()) or "" for k in MEMORY_FIELDS if not k.endswith("_api_key")},
        **{k+"_hint":config.mask_secret(config.env.get(k.upper())) for k in MEMORY_FIELDS if k.endswith("_api_key")},
        **{k+"_configured":bool(config.env.get(k.upper())) for k in MEMORY_FIELDS if k.endswith("_api_key")},
        "proactive_willingness_threshold":float(_value("proactive_willingness_threshold", config.env.get("PROACTIVE_WILLINGNESS_THRESHOLD",0.55))),
        "sleep_consolidate_time":str(_value("sleep_consolidate_time", config.env.get("SLEEP_CONSOLIDATE_TIME","03:15"))),
        **{k: config.env.get(k.upper(), "") for k in SERVICE_FIELDS if not k.endswith(("_key", "_token"))},
        **{k+"_hint": config.mask_secret(config.env.get(k.upper())) for k in SERVICE_FIELDS},
        **{k+"_configured": bool(config.env.get(k.upper())) for k in SERVICE_FIELDS},
        **{key: _value(key, config.env.get(key.upper(), TRAINING_DEFAULTS[key])) for key in TRAINING_FIELDS if key not in {'memory_auto_train','sfx_enabled'}},
        **{key: str(_value(key, config.env.get(key.upper(), TRAINING_DEFAULTS[key]))).lower() not in {'0','false','no','off'} for key in ('memory_auto_train','sfx_enabled')},
        'sfx_volume': float(_value('sfx_volume', config.env.get('SFX_VOLUME','0.68'))),
        'memory_train_interval_min': _int_setting('memory_train_interval_min',15,5),
        "app_version": config.APP_VERSION,
        "beta_telemetry_enabled": str(_value("beta_telemetry_enabled", config.env.get("BETA_TELEMETRY_ENABLED", "false"))).lower() not in {"0", "false", "no", "off"},
        "beta_tester_id": beta_telemetry.get_or_create_tester_id(),
        "beta_include_chat": str(_value("beta_include_chat", config.env.get("BETA_INCLUDE_CHAT", "true"))).lower() not in {"0", "false", "no", "off"},
        "beta_include_logs": str(_value("beta_include_logs", config.env.get("BETA_INCLUDE_LOGS", "true"))).lower() not in {"0", "false", "no", "off"},
        "cloud_push_url": str(config.env.get("CLOUD_PUSH_URL") or "").strip(),
        "cloud_push_token_configured": bool(
            str(config.env.get("CLOUD_PUSH_TOKEN") or "").strip()
        ),
        "cloud_push_token_hint": config.mask_secret(config.env.get("CLOUD_PUSH_TOKEN")),
        "update_manifest_url": str(config.env.get("UPDATE_MANIFEST_URL") or "").strip(),
        "city": resolve_city(),
        "nickname": profile.get("nickname") or "先生",
        "tts_speed": float(_value("tts_speed", 1.0)),
        "tts_daily_limit": _int_setting("tts_daily_limit", 3000),
        "tts_monthly_limit": _int_setting("tts_monthly_limit", 90000),
        "codex_daily_limit": _int_setting("codex_daily_limit", 5),
        "dnd_start": str(_value("dnd_start", config.env.get("DND_START", "23:30"))),
        "dnd_end": str(_value("dnd_end", config.env.get("DND_END", "08:00"))),
        "sleep_at": str(_value("sleep_at", config.env.get("SLEEP_AT", "23:30"))),
        "sedentary_minutes": _int_setting("sedentary_minutes", 50, 1),
        "cooldown_minutes": _int_setting("cooldown_minutes", 45, 1),
        **{
            name: str(_value(name, config.env.get(name.upper(), "true"))).lower()
            not in {"0", "no", "false", "off"}
            for name in BOOL_FIELDS
        },
        "sysadmin_allowed_apps": allowed,
        "available_apps": [
            {"id": name, "label": label} for name, label in sysadmin.APP_CATALOG.items()
        ],
        "autostart_enabled": str(_value("autostart_enabled", "false")).lower()
        in {"1", "true", "yes", "on"},
        "autostart_supported": sys.platform in {"win32", "darwin"},
        "minimax_api_key_configured": bool(tts.api_key()),
        "minimax_api_key_hint": config.mask_secret(config.env.get("MINIMAX_API_KEY")),
        "minimax_group_id_configured": bool(tts.group_id()),
        "minimax_group_id_hint": config.mask_secret(config.env.get("MINIMAX_GROUP_ID")),
        "minimax_tts_model": tts.model(),
        "minimax_tts_url": str(
            config.env.get("MINIMAX_TTS_URL") or tts.DEFAULT_URL
        ).strip(),
        "minimax_chat_model": chat.model(),
        "available_tts_models": list(tts.MINIMAX_TTS_MODELS),
        "data_dir": str(config.DATA_DIR),
        "available_cities": list(CITIES),
    }


def _set_autostart(enabled):
    if sys.platform == "darwin":
        path = MAC_LAUNCH_AGENT_PATH
        if enabled:
            path.parent.mkdir(parents=True, exist_ok=True)
            executable = (
                os.getenv("DONGCHEN_APP_EXEC")
                or "/Applications/Dongchen Advisor.app/Contents/MacOS/Dongchen Advisor"
            )
            path.write_bytes(
                plistlib.dumps(
                    {
                        "Label": "com.dongchen.advisor",
                        "RunAtLoad": True,
                        "ProgramArguments": [executable],
                    }
                )
            )
        else:
            path.unlink(missing_ok=True)
        return
    if sys.platform != "win32":
        return
    import winreg

    key_path = r"Software\Microsoft\Windows\CurrentVersion\Run"
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key_path) as key:
        if enabled:
            executable = os.getenv("DONGCHEN_APP_EXEC")
            if executable:
                command = f'"{executable}"'
            else:
                pythonw = config.ROOT / ".venv" / "Scripts" / "pythonw.exe"
                if not pythonw.is_file():
                    return
                command = f'"{pythonw}" -m core.main'
            winreg.SetValueEx(key, "DongchenAdvisor", 0, winreg.REG_SZ, command)
        else:
            try:
                winreg.DeleteValue(key, "DongchenAdvisor")
            except FileNotFoundError:
                pass


def _valid_url(value):
    return _validate_http_url(value, allow_public_http=False)


def _valid_cloud_url(value):
    return _validate_http_url(value, allow_public_http=True)


def _private_host(hostname):
    try:
        return ipaddress.ip_address(hostname).is_private
    except ValueError:
        return False


def _validate_http_url(value, *, allow_public_http):
    try:
        url = urlsplit(value)
        if (
            not url.hostname
            or url.port == 0
            or url.username is not None
            or re.search(r"[\s\\]", value)
        ):
            return False
        return url.scheme == "https" or (
            url.scheme == "http"
            and (
                allow_public_http
                or url.hostname == "localhost"
                or url.hostname.endswith(".localhost")
                or url.hostname.endswith(".local")
                or _private_host(url.hostname)
            )
        )
    except ValueError:
        return False


@router.get("/api/settings")
def read_settings():
    return get_settings()


@router.patch("/api/settings")
def patch_settings(body: dict):
    supported = {
        *ENV_FIELDS, *CLEAR_KEYS, "proactive_willingness_threshold",
        "clear_minimax_api_key",
        "clear_cloud_push_token",
        "city",
        "nickname",
        "tts_speed",
        *LIMIT_FIELDS,
        *TIME_FIELDS,
        *INT_FIELDS,
        *BOOL_FIELDS,
        *TRAINING_FIELDS,
        "beta_tester_id",
        "sysadmin_allowed_apps",
        "autostart_enabled",
    }
    unknown = set(body) - supported
    if unknown:
        raise HTTPException(422, f"未知设置字段: {', '.join(sorted(unknown))}")
    normalized = {}
    updates = {}
    for key, value in body.items():
        if key in CLEAR_KEYS or key in {"clear_minimax_api_key", "clear_cloud_push_token"}:
            if not isinstance(value, bool):
                raise HTTPException(422, "必须为布尔值")
            continue
        if key in ENV_FIELDS:
            if not isinstance(value, str):
                raise HTTPException(422, "必须为字符串")
            if key in {"cloud_push_url", "update_manifest_url", "searxng_url"}:
                if value and not _valid_cloud_url(value):
                    raise HTTPException(422, "服务地址无效")
            elif key.endswith("_url") and value and not _valid_url(value):
                raise HTTPException(422, "服务地址无效")
            value = value.strip()
            if key in MEMORY_FIELDS and key.endswith("_model"):
                if value and not re.fullmatch(r"[A-Za-z0-9._:/-]{1,128}",value):
                    raise HTTPException(422,"模型名称无效")
            elif key.endswith("_model") and value and not re.fullmatch(
                r"[A-Za-z0-9._-]{2,64}", value
            ):
                raise HTTPException(422, "模型名称无效")
            if value or (not key.endswith("_api_key") and key != "cloud_push_token"):
                updates[key.upper()] = value
            continue
        if key in TRAINING_FIELDS:
            if key in {'memory_auto_train','sfx_enabled'}:
                if not isinstance(value,bool): raise HTTPException(422,f'{key} 必须为布尔值')
                value='true' if value else 'false'
            elif key=='memory_train_intensity':
                if value not in {'high','balanced','eco'}: raise HTTPException(422,'memory_train_intensity 无效')
            elif key=='memory_train_interval_min':
                if isinstance(value,bool) or not isinstance(value,int) or not 5<=value<=720: raise HTTPException(422,'memory_train_interval_min 必须在 5..720')
                value=str(value)
            elif key=='sfx_volume':
                if isinstance(value,bool) or not isinstance(value,(float,int)) or not 0<=value<=1: raise HTTPException(422,'sfx_volume 必须在 0..1')
                value=str(float(value))
            elif key=='sfx_theme' and value not in {'tassel_holo','crystal_minimal','alerts_only','off'}:
                raise HTTPException(422,'sfx_theme 无效')
        elif key in TIME_FIELDS:
            if not isinstance(value, str) or not re.fullmatch(
                r"(?:[01]\d|2[0-3]):[0-5]\d", value
            ):
                raise HTTPException(422, f"{key} 必须为 HH:MM")
        elif key == "proactive_willingness_threshold":
            if isinstance(value,bool) or not isinstance(value,(float,int)) or not 0.1 <= value <= 0.95:
                raise HTTPException(422,"主动意愿阈值无效")
        elif key == "tts_speed":
            if (
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not 0.85 <= value <= 1.15
            ):
                raise HTTPException(422, "tts_speed 必须在 0.85..1.15")
            value = str(float(value))
        elif key in {"sleep_consolidate_time"}:
            pass
        elif key in INT_FIELDS:
            minimum = 1 if key in {"sedentary_minutes", "cooldown_minutes"} else 0
            if isinstance(value, bool) or not isinstance(value, int) or value < minimum:
                raise HTTPException(422, f"{key} 数值无效")
            value = str(value)
        elif key == "beta_tester_id":
            if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9._-]{3,40}", value):
                raise HTTPException(422, "beta_tester_id 无效")
            db.put("beta_tester_id", value)
            continue
        elif key in BOOL_FIELDS or key == "autostart_enabled":
            if not isinstance(value, bool):
                raise HTTPException(422, f"{key} 必须为布尔值")
            value = "true" if value else "false"
        elif key == "city":
            if not isinstance(value, str) or value not in CITIES:
                raise HTTPException(422, "城市不可用")
        elif key == "nickname":
            if not isinstance(value, str) or not value.strip():
                raise HTTPException(422, "称呼不能为空")
            value = value.strip()
        elif key == "sysadmin_allowed_apps":
            if not isinstance(value, list) or any(
                not isinstance(item, str) or item not in sysadmin.APP_PREFIXES
                for item in value
            ):
                raise HTTPException(422, "包含未知应用")
            value = json.dumps(list(dict.fromkeys(value)), ensure_ascii=False)
        normalized[key] = value
    try:
        if "autostart_enabled" in body:
            _set_autostart(body["autostart_enabled"])
    except OSError as exc:
        raise HTTPException(422, "无法更新系统启动项") from exc
    for key in CLEAR_KEYS:
        if body.get(key):
            updates[key[6:].upper()] = None
    if body.get("clear_minimax_api_key"):
        updates["MINIMAX_API_KEY"] = None
    if body.get("clear_cloud_push_token"):
        updates["CLOUD_PUSH_TOKEN"] = None
    if updates:
        try:
            config.save_env_values(updates)
        except OSError as exc:
            raise HTTPException(422, "无法保存配置") from exc
    city_changed = "city" in normalized and normalized["city"] != resolve_city()
    for key in ("proactive_willingness_threshold",):
        if key in body:
            normalized[key] = str(body[key])
    if normalized:
        with db.connect() as con:
            for key, value in normalized.items():
                if key in {"city", "nickname"}:
                    con.execute(
                        "INSERT OR REPLACE INTO user_profile(key,value) VALUES(?,?)",
                        (key, value),
                    )
                con.execute(
                    "INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)",
                    (key, str(value)),
                )
    if "cloud_push_enabled" in normalized or updates.keys() & {
        "CLOUD_PUSH_URL",
        "CLOUD_PUSH_TOKEN",
        "UPDATE_MANIFEST_URL",
    }:
        runtime_hooks.emit("cloud_push_config_changed")
    if city_changed:
        runtime_hooks.emit("city_changed")
    return get_settings()
