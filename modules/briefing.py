import asyncio
import math
import re
from datetime import datetime
from time import monotonic

from core import config, db
from voice.scripts import HOLIDAYS

DEFAULT_CITY = "昆明"

CITIES = {
    "北京": (39.9, 116.4),
    "上海": (31.23, 121.47),
    "广州": (23.13, 113.26),
    "深圳": (22.54, 114.06),
    "杭州": (30.27, 120.15),
    "南京": (32.06, 118.8),
    "武汉": (30.59, 114.3),
    "西安": (34.26, 108.94),
    "成都": (30.57, 104.07),
    "重庆": (29.56, 106.55),
    "天津": (39.12, 117.2),
    "苏州": (31.3, 120.58),
    "长沙": (28.23, 112.94),
    "郑州": (34.75, 113.62),
    "青岛": (36.07, 120.38),
    "厦门": (24.48, 118.09),
    "哈尔滨": (45.8, 126.53),
    "昆明": (25.04, 102.71),
}
MISSING = "暂未获取"


def condition(code):
    if code in (0, 1, 2, 3):
        return ["晴", "晴间多云", "多云", "阴"][code]
    if code in (45, 48):
        return "雾"
    if code in (71, 73, 75, 77, 85, 86):
        return "雪"
    if code >= 95:
        return "雷雨"
    return "雨"


def resolve_city():
    saved = None
    try:
        saved = db.get("city")
    except Exception:  # noqa: BLE001 - settings 表未初始化时安全回退
        saved = None
    raw = saved or config.env.get("CITY") or DEFAULT_CITY
    city = str(raw).strip().removesuffix("市")
    if city.startswith("云南") and len(city) > 2:
        city = city.removeprefix("云南")
    return city or DEFAULT_CITY


async def weather(client):
    city = resolve_city()
    try:
        lat, lon = CITIES[city]
        key, host = (
            config.env.get("QWEATHER_KEY"),
            config.env.get("QWEATHER_HOST") or "",
        )
        async with asyncio.timeout(5):
            if key and re.fullmatch(r"[\w.-]+\.qweather\.(?:com|net)", host):
                r = await client.get(
                    f"https://{host}/v7/weather/now",
                    params={"location": f"{lon},{lat}"},
                    headers={"X-QW-Api-Key": key},
                    timeout=5.0,
                )
                data = r.raise_for_status().json()["now"]
                temp, text, span, source = (
                    float(data["temp"]),
                    data["text"],
                    MISSING,
                    "QWeather",
                )
            else:
                r = await client.get(
                    "https://api.open-meteo.com/v1/forecast",
                    timeout=5.0,
                    params={
                        "latitude": lat,
                        "longitude": lon,
                        "current": "temperature_2m,weather_code",
                        "daily": "temperature_2m_max,temperature_2m_min",
                        "timezone": "auto",
                        "forecast_days": 1,
                    },
                )
                data = r.raise_for_status().json()
                current, day = data["current"], data["daily"]
                temp, text = (
                    float(current["temperature_2m"]),
                    condition(current["weather_code"]),
                )
                span = (
                    f"{day['temperature_2m_min'][0]}～{day['temperature_2m_max'][0]}℃"
                )
                source = "Open-Meteo"
            if not math.isfinite(temp) or not isinstance(text, str) or not text:
                raise ValueError
            tip = (
                "注意保暖，穿厚外套"
                if temp < 10
                else "带件外套"
                if temp < 22
                else "穿轻薄透气衣物"
            )
    except Exception:  # noqa: BLE001 - isolate transport and provider schema failures
        temp, text, span, tip, source = None, MISSING, MISSING, MISSING, None
    return {
        "city": city,
        "temperatureC": temp,
        "weatherCondition": text,
        "tempRange": span,
        "clothingTip": tip,
        "weatherSource": source,
    }


class Briefing:
    def __init__(self, health, engine):
        self.health, self.engine = health, engine
        self.expires = 0
        self.lock = asyncio.Lock()

    async def forecast(self):
        async with self.lock:
            if monotonic() >= self.expires:
                self.cached = await weather(self.health.client)
                self.expires = monotonic() + (
                    600 if self.cached["weatherSource"] else 30
                )
            return self.cached

    async def today(self):
        sky, health = await asyncio.gather(self.forecast(), self.health.read())
        top_news = []
        try:
            from modules.news_advisor import get_top_briefing_news

            async with asyncio.timeout(2.5):
                top_news = await get_top_briefing_news(limit=3)
        except Exception:  # noqa: BLE001 - news is optional for the daily briefing
            top_news = []
        now = datetime.now()
        todos = self.engine.todos(now.date())
        greeting = (
            "早上好"
            if now.hour < 11
            else "中午好"
            if now.hour < 14
            else "下午好"
            if now.hour < 18
            else "晚上好"
        )
        holiday = HOLIDAYS.get(now.strftime("%m-%d"))
        title = f"先生，{greeting}。"
        summary = (
            f"CPU 占用 {health['cpuPercent']}%，内存占用 {health['memoryPercent']}%，网络"
            + ("在线。" if health["networkOnline"] else "探测未连通。")
        )
        highlights = [summary, (top_news[0].get("title") or top_news[0].get("summary") or "资讯暂未获取")[:80] if top_news else "资讯暂未获取"]
        result = {
            **sky,
            "dateText": now.strftime("%Y年%m月%d日"),
            "weekdayText": "星期" + "一二三四五六日"[now.weekday()],
            "holiday": holiday,
            "todoCount": len(todos),
            "todos": todos,
            "greetingTitle": title,
            "highlights": highlights,
            "health": health,
        }
        if top_news:
            result["topNews"] = top_news
        try:
            from voice.lines import build_briefing

            lines = build_briefing(result.copy())
            if (
                not isinstance(lines, list)
                or not lines
                or not all(isinstance(x, str) and x.strip() for x in lines)
                or len("".join(lines)) > 180
            ):
                raise ValueError
        except Exception:  # noqa: BLE001 - optional voice plugin must not break startup
            outlook = (
                f"{sky['city'][:12]}{sky['weatherCondition'][:12]}，{sky['temperatureC']}度，{sky['clothingTip']}。"
                if sky["weatherSource"]
                else "天气暂未获取。"
            )
            lines = [
                title,
                f"今天{result['weekdayText']}，{holiday or result['dateText']}。",
                outlook,
                summary,
                f"今天还有 {len(todos)} 条待办。",
            ]
        return {**result, "spokenLines": lines}
