import asyncio
import json
from datetime import datetime

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core import config, cost, db
from modules import reminders as rem
from modules import telemetry
from voice import asr, router, scripts, tts
from voice.lines import build_briefing
from voice.persona import ADDRESS, DONGCHEN_SYSTEM_PROMPT, NAME, PITCH, SPEED, VOICE_ID

AUDIO = b"ID3-fake-mp3-bytes"
TEXT = "先生，晚上好。"
CONTEXT = {
    "city": "北京",
    "temperatureC": -1.6,
    "weatherCondition": "多云",
    "tempRange": "-4.3～1.0℃",
    "clothingTip": "注意保暖，穿厚外套",
    "weatherSource": "Open-Meteo",
    "dateText": "2026年12月24日",
    "weekdayText": "星期四",
    "holiday": "平安夜",
    "todoCount": 1,
    "todos": [{"id": "a", "time": "20:00", "title": "取件", "done": False}],
    "greetingTitle": TEXT,
    "highlights": [],
    "health": {
        "cpuPercent": 12.5,
        "memoryPercent": 71.8,
        "networkOnline": True,
        "diskFreeGb": 9.02,
    },
}


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    monkeypatch.setattr(tts, "CACHE_DIR", tmp_path / "voice_cache")
    asr.reset()
    db.init()


async def no_local(text, key):
    return None


def client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def check(lines):
    assert isinstance(lines, list) and lines
    assert all(isinstance(x, str) and x.strip() for x in lines)
    assert ADDRESS in "".join(lines)
    assert len("".join(lines)) <= 180


def test_persona_locked():
    assert (NAME, ADDRESS, VOICE_ID, SPEED, PITCH) == (
        "东辰",
        "先生",
        "male-qn-jingying",
        1.0,
        0,
    )
    assert ADDRESS in DONGCHEN_SYSTEM_PROMPT


def test_greeting_periods():
    for hour in range(24):
        assert scripts.greeting(datetime(2026, 12, 24, hour)).startswith(ADDRESS)


def test_holidays():
    assert scripts.holiday_name(datetime(2026, 12, 24)) == "平安夜"
    assert scripts.holiday_name(datetime(2026, 2, 17)) == "春节"
    assert scripts.holiday_name(datetime(2026, 1, 1)) == "元旦"
    assert scripts.holiday_name(datetime(2026, 5, 20), "05-20") == "生日"
    assert scripts.holiday_name(datetime(2026, 5, 21)) is None
    for line in scripts.HOLIDAY_LINES.values():
        assert ADDRESS in line


def test_briefing_lines():
    for hour in range(24):
        check(build_briefing({**CONTEXT, "now": datetime(2026, 12, 24, hour)}))
    check(build_briefing(CONTEXT))
    assert "暂未获取" in "".join(
        build_briefing(
            {
                **CONTEXT,
                "weatherSource": None,
                "temperatureC": None,
                "weatherCondition": "暂未获取",
            }
        )
    )
    assert "没有待办" in "".join(build_briefing({**CONTEXT, "todoCount": 0, "todos": []}))
    check(
        build_briefing(
            {
                **CONTEXT,
                "city": "乌鲁木齐市乌鲁木齐市乌鲁木齐市",
                "clothingTip": "注意保暖，穿厚外套，注意保暖，穿厚外套",
                "todoCount": 12,
                "todos": [{"id": "a", "time": "20:00", "title": "取" * 80}],
            }
        )
    )
    check(build_briefing(None))
    check(build_briefing({"health": "异常"}))
    assert build_briefing is scripts.build_briefing


def test_reminder_lines():
    for category in ("sedentary", "water", "sleep"):
        for variant in range(3):
            line = scripts.reminder_line(category, variant=variant)
            assert line.startswith(ADDRESS) and len(line) <= 40
    assert scripts.reminder_line("schedule", "取件") == "先生，取件的时间到了。"
    for title in ("取件", "很长" * 40):
        line = scripts.reminder_line("schedule", title)
        assert line.startswith(ADDRESS) and len(line) <= 40
        assert line.endswith("的时间到了。")
    assert len(scripts.spoken_summary("结论" * 200)) <= 120
    assert rem.message("sleep", "sleep", rem.BUILTINS["sleep"]).startswith(ADDRESS)
    assert len(rem.message("abc", "schedule", "取件")) <= 40


def test_tts_cache_hit(monkeypatch):
    monkeypatch.setattr(config, "env", {"MINIMAX_API_KEY": "test-key"})
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(
            200,
            json={
                "data": {"audio": AUDIO.hex(), "status": 2},
                "base_resp": {"status_code": 0, "status_msg": "success"},
            },
        )

    async def run():
        async with client(handler) as http:
            first = await tts.synthesize(TEXT, "greeting", client=http)
            second = await tts.synthesize(TEXT, "greeting", client=http)
            third = await tts.synthesize(TEXT, "greeting", allow_cache=False, client=http)
        return first, second, third

    first, second, third = asyncio.run(run())
    assert len(calls) == 2  # 第二次命中缓存，零 HTTP；第三次显式禁用缓存
    body = json.loads(calls[0].content)
    assert body["voice_setting"] == {
        "voice_id": VOICE_ID,
        "speed": 1.0,
        "vol": 1.0,
        "pitch": 0,
    }
    assert calls[0].headers["authorization"] == "Bearer test-key"
    assert first["cached"] is False and first["chars_used"] == len(TEXT)
    assert first["degraded"] is False and first["audio_url"].endswith(".mp3")
    assert second["cached"] is True and second["chars_used"] == 0
    assert second["audio_url"] == first["audio_url"]
    assert third["cached"] is False
    assert tts.audio_path(first["audio_url"].rsplit("/", 1)[1]).read_bytes() == AUDIO
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM tts_cache").fetchone()[0] == 1
    assert cost.summary()["today"]["tts"] == 2 * len(TEXT)


def test_tts_degrade_paths(monkeypatch):
    monkeypatch.setattr(tts, "_local", no_local)
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json={"base_resp": {"status_code": 1004}})

    def timeout(request):
        calls.append(request)
        raise httpx.ReadTimeout("timeout")

    async def run(transport):
        async with client(transport) as http:
            return await tts.synthesize(TEXT, "greeting", client=http)

    monkeypatch.setattr(config, "env", {"MINIMAX_API_KEY": "test-key"})
    error = asyncio.run(run(handler))
    assert len(calls) == 1 and error["degraded"] and "1004" in error["reason"]
    slow = asyncio.run(run(timeout))
    assert len(calls) == 2 and slow["degraded"] and "ReadTimeout" in slow["reason"]

    cost.record("tts", 3000)
    over = asyncio.run(run(handler))
    assert len(calls) == 2 and over["degraded"] and over["fallback_text_only"]
    assert over["audio_url"] is None and over["chars_used"] == 0
    assert "额度" in over["reason"]

    monkeypatch.setattr(config, "env", {})
    nokey = asyncio.run(run(handler))
    assert len(calls) == 2 and nokey["degraded"]
    assert "MINIMAX_API_KEY" in nokey["reason"]
    assert cost.summary()["today"]["tts"] == 3000  # 降级路径零计费


def test_scene_clip():
    long_text = "先生，" + "结论" * 200
    result = asyncio.run(tts.synthesize(long_text, "reminder"))
    assert len(result["text"]) <= 40 and result["clipped"] is True
    assert result["degraded"] is True


def test_router(monkeypatch):
    import sys

    monkeypatch.setattr(tts, "_local", no_local)
    monkeypatch.setitem(sys.modules, "faster_whisper", None)
    app = FastAPI()
    app.include_router(router.router)
    with TestClient(app) as c:
        body = c.post("/api/voice/tts", json={"text": TEXT}).json()
        assert body["degraded"] and body["fallback_text_only"]
        assert body["text"] == TEXT and body["audio_url"] is None
        assert c.post("/api/voice/tts", json={"text": "   "}).status_code == 422
        assert c.get("/api/voice/audio/evil.mp3").status_code == 404
        assert c.get("/api/voice/audio/..%2F..%2Fetc%2Fpasswd").status_code == 404
        assert c.get("/api/voice/audio/" + "0" * 64 + ".mp3").status_code == 404
        status = c.get("/api/voice/status").json()
        assert status["voiceId"] == VOICE_ID and status["ttsReady"] is False
        res = c.post(
            "/api/voice/asr", content=b"fake", headers={"content-type": "audio/webm"}
        )
        assert res.status_code == 503 and res.json()["code"] == "asr_unavailable"
        assert "faster-whisper" in res.json()["hint"]
        assert c.post("/api/voice/asr", content=b"").status_code == 400
        if router.MULTIPART:
            files = {"audio": ("a.webm", b"fake", "audio/webm")}
            res = c.post("/api/voice/asr", files=files)
            assert res.status_code == 503 and res.json()["code"] == "asr_unavailable"


def test_main_mounted():
    from core.main import app

    paths = {getattr(route, "path", "") for route in app.routes}
    assert {"/api/voice/tts", "/api/voice/asr", "/api/voice/status"} <= paths
    assert any(path.startswith("/api/voice/audio/") for path in paths)


def test_health_voice_state(monkeypatch):
    async def offline(self):
        self.network = (False, 0)

    monkeypatch.setattr(telemetry.Health, "probe", offline)
    health = telemetry.Health(None)
    monkeypatch.setattr(config, "env", {"MINIMAX_API_KEY": "k"})
    result = asyncio.run(health.read())
    assert result["voiceServiceReady"] is True
    assert VOICE_ID in result["voiceEngineLabel"]
    assert next(c for c in result["checks"] if c["id"] == "voice")["status"] == "ok"
    monkeypatch.setattr(config, "env", {})
    result = asyncio.run(health.read())
    assert result["voiceServiceReady"] is False
    assert "字幕" in result["voiceEngineLabel"]
