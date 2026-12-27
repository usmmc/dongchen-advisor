"""Chinese temporal parsing helpers for schedule memories and queries.

This module intentionally has no imports from the application packages so it
can be used by both memory and schedule-facing code without cycles.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta

import chinese_calendar
import cn2an

QUESTION_MARKERS = (
    "啥", "干啥", "做啥", "有啥", "咋", "怎么", "什么", "哪", "几", "多少", "吗", "呢",
    "是不是", "有没有", "还记得", "记不记得", "查一下", "帮我看", "看看", "告诉我",
    "列出", "汇报", "有什么安排", "有什么事", "有什么日程", "日程是什么", "安排了啥",
)
QUERY_RE = re.compile(
    r"(?:今天|明天|后天|大后天|这周|本周|下周|周[一二三四五六日天])"
    r".{0,12}(?:日程|安排|待办|要做|干嘛|干啥|有什么事|有啥事)"
)
WRITE_RE = re.compile(r"^(?:帮我记住|你记一下|请记住|别忘了|提醒我|记一下|记下来)")
DATE_TOKEN = re.compile(
    r"(?P<iso>20\d{2}-\d{1,2}-\d{1,2})|"
    r"(?P<cn>(?:(?P<year>\d{4}|[零〇一二三四五六七八九十百两]+)年)?"
    r"(?P<month>\d{1,2}|[一二三四五六七八九十两]+)月"
    r"(?P<day>\d{1,2}|[一二三四五六七八九十两]+)[日号])|"
    r"(?P<week>(?:本周|这周|下周|周)(?P<weekday>[一二三四五六日天]))|"
    r"(?P<relative>大后天|后天|明天|明日|明早|明晚|今天|今日|今晚|今早|昨天|前天)|"
    r"(?P<weekend>下周末|这周末|本周末)"
)
PERIODS = {
    "早上": ("早上", 9), "早晨": ("早上", 9), "今早": ("早上", 9),
    "上午": ("上午", 9), "中午": ("中午", 12), "下午": ("下午", 15),
    "傍晚": ("傍晚", 18), "晚上": ("晚上", 19), "今晚": ("晚上", 19),
}
TIME_RE = re.compile(
    r"(?P<period>早上|早晨|上午|中午|下午|傍晚|晚上|今早|今晚)?\s*"
    r"(?P<hour>[零〇一二三四五六七八九十百两\d]{1,4})\s*点"
    r"(?P<minute>半|[零〇一二三四五六七八九十两\d]{1,3}分?)?"
)


def _number(value: str) -> int:
    if value.isdigit():
        return int(value)
    try:
        return int(cn2an.cn2an(value, "smart"))
    except (ValueError, TypeError):
        return int(cn2an.cn2an(value, "normal"))


def _weekday_name(value: date) -> str:
    return "星期" + "一二三四五六日"[value.weekday()]


def _holiday(value: date) -> tuple[bool, str | None]:
    try:
        holiday = bool(chinese_calendar.is_holiday(value))
        return holiday, chinese_calendar.get_holiday_detail(value)[1] if holiday else None
    except (ValueError, TypeError):
        return False, None


def _item(value: date, label: str) -> dict:
    holiday, name = _holiday(value)
    return {"date": value.isoformat(), "label": label, "weekday": _weekday_name(value),
            "is_holiday": holiday, "holiday_name": name}


def resolve_target_dates(text: str, ref_dt: datetime | None = None) -> list[dict]:
    ref = ref_dt or datetime.now()
    base = ref.date()
    found: list[dict] = []
    for match in DATE_TOKEN.finditer(str(text or "")):
        label, value = match[0], None
        if match.group("iso"):
            with_value = match.group("iso").split("-")
            try:
                value = date(*map(int, with_value))
            except ValueError:
                continue
        elif match.group("cn"):
            try:
                year = _number(match.group("year")) if match.group("year") else base.year
                month, day = _number(match.group("month")), _number(match.group("day"))
                value = date(year, month, day)
                if not match.group("year") and value < base:
                    value = date(year + 1, month, day)
            except (ValueError, TypeError):
                continue
        elif match.group("week"):
            weekday = "一二三四五六日天".index(match.group("weekday")) % 7
            prefix = label[:2] if label.startswith(("本周", "这周", "下周")) else ""
            delta = (weekday - base.weekday()) % 7
            if prefix == "下周":
                delta = 7 - base.weekday() + weekday
            elif prefix in ("本周", "这周"):
                delta = weekday - base.weekday()
            elif delta == 0:
                delta = 7
            value = base + timedelta(days=delta)
        elif match.group("weekend"):
            days_to_saturday = (5 - base.weekday()) % 7
            if label == "下周末":
                days_to_saturday += 7
            value = base + timedelta(days=days_to_saturday)
        else:
            offset = {"今天": 0, "今日": 0, "今晚": 0, "今早": 0, "明天": 1, "明日": 1, "明早": 1, "明晚": 1,
                      "后天": 2, "大后天": 3, "昨天": -1, "前天": -2}[label]
            value = base + timedelta(days=offset)
        if value and value.isoformat() not in {x["date"] for x in found}:
            found.append(_item(value, label))
    if not found and re.search(r"节假日|放假", str(text or "")):
        for offset in range(370):
            candidate = base + timedelta(days=offset)
            holiday, name = _holiday(candidate)
            if holiday and name:
                found.append(_item(candidate, "下一个节假日"))
                break
    return found


def is_query_or_question(text: str) -> bool:
    value = str(text or "").strip()
    if not value:
        return False
    if WRITE_RE.match(value) and not any(x in value for x in ("还记得吗", "记住什么了", "记不记得")):
        return False
    if "？" in value or "?" in value or QUERY_RE.search(value):
        return True
    markers = tuple(marker for marker in QUESTION_MARKERS if marker != "看看")
    if any(marker in value for marker in markers):
        return True
    return "看看" in value and bool(re.search(r"日程|安排|待办|要做|有什么事|有啥事|什么活动", value))


def _normalized(text: str) -> str:
    text = re.sub(r"早八", "早上八点", text)
    return re.sub(r"[零〇一二三四五六七八九十百两]+", lambda m: str(_number(m[0])), text)


def _parse_time(text: str) -> tuple[str, str, int, str] | None:
    value = _normalized(text)
    clock = re.search(r"(?<!\d)([01]?\d|2[0-3])[:：]([0-5]\d)", value)
    if clock:
        hour, minute = int(clock[1]), int(clock[2])
        period = next((p for p in PERIODS if p in value), "早上" if hour < 12 else "下午")
        return f"{hour:02d}:{minute:02d}", period, hour * 60 + minute, clock[0]
    match = TIME_RE.search(value)
    if match:
        period_text = match.group("period") or ""
        period, _default_hour = PERIODS.get(period_text, ("", 0))
        hour = int(match.group("hour"))
        minute_text = match.group("minute") or ""
        minute = 30 if minute_text == "半" else (int(re.sub(r"\D", "", minute_text) or 0))
        if period in ("中午", "下午", "傍晚", "晚上") and 1 <= hour < 12:
            hour += 12
        elif period in ("早上", "上午") and hour == 12:
            hour = 0
        elif not period and 1 <= hour < 7:
            hour += 12
        hour %= 24
        label = f"{hour:02d}:{minute:02d}"
        return label, period or ("上午" if hour < 12 else "下午"), hour * 60 + minute, match.group(0)
    for marker, (period, hour) in PERIODS.items():
        if marker in value:
            minute = 30 if marker in ("晚上", "今晚") else 0
            return f"{hour:02d}:{minute:02d}", period, hour * 60 + minute, marker
    return None


def _split_clauses(text: str) -> list[str]:
    value = re.sub(r"而且|并且|还有|另外|以及|然后|顺便|再就是", "，", str(text or ""))
    return [x.strip() for x in re.split(r"[，,。；;\n]+", value) if x.strip()]


def _events(text: str, ref_dt: datetime | None = None, *, question_guard: bool) -> list[dict]:
    raw = str(text or "").strip()
    if question_guard and is_query_or_question(raw):
        return []
    raw = re.sub(r"^(?:你记一下|帮我记住|请记住|别忘了|提醒我|记一下|记下来)[，,：:\s]*", "", raw)
    dates = resolve_target_dates(raw, ref_dt)
    if question_guard and not dates and not _parse_time(raw):
        return []
    base = dates[0]["date"] if dates else (ref_dt or datetime.now()).date().isoformat()
    clauses = _split_clauses(raw)
    has_time = any(_parse_time(clause) for clause in clauses)
    has_event_cue = bool(re.search(
        r"检查|开会|会议|上课|课程|早八|聚会|打球|考试|预约|体检|出差|参加|面试|见面|交材料|交表|取件|买票|安排|待办|要做",
        raw,
    ))
    if not has_time and not has_event_cue:
        return []
    merged: list[str] = []
    for clause in clauses:
        if _parse_time(clause) and not re.search(r"[\u4e00-\u9fffA-Za-z]{2}", re.sub(r"(早上|上午|中午|下午|傍晚|晚上)?\s*[\d一二三四五六七八九十两]+点(?:半|[\d一二三四五六七八九十两]+分?)?", "", clause)):
            if merged:
                merged[-1] += " " + clause
            else:
                merged.append(clause)
        else:
            merged.append(clause)
    result = []
    for clause in merged:
        parsed = _parse_time(clause)
        clause_dates = resolve_target_dates(clause, ref_dt)
        event_date = clause_dates[0]["date"] if clause_dates else base
        if parsed:
            time_label, period, minutes, _ = parsed
        else:
            time_label, period, minutes = "09:00", "早上", 540
        early_class = "早八" in clause
        title = re.sub(DATE_TOKEN, "", clause)
        title = TIME_RE.sub("", _normalized(title))
        title = re.sub(r"^(?:(?:我们|我|还要|要|然后|而且|并且|去|有一节|还有)\s*)+", "", title).strip(" ，,。；;：:")
        title = re.sub(r"^(?:早上|早晨|上午|中午|下午|傍晚|晚上)\s*", "", title)
        title = re.sub(r"\d{1,2}[:：]\d{2}|[（(](?:早上|上午|中午|下午|傍晚|晚上)[）)]", "", title)
        title = re.sub(r"^(?:(?:我们|我|还要|要|去|有一节|还有)\s*)+", "", title)
        title = title.replace("要来", "").replace("还要", "").replace("要去", "去")
        title = re.sub(r"(?:好吗|好不好|可以吗|行吗)[？?！!。]*$", "", title)
        title = re.sub(r"\s+", "", title).strip()
        if early_class and "课" in title:
            title = "早八课"
        if len(title) < 2 or title in {"记一下", "安排"}:
            continue
        result.append({"event_date": event_date, "time_label": time_label, "period": period,
                       "sort_minutes": minutes, "title": title,
                       "content": f"{event_date} {time_label}（{period}）{title}",
                       "tags": [f"date:{event_date}", f"time:{time_label}", period, "日程"]})
    return sorted(result, key=lambda x: (x["event_date"], x["sort_minutes"], x["title"]))


def extract_atomic_schedule_events(text: str, ref_dt: datetime | None = None) -> list[dict]:
    return _events(text, ref_dt, question_guard=True)


def extract_timeline_items_from_text(text: str, ref_dt: datetime | None = None) -> list[dict]:
    return _events(text, ref_dt, question_guard=False)
