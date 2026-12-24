import asyncio

import httpx
from fastapi.testclient import TestClient

from core import config, db
from core.main import app
from modules.life_advisor import recommend
from modules.shopping_advisor import advise


def test_fallback_life_and_taboos(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    db.init()
    with db.connect() as con:
        con.execute("INSERT INTO user_profile(key,value) VALUES('taboos','[\"香菜\"]')")
    result = asyncio.run(recommend("今晚吃什么", city="昆明", category="food"))
    assert len(result["cards"]) >= 3
    assert result["cards"][0]["source_type"] == "fallback"
    assert "香菜" in result["cards"][0]["reason"]
    assert len(result["voice_summary"]) <= 100


def test_shopping_links_and_api(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    db.init()
    result = advise("无线静音鼠标", 300, "goods")
    assert len(result["cards"]) == 3
    assert all(link["url"].startswith("https://") for link in result["cards"][0]["search_links"])
    assert "实时价格" in result["disclaimer"]


def test_life_timeout_falls_back(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {"AMAP_API_KEY": "key"})
    db.init()

    def timeout(request):
        raise httpx.ReadTimeout("offline")

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(timeout)) as client:
            return await recommend("晚餐", client=client)

    result = asyncio.run(run())
    assert result["source_type"] == "fallback"


def test_routes_exist(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    db.init()
    with TestClient(app) as client:
        assert client.post("/api/modules/shopping/advise", json={"query": "鼠标"}).status_code == 200
        assert client.get("/api/modules/news/subscriptions").status_code == 200
        assert client.get("/api/modules/health/summary").status_code == 200
