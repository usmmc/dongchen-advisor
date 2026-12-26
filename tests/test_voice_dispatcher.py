import asyncio

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core import config, cost, db, settings
from modules import reminders
from voice import router, tts
from voice.dispatcher import VoiceDispatcher


@pytest.fixture
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "voice.db")
    monkeypatch.setattr(config, "env", {})
    monkeypatch.setattr(tts, "CACHE_DIR", tmp_path / "voice-cache")
    db.init()
    return tmp_path


def fake_synth(monkeypatch, calls=None, delay=0):
    calls = calls if calls is not None else []

    async def synth(text, scene="chat", allow_cache=True, client=None):
        calls.append((text, scene, allow_cache, client))
        if delay:
            await asyncio.sleep(delay)
        return {
            "text": text,
            "scene": scene,
            "audio_url": f"/api/voice/audio/{text}.mp3",
            "cached": False,
            "degraded": False,
            "chars_used": len(text),
        }

    monkeypatch.setattr(tts, "synthesize", synth)
    return calls


def test_priority_preemption_and_queue(isolated, monkeypatch):
    fake_synth(monkeypatch)

    async def run():
        dispatcher = VoiceDispatcher()
        briefing = await dispatcher.dispatch("briefing", "briefing")
        cancelled_queue = await dispatcher.dispatch("greeting", "greeting")
        chat = await dispatcher.dispatch("chat", "chat")
        queued = await dispatcher.dispatch("briefing again", "briefing")
        chat_id = chat["job_id"]
        advanced = await dispatcher.complete(chat["job_id"])
        return briefing, cancelled_queue, queued, chat, chat_id, advanced, dispatcher

    briefing, cancelled_queue, queued, chat, chat_id, advanced, dispatcher = (
        asyncio.run(run())
    )
    assert briefing["status"] == "cancelled"
    assert chat["status"] == "completed"
    assert cancelled_queue["status"] == "cancelled"
    assert queued["status"] == "active"
    assert dispatcher.active_job["job_id"] == queued["job_id"]
    assert chat_id != queued["job_id"]
    assert advanced["active_job_id"] == queued["job_id"]
    assert dispatcher.stats["cancelled"] == 2


def test_multiline_prefetch_broadcasts_ready(isolated, monkeypatch):
    calls = fake_synth(monkeypatch)
    events = []

    async def broadcast(kind, payload):
        events.append((kind, payload))

    async def run():
        dispatcher = VoiceDispatcher(broadcast=broadcast, max_prefetch_concurrency=2)
        result = await dispatcher.dispatch(["一", "二", "三"], "chat")
        await asyncio.sleep(0.01)
        return result, dispatcher

    result, dispatcher = asyncio.run(run())
    assert calls[0][0] == "一"
    assert {item[0] for item in calls} == {"一", "二", "三"}
    assert all(item["status"] == "ready" for item in result["items"])
    assert sum(payload["event"] == "prefetch_ready" for _, payload in events) == 2
    assert dispatcher.stats["cache_misses"] == 3


def test_mute_and_dnd_suppression_do_not_call_tts_or_charge(isolated, monkeypatch):
    calls = fake_synth(monkeypatch)
    before = cost.summary()["today"]["tts"]

    async def run():
        dispatcher = VoiceDispatcher()
        await dispatcher.set_muted(True)
        muted = await dispatcher.dispatch("静音", "chat")
        await dispatcher.set_muted(False)
        monkeypatch.setattr(reminders, "quiet", lambda now: True)
        dnd = await dispatcher.dispatch("免打扰", "reminder", respect_dnd=True)
        return muted, dnd

    muted, dnd = asyncio.run(run())
    assert muted["suppressed"] and muted["reason"] == "muted"
    assert dnd["suppressed"] and dnd["reason"] == "dnd"
    assert calls == []
    assert cost.summary()["today"]["tts"] == before


def test_short_window_deduplication(isolated, monkeypatch):
    calls = fake_synth(monkeypatch)

    async def run():
        dispatcher = VoiceDispatcher(dedup_window_sec=3)
        first = await dispatcher.dispatch("同一句", "chat")
        second = await dispatcher.dispatch("同一句", "chat")
        return first, second, dispatcher

    first, second, dispatcher = asyncio.run(run())
    assert first["deduplicated"] is False
    assert second["deduplicated"] is True
    assert len(calls) == 1
    assert dispatcher.stats["dedup_skipped"] == 1


def test_voice_connection_endpoint_reports_latency(monkeypatch):
    app = FastAPI()
    app.include_router(router.router)

    async def synth(text, scene="chat", allow_cache=True, client=None):
        return {
            "text": text,
            "scene": scene,
            "audio_url": None,
            "cached": False,
            "degraded": True,
            "reason": "mock",
        }

    monkeypatch.setattr(tts, "synthesize", synth)
    with TestClient(app) as client:
        response = client.post("/api/voice/test", json={"text": "测试"})
    assert response.status_code == 200
    body = response.json()
    assert body["ok"] is False
    assert body["latency_ms"] >= 0
    assert body["endpoint"].startswith("https://")
    assert body["model"] == tts.model()


def test_settings_key_hot_reload_and_launchagent(isolated, monkeypatch):
    env_path = isolated / ".env"
    env_path.write_text("# keep\nOTHER=value\n", encoding="utf-8")
    monkeypatch.setattr(config, "ENV_PATH", env_path)
    config.reload_env()
    launch_path = isolated / "LaunchAgents" / "com.dongchen.advisor.plist"
    monkeypatch.setattr(settings, "MAC_LAUNCH_AGENT_PATH", launch_path)
    monkeypatch.setattr(settings.sys, "platform", "darwin")

    from core.main import app

    with TestClient(app) as client:
        initial = client.get("/api/settings").json()
        assert initial["minimax_api_key_hint"] == ""
        updated = client.patch(
            "/api/settings",
            json={
                "minimax_api_key": "secret-value-123",
                "minimax_group_id": "group-1",
                "minimax_tts_model": "speech-02-hd",
                "minimax_tts_url": "http://127.0.0.1:18765/api",
            },
        )
        assert updated.status_code == 200
        body = updated.json()
        assert body["minimax_api_key_hint"] == "secr****-123"
        assert body["minimax_group_id_hint"] == "****"
        assert "secret-value-123" not in updated.text
        assert (
            env_path.read_text(encoding="utf-8").find(
                "MINIMAX_API_KEY=secret-value-123"
            )
            >= 0
        )
        assert (
            client.patch(
                "/api/settings", json={"minimax_tts_url": "http://example.com"}
            ).status_code
            == 422
        )
        assert (
            client.patch("/api/settings", json={"autostart_enabled": True}).status_code
            == 200
        )
        assert launch_path.is_file()
        assert (
            client.patch(
                "/api/settings",
                json={"clear_minimax_api_key": True, "autostart_enabled": False},
            ).status_code
            == 200
        )
    assert not launch_path.exists()
    assert "MINIMAX_API_KEY" not in env_path.read_text(encoding="utf-8")
