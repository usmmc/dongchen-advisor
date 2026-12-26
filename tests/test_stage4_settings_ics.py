import asyncio
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from core import config, cost, db
from core.main import app
from modules import briefing, life_advisor, task_router


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "stage4.db")
    monkeypatch.setattr(config, "env", {})
    task_router.TASKS.clear()
    db.init()


def test_settings_defaults_patch_validation_and_live_effects(monkeypatch):
    with TestClient(app) as client:
        defaults = client.get("/api/settings").json()
        assert defaults["nickname"] == "先生"
        assert defaults["city"] == "昆明"
        assert defaults["cooldown_minutes"] == 45
        patched = client.patch(
            "/api/settings",
            json={
                "city": "北京",
                "nickname": "东辰",
                "tts_daily_limit": 12,
                "dnd_start": "22:15",
                "sysadmin_allowed_apps": ["code"],
            },
        )
        assert patched.status_code == 200
        assert patched.json()["city"] == "北京"
        assert patched.json()["nickname"] == "东辰"
        assert briefing.resolve_city() == "北京"
        assert client.get("/api/modules/sysadmin/apps").json()["allowed"] == ["code"]
        assert client.patch("/api/settings", json={"dnd_start": "25:00"}).status_code == 422
        assert client.patch("/api/settings", json={"tts_speed": 1.2}).status_code == 422
        assert client.patch("/api/settings", json={"codex_daily_limit": -1}).status_code == 422
        assert client.patch("/api/settings", json={"sysadmin_allowed_apps": ["unknown"]}).status_code == 422
    assert config.number("TTS_DAILY_LIMIT", 3000) == 12
    cost.record("tts", 12)
    assert not cost.allowed("tts", 1)


def test_import_ics_once_repeats_past_and_invalid():
    future = (datetime.now() + timedelta(days=2)).strftime("%Y%m%dT120000")
    old = (datetime.now() - timedelta(days=2)).strftime("%Y%m%dT120000")
    text = f"""BEGIN:VCALENDAR
BEGIN:VEVENT
SUMMARY:一次提醒
DTSTART:{future}
END:VEVENT
BEGIN:VEVENT
SUMMARY:每日提醒
DTSTART:{future}
RRULE:FREQ=DAILY
END:VEVENT
BEGIN:VEVENT
SUMMARY:每周提醒
DTSTART:{future}
RRULE:FREQ=WEEKLY
END:VEVENT
BEGIN:VEVENT
SUMMARY:过去提醒
DTSTART:{old}
END:VEVENT
END:VCALENDAR"""
    with TestClient(app) as client:
        response = client.post("/api/reminders/import-ics", json={"ics_text": text})
        assert response.status_code == 201
        assert (response.json()["imported"], response.json()["skipped"]) == (3, 1)
        assert {x["repeat"] for x in response.json()["reminders"]} == {"once", "daily", "weekly"}
        assert client.post("/api/reminders/import-ics", json={"ics_text": ""}).status_code == 422
        assert client.post("/api/reminders/import-ics", json={"ics_text": "BEGIN:VCALENDAR"}).status_code == 422


def test_task_history_survives_memory_clear():
    created = task_router.create(task_router.TaskRequest(task="实现跨多个文件的复杂自动化工作流"))
    task_id = created["pending_task"]["id"]
    task_router.TASKS.clear()
    assert task_router.list_tasks()[0]["id"] == task_id


def test_life_advisor_creates_client_when_key_configured(monkeypatch):
    class Response:
        def raise_for_status(self):
            return self

        def json(self):
            return {"pois": [{"name": "测试地点", "address": "市中心"}]}

    class Client:
        closed = False

        def __init__(self, timeout):
            assert timeout == life_advisor.TIMEOUT

        async def get(self, *args, **kwargs):
            return Response()

        async def aclose(self):
            self.closed = True

    monkeypatch.setattr(config, "env", {"AMAP_API_KEY": "test"})
    monkeypatch.setattr(life_advisor.httpx, "AsyncClient", Client)
    result = asyncio.run(life_advisor.recommend("吃饭"))
    assert result["source_type"] == "amap"
    assert result["cards"][0]["name"] == "测试地点"


def test_briefing_uses_cached_top_news(monkeypatch):
    async def fake_news(limit=3):
        return [{"title": "缓存头条", "summary": "摘要", "url": "https://example.test"}]

    monkeypatch.setattr("modules.news_advisor.get_top_briefing_news", fake_news)

    class Health:
        client = None

        async def read(self):
            return {"cpuPercent": 1, "memoryPercent": 2, "networkOnline": True}

    class Engine:
        def todos(self, day):
            return []

    result = asyncio.run(briefing.Briefing(Health(), Engine()).today())
    assert result["highlights"][1] == "缓存头条"
    assert result["topNews"][0]["title"] == "缓存头条"
