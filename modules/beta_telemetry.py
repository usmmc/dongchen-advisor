import asyncio
import json
import platform
import re
import sqlite3
import urllib.error
import urllib.request
from datetime import UTC, datetime
from uuid import uuid4

from core import config, db
from modules.cloud_push import current_updater_platform, resolve_server_url

_SECRET_PATTERNS = [
    (re.compile(r"sk-[A-Za-z0-9_-]{8,}"), "<REDACTED>"),
    (re.compile(r"Bearer\s+[A-Za-z0-9._-]+", re.IGNORECASE), "Bearer <REDACTED>"),
    (re.compile(r"(?i)(MINIMAX_API_KEY|CLOUD_PUSH_TOKEN|CLOUD_ADMIN_TOKEN)\s*=\s*[^\s,;]+"), r"\1=<REDACTED>"),
    (re.compile(r"eyJ[A-Za-z0-9._-]{20,}"), "<REDACTED>"),
    (re.compile(r"(?<!\d)1\d{10}(?!\d)"), "<REDACTED>"),
    (re.compile(r"[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}"), "<REDACTED>"),
    (re.compile(r"/Users/[^/\s]+"), "<HOME>"),
    (re.compile(r"C:\\Users\\[^\\\s]+", re.IGNORECASE), "<HOME>"),
]


def redact_text(text: str) -> str:
    value = str(text)
    for pattern, replacement in _SECRET_PATTERNS:
        value = pattern.sub(replacement, value)
    return value


def redact_obj(obj):
    if isinstance(obj, str):
        return redact_text(obj)
    if isinstance(obj, bytes):
        return f"<bytes:{len(obj)}>"
    if isinstance(obj, dict):
        return {str(k): redact_obj(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [redact_obj(v) for v in obj]
    if isinstance(obj, tuple):
        return [redact_obj(v) for v in obj]
    return obj


def get_or_create_tester_id() -> str:
    current = db.get("beta_tester_id") or config.env.get("BETA_TESTER_ID")
    if current:
        return str(current)
    value = "beta-" + uuid4().hex[:8]
    db.put("beta_tester_id", value)
    return value


def _bool(name, default):
    value = db.get(name) or config.env.get(name.upper())
    return str(value).lower() not in {"0", "false", "no", "off"} if value is not None else default


def is_auto_enabled():
    return _bool("beta_telemetry_enabled", False)


def _query_rows(table, sql, params=()):
    try:
        with db.connect() as con:
            return [dict(row) for row in con.execute(sql, params).fetchall()]
    except (sqlite3.OperationalError, sqlite3.DatabaseError):
        return []


def _count(table):
    try:
        with db.connect() as con:
            return int(con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
    except (sqlite3.OperationalError, sqlite3.DatabaseError):
        return 0


def collect_counts():
    logs = config.DATA_DIR / "logs" / "backend.log"
    try:
        lines = sum(1 for _ in logs.open(encoding="utf-8", errors="replace")) if logs.exists() else 0
    except OSError:
        lines = 0
    messages = _count("conversations")
    return {
        "recall_episodes": _count("mem_recall_episodes"),
        "training_runs": _count("mem_training_runs"),
        "diagnostic_issues": _count("mem_diagnostic_issues"),
        "learned_weights": _count("mem_learned_weights"),
        "dialogue_samples": messages,
        "messages": messages,
        "log_lines": lines,
        "backend_log_lines": lines,
    }


def status():
    base = resolve_server_url()
    return {
        "enabled": is_auto_enabled(),
        "tester_id": get_or_create_tester_id(),
        "include_chat": _bool("beta_include_chat", True),
        "include_logs": _bool("beta_include_logs", True),
        "cloud_configured": bool(base),
        "cloud_endpoint": f"{base}/api/beta/telemetry" if base else "",
        "last_submitted_at": db.get("beta_last_submitted_at"),
        "last_submission_id": db.get("beta_last_submission_id"),
        "last_error": db.get("beta_last_submit_error"),
        "counts": collect_counts(),
    }


def _tail_log(limit):
    path = config.DATA_DIR / "logs" / "backend.log"
    if not path.exists():
        return []
    try:
        return [redact_text(x.rstrip("\n")) for x in path.read_text(encoding="utf-8", errors="replace").splitlines()[-limit:]]
    except OSError:
        return []


def export_bundle(*, include_chat=True, include_logs=True, max_log_lines=300, max_episodes=500, max_messages=200):
    episodes = _query_rows("mem_recall_episodes", "SELECT id,session_id,query,intent,rewritten_query,candidate_features_json,selected_ids_json,inferred_slots_json,reply_excerpt,reward,feedback_source,created_at FROM mem_recall_episodes ORDER BY created_at DESC LIMIT ?", (max_episodes,))
    training = _query_rows("mem_training_runs", "SELECT id,mode,status,issues_found,issues_fixed,episodes_used,epochs,promoted,weight_version,summary,started_at,completed_at FROM mem_training_runs ORDER BY started_at DESC LIMIT 50")
    issues = _query_rows("mem_diagnostic_issues", "SELECT id,run_id,issue_type,severity,description,root_cause,fix_action,status,created_at,resolved_at FROM mem_diagnostic_issues ORDER BY created_at DESC LIMIT 100")
    weights = _query_rows("mem_learned_weights", "SELECT version,is_active,intent,weights_json,routing_bias_json,pruning_threshold,hop2_decay,eval_metrics_json,notes,created_at FROM mem_learned_weights")
    aliases = _query_rows("mem_entity_aliases", "SELECT alias,canonical_name,confidence,updated_at FROM mem_entity_aliases ORDER BY updated_at DESC LIMIT 200")
    idf = _query_rows("mem_idf_stats", "SELECT term,df,idf,updated_at FROM mem_idf_stats ORDER BY df DESC LIMIT 100")
    messages = _query_rows("conversations", "SELECT id,session_id,role,content,voice_summary,created_at FROM conversations ORDER BY created_at DESC LIMIT ?", (max_messages,)) if include_chat else []
    try:
        from voice import tts
        tts_stats = redact_obj(tts.cache_stats())
    except Exception:  # noqa: BLE001
        tts_stats = {}
    try:
        from memory import neuro_engine
        forest = neuro_engine.forest()
        forest_stats = redact_obj(forest.get("summary", {}) if isinstance(forest, dict) else {})
    except Exception:  # noqa: BLE001
        forest_stats = {}
    return {
        "schema_version": "1.0",
        "exported_at": datetime.now(UTC).isoformat(),
        "client": {"tester_id": get_or_create_tester_id(), "app_version": config.APP_VERSION, "platform": platform.platform(), "updater_platform": current_updater_platform()},
        "counts": collect_counts(),
        "training_data": {"recall_episodes": redact_obj(episodes), "learned_weights": redact_obj(weights), "training_runs": redact_obj(training), "diagnostic_issues": redact_obj(issues), "entity_aliases": redact_obj(aliases), "idf_stats_top": redact_obj(idf), "dialogue_samples": redact_obj(messages)},
        "diagnostic_logs": {"backend_log_tail": _tail_log(max_log_lines) if include_logs else [], "tts_cache_stats": tts_stats, "memory_forest_summary": forest_stats},
    }


def _validated_endpoint(url):
    from urllib.parse import urlsplit
    parsed = urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username:
        raise ValueError("无效云端地址")
    return url.rstrip("/")


async def submit_bundle(*, include_chat=None, include_logs=None, note="", endpoint_url=None, client=None):
    base = resolve_server_url()
    target = _validated_endpoint(endpoint_url) if endpoint_url else (f"{base}/api/beta/telemetry" if base else "")
    if not target:
        error = "尚未配置云端服务器地址（CLOUD_PUSH_URL）"
        db.put("beta_last_submit_error", error)
        return {"ok": False, "error": error, "submission_id": None, "received_at": None, "endpoint": "", "bytes_sent": 0, "counts": collect_counts()}
    bundle = export_bundle(include_chat=_bool("beta_include_chat", True) if include_chat is None else include_chat, include_logs=_bool("beta_include_logs", True) if include_logs is None else include_logs)
    bundle["note"] = redact_text(note)[:500]
    raw = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode()
    while len(raw) > 8 * 1024 * 1024 and bundle["diagnostic_logs"]["backend_log_tail"]:
        bundle["diagnostic_logs"]["backend_log_tail"] = bundle["diagnostic_logs"]["backend_log_tail"][len(bundle["diagnostic_logs"]["backend_log_tail"]) // 4:]
        raw = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode()
    while len(raw) > 8 * 1024 * 1024 and bundle["training_data"]["recall_episodes"]:
        bundle["training_data"]["recall_episodes"] = bundle["training_data"]["recall_episodes"][: len(bundle["training_data"]["recall_episodes"]) // 2]
        raw = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode()
    headers = {"Content-Type": "application/json"}
    token = str(config.env.get("CLOUD_PUSH_TOKEN") or "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        if client is not None:
            response = await client.post(target, content=raw, headers=headers, timeout=20)
            response.raise_for_status()
            data = response.json()
        else:
            def send():
                req = urllib.request.Request(target, data=raw, headers=headers, method="POST")
                with urllib.request.urlopen(req, timeout=20) as response:
                    return json.loads(response.read().decode())
            data = await asyncio.to_thread(send)
        db.put("beta_last_submitted_at", data.get("received_at") or datetime.now(UTC).isoformat())
        db.put("beta_last_submission_id", data.get("submission_id") or "")
        db.put("beta_last_submit_error", "")
        return {"ok": True, "submission_id": data.get("submission_id"), "received_at": data.get("received_at"), "endpoint": target, "bytes_sent": len(raw), "counts": bundle["counts"], "error": None}
    except Exception as exc:  # noqa: BLE001
        error = f"{type(exc).__name__}: {exc}"
        db.put("beta_last_submit_error", redact_text(error))
        return {"ok": False, "submission_id": None, "received_at": None, "endpoint": target, "bytes_sent": len(raw), "counts": bundle["counts"], "error": redact_text(error)}
