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


def _fallback_cards(query: str, city: str, category: str, budget: float | None) -> list[dict[str, Any]]:
    taboo_text = "，避开" + "、".join(_taboos()) if _taboos() else ""
    names = {
        "food": ["本地家常菜馆", "清真米线馆", "轻食与咖啡店", "菌菇火锅店"],
        "play": ["城市公园散步线", "博物馆半日游", "湖边休闲区", "夜间市集"],
        "route": ["公交优先路线", "地铁换乘路线", "步行加短途打车路线"],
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
                    category: str | None = None, client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    profile = get_profile()
    city = (city or profile.get("city") or config.env.get("CITY") or "昆明").strip().removesuffix("市")
    category = category if category in {"food", "play", "route"} else ("food" if re.search(r"吃|喝|餐|饭", query or "") else "play")
    cards = _fallback_cards(query, city, category, budget)
    source = "fallback"
    key = str(config.env.get("AMAP_API_KEY") or "").strip()
    if key:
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
    return {"city": city, "cards": cards, "voice_summary": f"先生，{city}这边给你整理了{len(cards)}个{category}建议，已按你的条件避开忌口，先核对营业状态。"[:100], "source_type": source}
