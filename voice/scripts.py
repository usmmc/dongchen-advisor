"""东辰台词引擎：分时段与节日问候、简报口播稿、主动提醒台词库。"""

import math
from datetime import datetime

from voice.persona import (
    ADDRESS,
    BRIEFING_MAX_CHARS,
    CHAT_VOICE_MAX_CHARS,
    REMINDER_MAX_CHARS,
)

WEEKDAYS = "一二三四五六日"
MISSING = "暂未获取"

# 春节（农历正月初一）对应的公历日期，避免引入农历依赖
SPRING_FESTIVAL = {
    2026: (2, 17),
    2027: (2, 6),
    2028: (1, 26),
    2029: (2, 13),
    2030: (2, 3),
}
HOLIDAYS = {
    "01-01": "元旦",
    "02-14": "情人节",
    "03-08": "妇女节",
    "05-01": "劳动节",
    "06-01": "儿童节",
    "09-10": "教师节",
    "10-01": "国庆节",
    "12-24": "平安夜",
    "12-25": "圣诞节",
}
FALLBACK_HOLIDAYS = HOLIDAYS
HOLIDAY_LINES = {
    "平安夜": "今晚平安夜，先生，记得吃个苹果。",
    "圣诞节": "先生，圣诞快乐。",
    "元旦": "先生，新年快乐，今年也请多指教。",
    "春节": "先生，过年好，新的一年我接着陪您。",
    "生日": "先生，生日快乐。",
}
GREETINGS = {
    "清晨": "先生，清晨好。",
    "上午": "先生，上午好。",
    "中午": "先生，中午好。",
    "下午": "先生，下午好。",
    "傍晚": "先生，傍晚好。",
    "晚上": "先生，晚上好。",
    "深夜": "先生，夜深了。",
}
REMINDERS = {
    "sedentary": (
        "先生，起来走走吧。",
        "先生，坐太久了，起来活动一下。",
        "先生，站起来伸个懒腰。",
    ),
    "water": (
        "先生，喝口水。",
        "先生，该喝水了。",
        "先生，来杯水，润润嗓子。",
    ),
    "sleep": (
        "先生，夜深了，早点休息。",
        "先生，该睡了，明天的事明天再说。",
    ),
}


def period(now=None):
    """按小时返回时段名：清晨/上午/中午/下午/傍晚/晚上/深夜。"""
    hour = (now or datetime.now()).hour
    if 5 <= hour < 8:
        return "清晨"
    if 8 <= hour < 11:
        return "上午"
    if 11 <= hour < 14:
        return "中午"
    if 14 <= hour < 18:
        return "下午"
    if 18 <= hour < 19:
        return "傍晚"
    if 19 <= hour < 23:
        return "晚上"
    return "深夜"


def _holidays():
    return HOLIDAYS


def holiday_name(now=None, birthday=None):
    """识别节日：生日优先，其次春节，再次常见公历节日。"""
    now = now or datetime.now()
    key = now.strftime("%m-%d")
    if birthday and str(birthday).strip()[-5:] == key:
        return "生日"
    if SPRING_FESTIVAL.get(now.year) == (now.month, now.day):
        return "春节"
    return _holidays().get(key)


def greeting(now=None):
    """分时段开机问候，始终称呼“先生”。"""
    return GREETINGS[period(now)]


def date_line(now=None, holiday=None):
    """日期/节日台词：特殊节日走专属问候，其余报星期与日期。"""
    now = now or datetime.now()
    if holiday in HOLIDAY_LINES:
        return HOLIDAY_LINES[holiday]
    weekday = "星期" + WEEKDAYS[now.weekday()]
    if holiday:
        return f"今天{weekday}，{holiday}。"
    return f"今天{weekday}，{now.month}月{now.day}日。"


def _number(value, digits=1):
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return str(int(number)) if number.is_integer() else f"{number:.{digits}f}"


def weather_line(sky, compact=False):
    """天气台词；数据缺失时明确说“暂未获取”，不报 0 度。"""
    if not isinstance(sky, dict):
        return f"天气{MISSING}，先生，出门前再看一眼。"
    city = str(sky.get("city") or "").strip()
    condition = str(sky.get("weatherCondition") or "").strip()
    temp = _number(sky.get("temperatureC"))
    tip = str(sky.get("clothingTip") or "").strip()
    if not sky.get("weatherSource") or temp is None or not condition:
        return f"天气{MISSING}，先生，出门前再看一眼。"
    if condition == MISSING:
        return f"天气{MISSING}，先生，出门前再看一眼。"
    if compact:
        return f"{city}{condition}，{temp}度。"
    line = f"{city}{condition}，{temp}度"
    if tip and tip != MISSING:
        line += f"，{tip}"
    return line + "。"


def hardware_line(health, compact=False):
    """硬件自检台词：结论先行，只在异常时追加提醒。"""
    if not isinstance(health, dict):
        return "本机状态正常。"
    cpu = _number(health.get("cpuPercent")) or "0"
    mem = _number(health.get("memoryPercent")) or "0"
    online = bool(health.get("networkOnline"))
    try:
        disk = float(health.get("diskFreeGb"))
    except (TypeError, ValueError):
        disk = None
    notes = []
    if not online:
        notes.append("网络还没通")
    if disk is not None and disk < 10:
        notes.append(f"系统盘只剩 {_number(disk)} GB")
    tail = "，".join(notes)
    if compact:
        return f"CPU {cpu}%，内存 {mem}%" + (f"，{tail}。" if tail else "。")
    if not notes:
        head = "本机状态良好"
    elif len(notes) == 1:
        head = "本机有一处要留意"
    else:
        head = "本机有两处要留意"
    return f"{head}，CPU {cpu}%，内存 {mem}%" + (f"，{tail}。" if tail else "。")


def todo_line(count, todos=None, compact=False):
    """待办台词：0 条给结论，1 条报时间与标题，多条只报第一条。"""
    try:
        total = int(count)
    except (TypeError, ValueError):
        total = 0
    if total <= 0:
        return "今天没有待办，节奏自己把握。"
    first = None
    if isinstance(todos, list) and todos and isinstance(todos[0], dict):
        first = todos[0]
    if compact or not first:
        return f"今天还有 {total} 条待办。"
    title = " ".join(str(first.get("title") or "").split())
    when = str(first.get("time") or "").strip()
    if not title:
        return f"今天还有 {total} 条待办。"
    if total == 1:
        if when:
            return f"今天还有 1 条待办：{when} {title}。"
        return f"今天还有 1 条待办：{title}。"
    if when:
        return f"今天还有 {total} 条待办，第一条是{when}的{title}。"
    return f"今天还有 {total} 条待办，第一条是{title}。"


def closing(now=None):
    """时段收尾话，深夜与清晨带一点少年气。"""
    name = period(now)
    if name == "深夜":
        return "夜深了，先生，早点睡。"
    if name == "清晨":
        return "今天也慢慢来，先生。"
    return ""


def clip(text, limit):
    """按字数硬裁剪，保留可读结尾。"""
    body = " ".join(str(text or "").split())
    if limit <= 0:
        return ""
    if len(body) <= limit:
        return body
    if limit <= 2:
        return body[:limit]
    return body[: limit - 2].rstrip("，、；：,. ") + "……"


def spoken_summary(text, limit=CHAT_VOICE_MAX_CHARS):
    """语音版结论：超长时优先在句末标点处收尾。"""
    body = " ".join(str(text or "").split())
    if len(body) <= limit:
        return body
    cut = body[:limit]
    for mark in "。！？；":
        index = cut.rfind(mark)
        if index >= limit // 2:
            return cut[: index + 1]
    return clip(body, limit)


def _fit(lines, limit):
    kept = [x for x in lines if x]
    while len(kept) > 1 and sum(len(x) for x in kept) > limit:
        kept.pop()
    total = sum(len(x) for x in kept)
    if total > limit:
        kept[-1] = clip(kept[-1], max(1, len(kept[-1]) - (total - limit)))
    return kept


def build_briefing(context=None):
    """组装开机简报口播稿：非空字符串数组，合计 ≤ 180 字，必含“先生”。"""
    try:
        return _build(context)
    except Exception:  # noqa: BLE001 - 台词引擎绝不能拖垮开机流程
        return [greeting(), f"今天也请多指教，{ADDRESS}。"]


def _build(context):
    data = context if isinstance(context, dict) else {}
    now = data.get("now") if isinstance(data.get("now"), datetime) else datetime.now()
    holiday = data.get("holiday") or holiday_name(now, data.get("birthday"))
    title = str(data.get("greetingTitle") or "").strip() or greeting(now)
    if ADDRESS not in title:
        title = f"{ADDRESS}，{title}"
    sky = {
        key: data.get(key)
        for key in (
            "city",
            "weatherCondition",
            "temperatureC",
            "clothingTip",
            "weatherSource",
        )
    }
    health = data.get("health")
    for compact in (False, True):
        lines = [
            title,
            date_line(now, holiday),
            weather_line(sky, compact),
            hardware_line(health, compact),
            todo_line(data.get("todoCount"), data.get("todos"), compact),
        ]
        tail = closing(now)
        if tail and not compact:
            lines.append(tail)
        if sum(len(x) for x in lines) <= BRIEFING_MAX_CHARS:
            return lines
    return _fit(
        [
            title,
            date_line(now, holiday),
            weather_line(sky, True),
            hardware_line(health, True),
            todo_line(data.get("todoCount"), data.get("todos"), True),
        ],
        BRIEFING_MAX_CHARS,
    )


def _schedule_line(title):
    body = " ".join(str(title or "").split()) or "该处理了"
    prefix, suffix = f"{ADDRESS}，", "的时间到了。"
    room = REMINDER_MAX_CHARS - len(prefix) - len(suffix)
    return prefix + body[:room] + suffix


def reminder_line(category="schedule", title=None, now=None, variant=None):
    """主动提醒台词：每条 ≤ 40 字，按天轮换模板以便复用缓存。"""
    now = now or datetime.now()
    kind = str(category or "schedule").strip() or "schedule"
    if kind == "schedule":
        return _schedule_line(title)
    templates = REMINDERS.get(kind) or REMINDERS["sedentary"]
    if isinstance(variant, int):
        index = variant % len(templates)
    else:
        index = now.toordinal() % len(templates)
    return clip(templates[index], REMINDER_MAX_CHARS)

# Stable phrases worth pinning for instant first-run speech.
GOLDEN_PHRASES = tuple(dict.fromkeys(
    list(GREETINGS.values()) + list(HOLIDAY_LINES.values()) +
    [line for group in REMINDERS.values() for line in group] + [
        '先生，我在。','好的，先生。','收到，已为您记下。',
        '今天没有待办，节奏自己把握。','本机状态正常。','先生，东辰语音通道已就绪。'
    ]
))
