import asyncio
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from core import config, cost, db
from core.main import app
from modules import reminders as rem
from modules.briefing import weather
from modules.telemetry import Health


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    db.init()


def test_schema():
    with db.connect() as con:
        assert con.execute("PRAGMA journal_mode").fetchone()[0] == "wal"
        tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master")}
        assert {
            "settings",
            "reminders",
            "tts_cache",
            "cost_ledger",
            "user_profile",
            "memories",
            "memories_fts",
            "conversations",
            "health_logs",
        } <= tables
        con.execute("INSERT INTO memories(content) VALUES ('coffee')")
    db.init()
    with db.connect() as con:
        assert (
            con.execute(
                "SELECT content FROM memories_fts WHERE memories_fts MATCH 'coffee'"
            ).fetchone()[0]
            == "coffee"
        )


def test_budget():
    now = datetime(2026, 12, 24)
    cost.record("tts", 2400, now)
    cost.record("tts", 30, now - timedelta(days=1))
    cost.record("tts", 500, now - timedelta(days=30))
    cost.record("codex", 5, now)
    cost.record("agy", 1, now)
    summary = cost.summary(now)
    assert summary["today"]["tts"] == 2400
    assert summary["month"]["tts"] == 2430
    assert summary["today"]["cli"] == 6
    assert summary["warning"]
    assert cost.allowed("tts", 600, now)
    assert not cost.allowed("tts", 601, now)
    assert not cost.allowed("codex", 1, now)


def test_weather_timeout():
    def timeout(request):
        raise httpx.ReadTimeout("offline")

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(timeout)) as client:
            return await weather(client)

    result = asyncio.run(run())
    assert result["city"] == "昆明"
    assert result["weatherCondition"] == "暂未获取"
    assert result["temperatureC"] is None


def test_rest_restart(monkeypatch):
    async def offline(self):
        self.network = (False, 0)

    monkeypatch.setattr(Health, "probe", offline)

    at = datetime.now() + timedelta(hours=1)
    url = "/api/reminders"
    with TestClient(app) as c:
        res = c.post(
            url, json={"title": "买菜", "repeat": "daily", "at": at.isoformat()}
        )
        assert res.status_code == 201
        rid = res.json()["id"]
        item = f"{url}/{rid}"
        assert c.patch(item, json={"title": "取件"}).json()["title"] == "取件"
        assert c.post(item + "/action", json={"action": "snooze"}).json()["ok"]
    with TestClient(app) as c:
        row = c.get(url).json()[0]
        assert row["title"] == "取件"
        assert (
            abs(
                (
                    datetime.fromisoformat(row["snoozeAt"]) - datetime.now()
                ).total_seconds()
                - 1800
            )
            < 5
        )
        assert app.state.engine.scheduler.get_job(rid)
        assert (
            c.post(item + "/action", json={"action": "mute_today"}).status_code == 200
        )
        assert c.get(item).json()["mutedOn"] == datetime.now().date().isoformat()
        assert c.delete(item).status_code == 204
        assert not c.get(url).json()
        assert c.get(item).status_code == 404


def test_gates(monkeypatch):

    monkeypatch.setattr(rem, "fullscreen", lambda: False)
    now = datetime(2026, 12, 24, 12)
    assert rem.quiet(now.replace(hour=23, minute=30))
    assert rem.quiet(now.replace(hour=7))
    assert not rem.quiet(now.replace(hour=8))
    assert not rem.silent("water", now)
    assert rem.silent("water", now + timedelta(minutes=44))
    assert not rem.silent("water", now + timedelta(minutes=45))
    monkeypatch.setattr(rem, "fullscreen", lambda: True)
    assert rem.silent("schedule", now)


def test_activity(monkeypatch):
    events = []

    async def collect(kind, payload):
        events.append(payload)

    engine = rem.Engine(collect)
    config.env.update(SEDENTARY_MINUTES="1", SLEEP_AT=datetime.now().strftime("%H:%M"))
    monkeypatch.setattr(rem, "fullscreen", lambda: True)
    for seconds, idle in [(0, 0), (55, 301), (60, 0), (119, 0), (120, 0)]:
        monkeypatch.setattr(rem, "monotonic", lambda value=seconds: value)
        monkeypatch.setattr(rem, "idle_seconds", lambda value=idle: value)
        asyncio.run(engine.tick())
    assert [e["category"] for e in events] == ["sleep", "sedentary"]
    assert all(e["silent"] for e in events)


def test_recurrence():
    start = datetime(2026, 12, 24, 12)
    now = start + timedelta(days=8)
    assert rem.upcoming(start, "once", now) is None
    assert rem.upcoming(start, "weekly", now) == "2027-01-07T12:00:00"
    assert rem.upcoming(start, "daily", now) == "2027-01-02T12:00:00"
