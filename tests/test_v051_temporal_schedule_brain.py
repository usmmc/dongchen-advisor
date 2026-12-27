from __future__ import annotations

import asyncio
import json
from datetime import datetime

import httpx
import pytest

from core import config, db
from memory import model_router
from memory.data_curator import discover_and_repair
from memory.neuro_engine import ingest_fact, ingest_message_sync, save_structured_events
from memory.schedule_hub import get_unified_schedule
from memory.temporal_parser import (
    extract_atomic_schedule_events,
    is_query_or_question,
    resolve_target_dates,
)
from voice import chat, tts


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "v051.db")
    monkeypatch.setattr(config, "env", {"MINIMAX_API_KEY": "test-key"})
    monkeypatch.setattr(tts, "CACHE_DIR", tmp_path / "voice")
    db.init()


def tomorrow():
    return "2026-12-28"


def _events():
    ref = datetime(2026, 12, 27, 15, 40)
    first = extract_atomic_schedule_events("你记一下，我明天校团委要来检查工作，中午一点半", ref)
    second = extract_atomic_schedule_events(
        "我明天晚上七点还要去参加聚会，早上还有一节早八课，而且下午还要去打球", ref
    )
    return sorted(first + second, key=lambda row: (row["event_date"], row["sort_minutes"]))


def test_temporal_parser_multislot_question_guard_and_holidays():
    ref = datetime(2026, 12, 27, 15, 40)
    assert resolve_target_dates("明天", ref)[0]["date"] == "2026-12-28"
    assert resolve_target_dates("下周一", ref)[0]["date"] == "2026-12-28"
    assert resolve_target_dates("放假", ref)[0]["date"] == "2027-01-01"
    assert extract_atomic_schedule_events("明天晚上看电影", ref)[0]["time_label"] == "19:30"
    assert all(is_query_or_question(q) for q in ("明天要干啥", "明天日程", "后天有啥安排"))
    assert not is_query_or_question("你记一下，我明天中午一点半校团委检查")
    parsed = _events()
    assert [item["time_label"] for item in parsed] == ["08:00", "13:30", "15:00", "19:00"]
    assert [item["title"] for item in parsed] == ["早八课", "校团委检查工作", "打球", "参加聚会"]
    assert {item["event_date"] for item in parsed} == {"2026-12-28"}


def test_ingestion_saves_atomic_events_and_never_saves_queries():
    saved = ingest_message_sync("你记一下，我明天校团委要来检查工作，中午一点半")
    saved += ingest_message_sync(
        "我明天晚上七点还要去参加聚会，早上还有一节早八课，而且下午还要去打球"
    )
    assert [item["time_label"] for item in sorted(saved, key=lambda x: x["sort_minutes"])] == [
        "08:00", "13:30", "15:00", "19:00"
    ]
    for question in ("明天要干啥", "明天的日程", "后天有啥安排"):
        assert ingest_message_sync(question) == []
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM memories").fetchone()[0] == 4
        assert con.execute("SELECT count(*) FROM prospective_triggers").fetchone()[0] == 4


def test_unified_schedule_merges_reminders_and_memory_events():
    events = _events()
    saved = save_structured_events(events)
    assert save_structured_events(events) == []
    day = tomorrow()
    with db.connect() as con:
        con.execute(
            "INSERT INTO reminders(id,title,category,repeat,at,enabled,nextAt,snoozeAt) "
            "VALUES(?,?,?,?,?,?,?,?)",
            ("r1", "交材料", "schedule", "once", f"{day}T10:00:00", 1, f"{day}T10:00:00", None),
        )
    schedule = get_unified_schedule("明天", ref_dt=datetime(2026, 12, 27, 15, 40))
    assert [item["time"] for item in schedule["items"]] == [
        "08:00", "10:00", "13:30", "15:00", "19:00"
    ]
    assert schedule["counts"]["total"] == 5
    assert len(saved) == 4


def test_embedding_bytes_never_leak_into_context_or_chat_json():
    ingest_fact("2026-12-28 08:00（早上）早八课", "event", ["date:2026-12-28", "日程"])
    with db.connect() as con:
        row = con.execute("SELECT id,content FROM mem_neurons WHERE state='ACTIVE'").fetchone()
        blob = model_router.pack_vector(model_router.local_vector(row["content"]))
        con.execute("UPDATE mem_neurons SET embedding=? WHERE id=?", (blob, row["id"]))
    context = __import__("memory.context", fromlist=["build_memory_context"]).build_memory_context("你好", "s")
    messages = chat.build_messages("你好", context)
    json.dumps(messages, ensure_ascii=False)
    seen = {}

    def handler(request):
        seen["payload"] = json.loads(request.content)
        return httpx.Response(200, json={
            "choices": [{"message": {"role": "assistant", "content": '{"reply_text":"先生，我在。","voice_text":"先生，我在。"}'}}],
            "usage": {"total_tokens": 2}, "base_resp": {"status_code": 0},
        })

    async def run_chat():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await chat.reply("你好", "bytes", False, client)

    result = asyncio.run(run_chat())
    assert seen["payload"]["messages"]
    assert result["degraded"] is False


def test_degraded_history_is_filtered_from_messages():
    context = {"recent_history": [
        {"role": "user", "content": "之前的问题"},
        {"role": "assistant", "content": "先生，对话大脑这会儿连不上（旧错误）"},
    ]}
    serialized = json.dumps(chat.build_messages("现在呢", context), ensure_ascii=False)
    assert "旧错误" not in serialized
    assert "之前的问题" in serialized


def test_offline_schedule_fallback_lists_all_events_in_order(monkeypatch):
    save_structured_events(_events())
    monkeypatch.setattr(config, "env", {})

    async def go():
        return await chat.reply("明天要干啥", "offline-schedule", False)

    result = asyncio.run(go())
    assert result["degraded"] is True
    positions = [result["reply_text"].index(title) for title in ("早八课", "校团委检查工作", "打球", "参加聚会")]
    assert positions == sorted(positions)


def test_visual_timeline_has_each_slot_sorted():
    from modules.visual_scene import build_visual_scene

    reply = "晚上19:00 参加聚会，早上08:00 早八课，下午15:00 打球，中午13:30 校团委检查工作"
    scene = build_visual_scene("明天日程", reply, "schedule", {})
    assert scene["kind"] == "timeline"
    assert [item["time"] for item in scene["items"]] == ["08:00", "13:30", "15:00", "19:00"]


def test_data_curator_repairs_question_and_compound_schedule():
    ingest_fact("明天要干啥", "event", ["auto"], source="auto")
    ingest_fact(
        "我明天晚上七点还要去参加聚会，早上还有一节早八课，而且下午还要去打球",
        "event", ["auto"], source="auto",
    )
    report = discover_and_repair()
    assert report["by_type"].get("compound_schedule") == 1
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM memories WHERE content='明天要干啥'").fetchone()[0] == 0
        assert con.execute(
            "SELECT count(*) FROM mem_neurons WHERE content='明天要干啥' AND state='DORMANT'"
        ).fetchone()[0] == 1
        assert con.execute(
            "SELECT count(*) FROM mem_neurons WHERE state='ACTIVE' AND content LIKE '%早八课%'"
        ).fetchone()[0] == 1
        assert con.execute(
            "SELECT count(*) FROM mem_neurons WHERE state='ACTIVE' AND content LIKE '%打球%'"
        ).fetchone()[0] == 1
        assert con.execute(
            "SELECT count(*) FROM mem_neurons WHERE state='ACTIVE' AND content LIKE '%参加聚会%'"
        ).fetchone()[0] == 1
        assert con.execute(
            "SELECT count(*) FROM prospective_triggers WHERE status='dismissed'"
        ).fetchone()[0] == 2


def test_minimax_tool_call_preserves_interleaved_reasoning():
    requests = []

    def handler(request):
        payload = json.loads(request.content)
        requests.append(payload)
        if len(requests) == 1:
            return httpx.Response(200, json={
                "choices": [{"finish_reason": "tool_calls", "message": {
                    "role": "assistant", "content": "", "reasoning_content": "先查明天",
                    "reasoning_details": [{"type": "text", "text": "plan"}],
                    "tool_calls": [{"id": "call1", "type": "function", "function": {
                        "name": "get_schedule", "arguments": '{"date_hint":"明天"}'
                    }}],
                }}],
                "base_resp": {"status_code": 0},
            })
        return httpx.Response(200, json={
            "choices": [{"finish_reason": "stop", "message": {"role": "assistant",
                "content": '{"reply_text":"先生，明天有安排。","voice_text":"先生，明天有安排。"}'}}],
            "usage": {"total_tokens": 20}, "base_resp": {"status_code": 0},
        })

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await chat._complete_with_tools(
                chat.build_messages("明天要干啥", {"unified_schedule": {}}),
                "明天要干啥", {}, [], client,
            )

    raw, usage = asyncio.run(go())
    assert json.loads(raw)["reply_text"] == "先生，明天有安排。"
    assert usage["total_tokens"] == 20
    assert requests[0]["thinking"] == {"type": "adaptive"}
    assistant = requests[1]["messages"][-2]
    assert assistant["reasoning_content"] == "先查明天"
    assert assistant["reasoning_details"] == [{"type": "text", "text": "plan"}]
    assert requests[1]["messages"][-1]["role"] == "tool"
    assert requests[1]["messages"][-1]["tool_call_id"] == "call1"


def test_custom_endpoint_that_rejects_tools_retries_without_them():
    requests = []

    def handler(request):
        payload = json.loads(request.content)
        requests.append(payload)
        if "tools" in payload:
            return httpx.Response(400, json={"error": {"message": "unknown tools field"}})
        return httpx.Response(200, json={
            "choices": [{"message": {"role": "assistant", "content": "plain response"}}],
            "usage": {"total_tokens": 3}, "base_resp": {"status_code": 0},
        })

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await chat._complete_with_tools(
                chat.build_messages("明天日程", {"unified_schedule": {}}),
                "明天日程", {}, [], client,
            )

    content, usage = asyncio.run(go())
    assert content == "plain response"
    assert usage["total_tokens"] == 3
    assert "tools" in requests[0]
    assert "tools" not in requests[1]
