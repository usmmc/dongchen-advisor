import asyncio
import json

import httpx
import pytest
from fastapi.testclient import TestClient

from core import config, cost, db
from memory import store
from memory.history import get_recent_context, save_conversation
from voice import chat, tts
from voice.memory_extractor import extract_and_store
from voice.persona import ADDRESS, CHAT_VOICE_MAX_CHARS, DONGCHEN_SYSTEM_PROMPT

SESSION = "test-session"
FORBIDDEN = ("#", "*", "`", "_", "~", ">", "|", "[", "]", "<", "http")


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {"MINIMAX_API_KEY": "test-key"})
    monkeypatch.setattr(tts, "CACHE_DIR", tmp_path / "voice_cache")
    db.init()


def llm_body(reply_text=None, voice_text=None, tokens=120, raw=None):
    content = raw if raw is not None else json.dumps(
        {"reply_text": reply_text, "voice_text": voice_text}, ensure_ascii=False
    )
    return {
        "choices": [{"message": {"role": "assistant", "content": content}}],
        "usage": {"total_tokens": tokens},
        "base_resp": {"status_code": 0, "status_msg": ""},
    }


def run(message, handler, session=SESSION, need_voice=False):
    async def go():
        transport = httpx.MockTransport(handler)
        async with httpx.AsyncClient(transport=transport) as http:
            return await chat.reply(message, session, need_voice, client=http)

    return asyncio.run(go())


def test_memory_context_injected():
    store.create_memory({"category": "taboo", "content": "不吃香菜", "importance": 5})
    save_conversation(SESSION, "user", "我今天有点累")
    save_conversation(SESSION, "assistant", "先生，早点休息。")
    seen = {}

    def handler(request):
        seen["body"] = json.loads(request.content)
        seen["auth"] = request.headers["authorization"]
        return httpx.Response(
            200,
            json=llm_body("先生，下午茶可以试试无糖酸奶。", "先生，下午茶试试无糖酸奶。"),
        )

    result = run("下午茶推荐什么", handler)
    messages = seen["body"]["messages"]
    assert seen["auth"] == "Bearer test-key"
    assert messages[0]["role"] == "system"
    assert DONGCHEN_SYSTEM_PROMPT in messages[0]["content"]
    assert "不吃香菜" in messages[0]["content"]
    assert [m["content"] for m in messages[1:]] == [
        "我今天有点累",
        "先生，早点休息。",
        "下午茶推荐什么",
    ]
    assert result["degraded"] is False
    assert result["reply_text"].startswith(ADDRESS)
    assert result["voice_text"] == "先生，下午茶试试无糖酸奶。"
    assert result["intent"] == "food"
    assert result["new_memories"] == []
    assert result["cards"] == [] and result["pending_confirmation"] is None
    assert cost.summary()["today"]["chat"] == 120
    rows = get_recent_context(SESSION, 10)
    assert [row["role"] for row in rows] == ["user", "assistant", "user", "assistant"]
    assert rows[-1]["voice_summary"] == result["voice_text"]


def test_voice_text_cleaning():
    long_voice = (
        "## 结论\n- **先生**，下午茶建议：http://example.com/a  "
        + "无糖酸奶配坚果，" * 30
    )

    def handler(request):
        return httpx.Response(200, json=llm_body("# 下午茶建议\n- 无糖酸奶\n- 坚果", long_voice))

    result = run("下午茶吃什么", handler)
    voice = result["voice_text"]
    assert len(voice) <= CHAT_VOICE_MAX_CHARS
    for bad in FORBIDDEN:
        assert bad not in voice
    assert ADDRESS in voice
    assert result["reply_text"].startswith(ADDRESS)


def test_plain_text_output():
    def handler(request):
        return httpx.Response(
            200,
            json=llm_body(raw="先生，我在。今天天气不错，适合出门走走。"),
        )

    result = run("你好", handler)
    assert result["reply_text"] == "先生，我在。今天天气不错，适合出门走走。"
    assert result["voice_text"] == result["reply_text"]


def test_auto_memory_extract_and_dedup():
    def handler(request):
        return httpx.Response(200, json=llm_body("先生，记下了。", "先生，记下了。"))

    first = run("我最近戒糖、不吃辣", handler)
    assert [item["content"] for item in first["new_memories"]] == ["戒糖", "不吃辣"]
    assert {item["category"] for item in first["new_memories"]} == {"taboo"}
    assert all(item["source"] == "auto" for item in first["new_memories"])

    second = run("我最近戒糖、不吃辣", handler)
    assert second["new_memories"] == []
    assert len(store.list_memories()) == 2

    third = run("你还记得我不吃香菜吗", handler)
    assert third["new_memories"] == []
    assert len(store.list_memories()) == 2


def test_extractor_rules():
    assert [m["content"] for m in extract_and_store("我平时喜欢喝美式")] == ["喜欢喝美式"]
    assert extract_and_store("我不喜欢喝美式") == []
    assert [m["content"] for m in extract_and_store("我住在杭州")] == ["住在杭州"]
    assert [m["category"] for m in extract_and_store("下周五是我妈生日")] == ["date"]
    assert extract_and_store("如果我不吃辣呢") == []
    assert extract_and_store("今天天气不错") == []


def test_timeout_degrade():
    calls = []

    def handler(request):
        calls.append(request)
        raise httpx.ReadTimeout("timeout")

    store.create_memory({"category": "preference", "content": "喜欢喝美式"})
    result = run("下午茶推荐什么", handler)
    assert len(calls) == 1
    assert result["degraded"] is True
    assert "超时" in result["reason"]
    assert result["reply_text"].startswith(ADDRESS)
    assert "喜欢喝美式" in result["reply_text"]
    assert len(result["voice_text"]) <= CHAT_VOICE_MAX_CHARS
    assert cost.summary()["today"]["chat"] == 0
    assert get_recent_context(SESSION, 10)[-1]["role"] == "assistant"


def test_no_key_degrade(monkeypatch):
    monkeypatch.setattr(config, "env", {})
    calls = []

    def handler(request):
        calls.append(request)
        return httpx.Response(200, json=llm_body("先生，好的。", "先生，好的。"))

    result = run("你好", handler)
    assert calls == []
    assert result["degraded"] is True
    assert "MINIMAX_API_KEY" in result["reason"]
    assert result["model"] is None
    assert result["reply_text"].startswith(ADDRESS)


def test_service_error_degrade():
    def handler(request):
        return httpx.Response(
            200, json={"base_resp": {"status_code": 1004, "status_msg": "rate limit"}}
        )

    result = run("你好", handler)
    assert result["degraded"] is True
    assert result["reason"]
    assert ADDRESS in result["reply_text"]


def test_voice_synthesis(monkeypatch):
    seen = {}

    async def fake_synthesize(text, scene="chat", allow_cache=True, client=None):
        seen["text"] = text
        seen["scene"] = scene
        return {
            "audio_url": "/api/voice/audio/" + "0" * 64 + ".mp3",
            "engine": "minimax",
            "cached": False,
            "chars_used": len(text),
            "degraded": False,
            "fallback_text_only": False,
            "reason": None,
        }

    monkeypatch.setattr(tts, "synthesize", fake_synthesize)

    def handler(request):
        return httpx.Response(200, json=llm_body("先生，好的。", "先生，好的。"))

    result = run("你好", handler, need_voice=True)
    assert seen == {"text": "先生，好的。", "scene": "chat"}
    assert result["audio_url"].endswith(".mp3")
    assert result["voice"]["engine"] == "minimax"


def test_intent_hook():
    assert chat.detect_intent("1分钟后提醒我喝水") == "reminder"
    assert chat.detect_intent("汇报今日简报") == "briefing"
    assert chat.detect_intent("今晚吃什么") == "food"
    assert chat.detect_intent("看看资讯") == "news"
    assert chat.detect_intent("喝水打卡") == "health"
    assert chat.detect_intent("帮我写个脚本") == "task"
    assert chat.detect_intent("今天有点累") == "chat"


def test_cost_ledger_keeps_cli():
    cost.record("codex", 2)
    cost.record("chat", 100)
    summary = cost.summary()
    assert summary["today"]["cli"] == 2
    assert summary["today"]["chat"] == 100


def test_endpoint(monkeypatch):
    from core import main

    paths = {getattr(route, "path", "") for route in main.app.routes}
    assert "/api/chat" in paths

    async def fake_reply(message, session_id="default", need_voice=True):
        return {
            "reply_text": "先生，收到。",
            "voice_text": "先生，收到。",
            "audio_url": None,
            "new_memories": [],
            "cards": [],
            "pending_confirmation": None,
        }

    monkeypatch.setattr(main, "chat_reply", fake_reply)
    client = TestClient(main.app)
    body = client.post(
        "/api/chat", json={"message": "你好", "session_id": "s", "need_voice": False}
    ).json()
    assert body["reply_text"] == "先生，收到。"
    assert client.post("/api/chat", json={"message": "   "}).status_code == 422
