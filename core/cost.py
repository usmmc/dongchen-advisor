from datetime import datetime

from core import config, db

KINDS = ("tts", "codex", "agy", "mcode", "chat", "memory_llm")
CLI_KINDS = ("codex", "agy", "mcode")


def validate(kind, units):
    if kind not in KINDS or type(units) is not int or units < 0:
        raise ValueError("无效的计费类型或数量")


def record(kind, units=1, now=None):
    validate(kind, units)
    with db.connect() as con:
        con.execute(
            "INSERT INTO cost_ledger(at,kind,units) VALUES(?,?,?)",
            ((now or datetime.now()).isoformat(), kind, units),
        )


def summary(now=None):
    day = (now or datetime.now()).date().isoformat()
    today, month = dict.fromkeys(KINDS, 0), dict.fromkeys(KINDS, 0)
    with db.connect() as con:
        for kind, daily, monthly in con.execute(
            """
            SELECT kind, sum(CASE WHEN at>=? THEN units ELSE 0 END), sum(units)
            FROM cost_ledger WHERE at>=? AND at<? GROUP BY kind""",
            (day, day[:7], day + "Z"),
        ):
            today[kind], month[kind] = daily, monthly
    for counts in (today, month):
        counts["cli"] = sum(counts[k] for k in CLI_KINDS)
    limits = {
        "ttsDaily": config.number("TTS_DAILY_LIMIT", 3000),
        "ttsMonthly": config.number("TTS_MONTHLY_LIMIT", 90000),
        "codexDaily": config.number("CODEX_DAILY_LIMIT", 5),
        "memoryLlmDaily": config.number("MEMORY_LLM_DAILY_LIMIT", 50000),
    }
    return {
        "today": today,
        "month": month,
        "limits": limits,
        "warning": today["tts"] >= 0.8 * limits["ttsDaily"]
        or month["tts"] >= 0.8 * limits["ttsMonthly"],
    }


def allowed(kind, units=1, now=None):
    validate(kind, units)
    s = summary(now)
    limits = s["limits"]
    if kind == "memory_llm":
        return s["today"][kind] + units <= config.number("MEMORY_LLM_DAILY_LIMIT", 50000)
    if kind == "tts":
        return (
            s["today"][kind] + units <= limits["ttsDaily"]
            and s["month"][kind] + units <= limits["ttsMonthly"]
        )
    return kind != "codex" or s["today"][kind] + units <= limits["codexDaily"]
