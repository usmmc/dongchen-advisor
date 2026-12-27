from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

import httpx

from core import config
from memory.profile import get_profile

TIMEOUT = 5.0


def _map_url(city: str, name: str) -> str:
    return "https://surl.amap.com/?q=" + quote(f"{city} {name}")


def _taboos() -> list[str]:
    profile = get_profile()
    values = profile.get("taboos") or []
    return [str(v).strip() for v in values if str(v).strip()]


def _route_details(query: str) -> tuple[str, list[str]]:
    text = str(query or "").strip()
    stop = r"(?:怎么走|怎么去|怎么换乘|路线|行程|交通规划|的交通|交通|安排|推荐|导航|地铁|公交|自驾|打车)"
    from_match = re.search(
        r"从\s*([^，,。！？?\s]{1,24}?)\s*到\s*([^，,。！？?\s]{1,36})",
        text,
    )
    if from_match:
        origin, destination = from_match.groups()
        destination = re.split(stop, destination, maxsplit=1)[0]
        return origin.strip("从到 "), [destination.strip("从到 ")] if destination.strip("从到 ") else []

    plain_match = re.search(
        r"([一-龥A-Za-z0-9·]{1,24}?)到([一-龥A-Za-z0-9·]{1,36})",
        text,
    )
    if plain_match:
        origin, destination = plain_match.groups()
        origin = re.sub(r"^(?:帮我|请|规划|安排|推荐|路线|行程)+", "", origin)
        destination = re.split(stop, destination, maxsplit=1)[0]
        if origin and destination:
            return origin, [destination]

    visit = re.search(r"去\s*([^，,。！？?]+)", text)
    if visit:
        places = re.split(r"(?:然后到|再去|再到|和|、|以及|及)", visit.group(1))
        places = [re.split(stop, item, maxsplit=1)[0].strip("从到 去") for item in places]
        places = [item for item in places if item and item not in {"哪里", "哪儿"}]
        if places:
            return "当前位置", places[:4]
    return "当前位置", []


def _fallback_cards(query: str, city: str, category: str, budget: float | None) -> list[dict[str, Any]]:
    taboo_text = "，避开" + "、".join(_taboos()) if _taboos() else ""
    if category == "route":
        origin, destinations = _route_details(query)
        ordered = destinations or ["目的地"]
        sequence = " → ".join(ordered)
        destination = ordered[-1]
        plans = [
            (
                "公共交通顺路方案",
                f"从{origin}出发，建议按{sequence}依次游览；先在高德查询公交、地铁组合，优先选择少换乘路线，并把返程站点一并确认。",
                f"{origin} 到 {destination} 公交地铁路线",
            ),
            (
                "网约车与自驾直达方案",
                f"从{origin}直达{destination}；多站行程按{sequence}串联，出发前核对实时路况、停车点和返程上车位置。",
                f"{origin} 到 {destination} 自驾路线",
            ),
            (
                "串联步行慢游方案",
                f"从{origin}出发，按{sequence}安排步行游览；先确认相邻地点距离和开放时间，距离较远的路段改乘公交或短途打车。",
                f"{sequence} 步行路线",
            ),
        ]
        return [
            {
                "name": name,
                "category": "route",
                "reason": reason,
                "budget_hint": "公交按实际票价；打车费用以实时计价为准",
                "address_hint": f"{city}，请出发前核对站点和实时路况",
                "map_url": _map_url(city, map_query),
                "source_type": "fallback",
            }
            for name, reason, map_query in plans
        ]

    names = {
        "food": ["本地家常菜馆", "清真米线馆", "轻食与咖啡店", "菌菇火锅店"],
        "play": ["城市公园散步线", "博物馆半日游", "湖边休闲区", "夜间市集"],
    }.get(category, ["本地生活精选", "附近口碑店", "周末轻松去处"])
    cards = []
    for name in names[:4]:
        reason = f"围绕“{query or category}”整理的{city}通用建议{taboo_text}"
        cards.append({"name": name, "category": category, "reason": reason,
                      "budget_hint": f"约 {int(budget) if budget else '30-100'} 元/人",
                      "address_hint": f"{city}市区附近，出发前请核对营业状态",
                      "map_url": _map_url(city, name), "source_type": "fallback"})
    return cards


async def recommend(query: str, city: str | None = None, budget: float | None = None,
                    category: str | None = None, client: httpx.AsyncClient | None = None,
                    origin: str | None = None, destination: str | None = None) -> dict[str, Any]:
    profile = get_profile()
    city = (city or profile.get("city") or config.env.get("CITY") or "昆明").strip().removesuffix("市")
    if category not in {"food", "play", "route"}:
        if re.search(r"路线|规划|怎么走|怎么去|导航|换乘|地铁|公交|自驾|打车|交通|半日游|一日游|行程", query or ""):
            category = "route"
        else:
            category = "food" if re.search(r"吃|喝|餐|饭", query or "") else "play"
    if category == "route" and destination:
        query = f"从{origin or city}到{destination}"
    elif category == "route":
        from memory.associator import resolve_associations
        slots = resolve_associations(query, profile, []).get("inferred_slots", {})
        if slots.get("origin") and slots.get("destination"):
            query = f"从{slots['origin']}到{slots['destination']}"
    cards = _fallback_cards(query, city, category, budget)
    if category == "route" and origin and destination and origin != destination:
        for card, name, detail in zip(cards, ["高铁出行方案", "自驾直达方案", "返程与接驳安排"], [
            f"从{origin}前往{destination}，优先核对高铁车次、出发站和到达站；时刻及票价以铁路官方实时信息为准。",
            f"从{origin}自驾前往{destination}，出发前核对实时路况、通行费和停车条件。",
            f"从{origin}前往{destination}时同步安排车站接驳与返程，预留进站时间，避免末班车衔接失败。",
        ], strict=True):
            card.update(name=name, reason=detail, budget_hint="费用以实时查询为准", map_url=_map_url(origin, f"到{destination} {name}"))
    source = "fallback"
    key = str(config.env.get("AMAP_API_KEY") or "").strip()
    if key and category != "route":
        own_client = client is None
        try:
            if own_client:
                client = httpx.AsyncClient(timeout=TIMEOUT)
            response = await client.get("https://restapi.amap.com/v3/place/text",
                                        params={"key": key, "keywords": query or category, "city": city, "offset": 4},
                                        timeout=TIMEOUT)
            pois = response.raise_for_status().json().get("pois") or []
            if pois:
                cards = [{"name": p.get("name") or "未命名地点", "category": category,
                          "reason": f"高德检索结果，适合{query or category}",
                          "budget_hint": f"约 {int(budget) if budget else '待现场确认'} 元/人",
                          "address_hint": p.get("address") or f"{city}市区", "map_url": _map_url(city, p.get("name", "")),
                          "source_type": "amap"} for p in pois[:5]]
                source = "amap"
        except (httpx.HTTPError, KeyError, TypeError, ValueError):
            source = "fallback"
        finally:
            if own_client:
                await client.aclose()
    label = "路线" if category == "route" else category
    summary = (
        f"先生，{city}这边给你整理了{len(cards)}个路线方案，按出发点和目的地安排顺序，出发前核对实时交通。"
        if category == "route"
        else f"先生，{city}这边给你整理了{len(cards)}个{label}建议，已按你的条件避开忌口，先核对营业状态。"
    )
    return {"city": city, "cards": cards, "voice_summary": summary[:100], "source_type": source}
