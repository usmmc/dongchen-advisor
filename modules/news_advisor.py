from __future__ import annotations

import asyncio
import json
import xml.etree.ElementTree as ET
from datetime import UTC, datetime
from typing import Any

import httpx

from core import db

TIMEOUT = 5.0
DEFAULTS = [
    ("news", "36氪", "https://36kr.com/feed", "科技,创业"),
    ("news", "少数派", "https://sspai.com/feed", "数码,效率"),
]


def _ensure_defaults() -> None:
    with db.connect() as con:
        if con.execute("SELECT COUNT(*) FROM news_subscriptions").fetchone()[0] == 0:
            con.executemany("INSERT INTO news_subscriptions(topic_type,name,source_url,keywords,enabled) VALUES(?,?,?,?,1)", DEFAULTS)


def subscriptions() -> list[dict[str, Any]]:
    _ensure_defaults()
    with db.connect() as con:
        return [{**dict(row), "enabled": bool(row["enabled"]), "keywords": [x for x in str(row["keywords"] or "").split(",") if x]} for row in con.execute("SELECT * FROM news_subscriptions ORDER BY id")]


def add_subscription(data: dict[str, Any]) -> dict[str, Any]:
    topic = str(data.get("topic_type", "news"))
    if topic not in {"news", "sports", "market"}:
        raise ValueError("topic_type must be news, sports or market")
    with db.connect() as con:
        cur = con.execute("INSERT INTO news_subscriptions(topic_type,name,source_url,keywords,enabled) VALUES(?,?,?,?,?)", (topic, str(data["name"]), str(data["source_url"]), ",".join(data.get("keywords", [])) if isinstance(data.get("keywords"), list) else str(data.get("keywords", "")), int(bool(data.get("enabled", True)))))
        row = con.execute("SELECT * FROM news_subscriptions WHERE id=?", (cur.lastrowid,)).fetchone()
    return {**dict(row), "enabled": bool(row["enabled"]), "keywords": [x for x in str(row["keywords"] or "").split(",") if x]}


def _parse(xml: str, source: str) -> list[dict[str, Any]]:
    root = ET.fromstring(xml)
    result = []
    for item in root.findall(".//item")[:20]:
        title = (item.findtext("title") or "").strip(); url = (item.findtext("link") or "").strip()
        if title and url:
            result.append({"title": title, "summary": (item.findtext("description") or "").strip()[:240], "published_at": (item.findtext("pubDate") or "").strip() or None, "url": url, "source": source})
    return result


async def feed(refresh: bool = False, client: httpx.AsyncClient | None = None) -> dict[str, Any]:
    _ensure_defaults()
    now = datetime.now(UTC)
    with db.connect() as con:
        cached = con.execute("SELECT payload,fetched_at,stale FROM news_cache ORDER BY id DESC LIMIT 1").fetchone()
    if cached and not refresh:
        age = (now - datetime.fromisoformat(cached["fetched_at"])).total_seconds()
        if age < 600:
            return {"items": json.loads(cached["payload"]), "stale": bool(cached["stale"]), "cached_at": cached["fetched_at"]}
    own = client is None
    if own: client = httpx.AsyncClient(timeout=TIMEOUT)
    try:
        subs = [s for s in subscriptions() if s["enabled"]]
        async def fetch_one(sub):
            try:
                r = await client.get(sub["source_url"], timeout=TIMEOUT)
                return _parse(r.text, sub["name"])
            except (httpx.HTTPError, ET.ParseError, KeyError, TypeError, ValueError):
                return []
        groups = await asyncio.gather(*(fetch_one(s) for s in subs))
        items = [item for group in groups for item in group]
    finally:
        if own: await client.aclose()
    if items:
        with db.connect() as con:
            con.execute("INSERT INTO news_cache(fetched_at,payload,stale) VALUES(?,?,0)", (now.isoformat(), json.dumps(items, ensure_ascii=False)))
        return {"items": items, "stale": False, "cached_at": now.isoformat()}
    if cached:
        return {"items": json.loads(cached["payload"]), "stale": True, "cached_at": cached["fetched_at"]}
    return {"items": [], "stale": True, "cached_at": None}


async def get_top_briefing_news(limit: int = 3) -> list[dict[str, Any]]:
    return (await feed())['items'][:limit]
