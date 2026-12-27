from __future__ import annotations

import ast
import asyncio
import json
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from core import config, db, main, runtime_hooks
from memory import model_router, neuro_engine, store
from memory.extractor import _candidates, _is_question
from modules import life_advisor
from modules.telemetry import Health
from voice import chat


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "route-memory.db")
    monkeypatch.setattr(config, "env", {})
    runtime_hooks.clear()
    db.init()
    yield
    runtime_hooks.clear()


def _chat_body(text="先生，收到。"):
    return {
        "choices": [
            {
                "message": {
                    "role": "assistant",
                    "content": json.dumps(
                        {"reply_text": text, "voice_text": text}, ensure_ascii=False
                    ),
                }
            }
        ],
        "usage": {"total_tokens": 7},
        "base_resp": {"status_code": 0, "status_msg": ""},
    }


def test_route_intent_and_minimax_chat_payload():
    assert chat.detect_intent("请规划从翠湖到滇池怎么走") == "route"
    assert chat.detect_intent("给我安排一日游") == "route"
    assert chat.MAX_TOKENS == 2400
    assert chat.TIMEOUT == 35.0

    config.env = {"MINIMAX_API_KEY": "fake", "MINIMAX_CHAT_MODEL": "MiniMax-M3"}
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return httpx.Response(200, json=_chat_body())

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await chat.complete([{"role": "user", "content": "你好"}], client=client)

    content, usage = asyncio.run(run())
    assert "reply_text" in content
    assert usage["total_tokens"] == 7
    assert seen[0]["thinking"] == {"type": "disabled"}
    assert seen[0]["max_tokens"] == 2400


@pytest.mark.parametrize(
    "first_response",
    [
        httpx.Response(400, json={"error": {"message": "unknown thinking field"}}),
        httpx.Response(
            200,
            json={"base_resp": {"status_code": 1001, "status_msg": "invalid thinking"}},
        ),
    ],
)
def test_chat_retries_once_without_thinking(first_response):
    config.env = {"MINIMAX_API_KEY": "fake", "MINIMAX_CHAT_MODEL": "MiniMax-M3"}
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        if len(seen) == 1:
            return first_response
        return httpx.Response(200, json=_chat_body())

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await chat.complete([{"role": "user", "content": "你好"}], client=client)

    content, _ = asyncio.run(run())
    assert "reply_text" in content
    assert len(seen) == 2
    assert "thinking" in seen[0]
    assert "thinking" not in seen[1]


def test_parse_output_strips_thinking_and_recovers_truncated_json():
    raw = (
        '<think>internal reasoning is omitted</think>'
        '{"reply_text":"规划路线：先到翠湖，再去滇池","voice_text":"先到翠湖'
    )
    reply_text, voice_text = chat.parse_output(raw)
    assert reply_text == "规划路线：先到翠湖，再去滇池"
    assert voice_text == "先到翠湖"

    assert chat.parse_output("<think>skip me</think>普通答复") == ("普通答复", "普通答复")


def test_route_recommendation_is_tailored_and_uses_amap_search_links():
    result = asyncio.run(life_advisor.recommend("从翠湖到滇池怎么走"))
    assert result["source_type"] == "fallback"
    assert len(result["cards"]) == 3
    assert result["voice_summary"].find("路线") >= 0
    assert "route" not in result["voice_summary"].lower()
    assert all("翠湖" in card["reason"] and "滇池" in card["reason"] for card in result["cards"])
    for card in result["cards"]:
        parsed = urlparse(card["map_url"])
        assert parsed.scheme == "https"
        assert parsed.netloc == "surl.amap.com"
        assert parse_qs(parsed.query).get("q")

    multi_stop = asyncio.run(life_advisor.recommend("去翠湖和滇池安排一日游"))
    assert "翠湖 → 滇池" in multi_stop["cards"][2]["reason"]


def test_route_category_is_inferred_without_explicit_category():
    result = asyncio.run(life_advisor.recommend("帮我安排从车站到酒店的交通"))
    assert result["cards"][0]["category"] == "route"
    assert "车站" in result["cards"][0]["reason"]
    assert "酒店" in result["cards"][0]["reason"]


def test_degraded_route_reply_is_actionable_without_api_key():
    async def run():
        return await chat.reply("从翠湖到滇池怎么走", need_voice=False)

    result = asyncio.run(run())
    assert result["degraded"] is True
    assert result["intent"] == "route"
    assert len(result["cards"]) == 3
    assert "本地离线规划模式" in result["reply_text"]
    assert "大脑这会儿连不上" not in result["reply_text"]
    assert "路线" in result["voice_text"]


@pytest.mark.parametrize(
    ("command", "expected_category", "expected_content"),
    [
        ("帮我记住明天下午三点开会好吗？", "event", "明天下午三点开会"),
        ("记住周六去复诊，可以吗？", "event", "周六去复诊"),
        ("请记住我对花生过敏", "taboo", "我对花生过敏"),
        ("给我记住我喜欢喝美式", "preference", "我喜欢喝美式"),
        ("你记住我住在苏州", "fact", "我住在苏州"),
        ("帮我记一下：周日取快递", "event", "周日取快递"),
        ("帮我记下来下周交材料", "event", "下周交材料"),
        ("别忘了买牛奶", "event", "买牛奶"),
    ],
)
def test_explicit_remember_commands_extract_with_best_category(
    command, expected_category, expected_content
):
    candidates = _candidates(command)
    assert candidates == [
        (
            expected_category,
            expected_content,
            5 if expected_category in {"taboo", "date"} else 4,
        )
    ]
    assert not _is_question(command)


def test_explicit_remember_is_not_confused_with_recall_questions():
    assert _is_question("你还记得我喜欢吃什么吗？")
    assert _is_question("我之前说过什么？")
    assert _candidates("你还记得我喜欢吃什么吗？") == []


def test_ingest_fact_synchronizes_legacy_and_neuron_categories():
    result = neuro_engine.ingest_fact("明天预约体检", "episode", importance=4)
    assert result["category"] == "event"
    assert isinstance(result["legacy_memory_id"], int)

    memory = store.get_memory(result["legacy_memory_id"])
    assert memory["content"] == "明天预约体检"
    assert memory["category"] == "event"
    assert any(
        neuron["content"] == memory["content"]
        and neuron["kind"] == "episode"
        for neuron in neuro_engine.forest_snapshot()["neurons"]
    )


def test_sync_ingestion_returns_explicit_and_cue_fallback_memories():
    explicit = neuro_engine.ingest_message_sync("帮我记住我喜欢喝冷萃")
    assert len(explicit) == 1
    assert explicit[0]["content"] == "我喜欢喝冷萃"
    assert explicit[0]["id"] == store.list_memories()[0]["id"]

    cue = neuro_engine.ingest_message_sync("明天顺便看看")
    assert len(cue) == 1
    assert cue[0]["id"] == store.list_memories()[0]["id"] or cue[0]["id"] in {
        item["id"] for item in store.list_memories()
    }
    assert cue[0]["category"] == "event"
    assert any(
        neuron["content"] == "明天顺便看看"
        for neuron in neuro_engine.forest_snapshot()["neurons"]
    )


def test_minimax_embeddings_record_costs_without_locking_memory_writes(monkeypatch):
    config.env = {"MINIMAX_API_KEY": "fake"}
    batches = []

    def post(url, *, headers, json, timeout):
        assert headers["Authorization"] == "Bearer fake"
        batches.append(json["texts"])
        return httpx.Response(200, json={
            "base_resp": {"status_code": 0},
            "vectors": [[1.0, float(i)] for i in range(len(json["texts"]))],
            "usage": {"total_tokens": 7},
        })

    monkeypatch.setattr(httpx, "post", post)
    [saved] = neuro_engine.ingest_message_sync("帮我记住明天下午三点要和团队评审认知记忆方案好吗？")
    assert saved["content"].endswith("15:00（下午）和团队评审认知记忆方案")
    created = store.create_memory({"content": "原始内容"})
    updated = store.update_memory(created["id"], {"content": "更新内容"})
    assert updated["content"] == "更新内容"
    with db.connect() as con:
        rows = con.execute(
            "SELECT m.id, m.content FROM memories m JOIN mem_neurons n "
            "ON n.legacy_memory_id=m.id AND n.content=m.content WHERE n.embed_model='embo-01'"
        ).fetchall()
        assert dict(rows) == {saved["id"]: saved["content"], created["id"]: "更新内容"}
        con.execute("DELETE FROM mem_neurons WHERE legacy_memory_id=?", (created["id"],))
    assert neuro_engine.sync_legacy_memories() == 2
    assert batches == [[saved["content"]], ["原始内容"], ["更新内容"], ["更新内容"]]
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM mem_neurons").fetchone()[0] == 2
        costs = con.execute("SELECT units FROM cost_ledger WHERE kind='memory_llm'")
        assert [row["units"] for row in costs] == [7, 7, 7, 7]


def test_async_enrichment_fact_is_synced_to_both_memory_views(monkeypatch):
    monkeypatch.setattr(
        model_router,
        "complete_json",
        lambda *_args, **_kwargs: {
            "facts": [
                {
                    "action": "ADD",
                    "content": "我周五去复诊",
                    "category": "event",
                    "importance": 4,
                    "tags": ["auto"],
                }
            ],
            "triggers": [],
        },
    )

    result = asyncio.run(neuro_engine.enrich_message_async("记住我周五去复诊"))
    memory_rows = store.list_memories()
    forest_rows = neuro_engine.forest_snapshot()["neurons"]
    assert result["facts_added"] == 1
    assert any(item["content"] == "我周五去复诊" for item in memory_rows)
    assert any(item["content"] == "我周五去复诊" for item in forest_rows)


def test_memory_model_router_defaults_and_thinking_compatibility():
    config.env = {
        "MEMORY_FAST_URL": "http://memory.test/v1/chat/completions",
        "MEMORY_FAST_MODEL": "MiniMax-M3",
    }
    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        if len(seen) == 1:
            return httpx.Response(400, json={"error": "unknown thinking"})
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "message": {
                            "content": '<think>hidden</think>{"facts":[{"content":"ok"}]}'
                        }
                    }
                ],
                "usage": {"total_tokens": 5},
            },
        )

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = model_router.complete_json("system", "user", client=client)
    assert result == {"facts": [{"content": "ok"}]}
    assert seen[0]["max_tokens"] == 1400
    assert seen[0]["thinking"] == {"type": "disabled"}
    assert "thinking" not in seen[1]

    seen.clear()

    def deep_handler(request):
        seen.append(json.loads(request.content))
        return httpx.Response(
            200,
            json={
                "choices": [{"message": {"content": '{"facts":[{"content":"ok"}]}'}}],
                "usage": {"total_tokens": 5},
            },
        )

    with httpx.Client(transport=httpx.MockTransport(deep_handler)) as client:
        deep = model_router.complete_json("system", "user", slot="deep", client=client)
    assert deep == {"facts": [{"content": "ok"}]}
    assert seen[0]["max_tokens"] == 2600
    assert "thinking" not in seen[0]

    seen.clear()
    with httpx.Client(transport=httpx.MockTransport(deep_handler)) as client:
        large = model_router.complete_json(
            "system", "user", slot="fast", max_tokens=3000, client=client
        )
    assert large == {"facts": [{"content": "ok"}]}
    assert seen[0]["max_tokens"] == 3000


def test_memory_mutations_emit_runtime_events():
    events = []

    def capture():
        events.append(runtime_hooks._memory_updated_payload)

    runtime_hooks.register("memory_updated", capture)
    item = store.create_memory({"category": "fact", "content": "第一条记忆"})
    store.update_memory(item["id"], {"content": "更新后的记忆"})
    assert store.delete_memory(item["id"])
    store.create_memory({"category": "fact", "content": "待清空记忆"})
    store.clear_memories()

    assert [event["action"] for event in events] == [
        "created",
        "updated",
        "deleted",
        "created",
        "cleared",
    ]
    assert all(isinstance(event["count"], int) for event in events)


def test_ingest_fact_update_and_invalidate_keep_active_views_synchronized():
    original = neuro_engine.ingest_fact("我住在杭州", "fact")
    updated = neuro_engine.ingest_fact(
        "我搬到苏州", "fact", action="UPDATE", target_id=original["id"]
    )
    assert updated["legacy_memory_id"] != original["legacy_memory_id"]
    assert store.get_memory(original["legacy_memory_id"]) is None
    assert store.get_memory(updated["legacy_memory_id"])["content"] == "我搬到苏州"
    with db.connect() as con:
        state = con.execute(
            "SELECT state FROM mem_neurons WHERE id=?", (original["id"],)
        ).fetchone()["state"]
    assert state == "DORMANT"

    invalidated = neuro_engine.ingest_fact(
        "", action="INVALIDATE", target_id=updated["id"]
    )
    assert invalidated["invalidated"] is True
    assert store.get_memory(updated["legacy_memory_id"]) is None


def test_legacy_sync_does_not_reactivate_retired_neurons():
    old = neuro_engine.ingest_fact("我喜欢喝冰美式", "preference")
    neuro_engine.ingest_fact("我最近胃疼不喝冰美式", "taboo")
    with db.connect() as con:
        before = con.execute(
            "SELECT state FROM mem_neurons WHERE id=?", (old["id"],)
        ).fetchone()["state"]
    assert before == "DORMANT"

    neuro_engine.sync_legacy_memories()
    with db.connect() as con:
        after = con.execute(
            "SELECT state FROM mem_neurons WHERE id=?", (old["id"],)
        ).fetchone()["state"]
    assert after == "DORMANT"


def test_core_lifespan_broadcasts_memory_updates_from_sync_writes(monkeypatch):
    observed = []
    received = threading.Event()

    async def no_live_health_probe(_self):
        return None

    async def capture(kind, payload):
        observed.append((kind, payload))
        received.set()

    monkeypatch.setattr(main.hub, "broadcast", capture)
    monkeypatch.setattr(Health, "probe", no_live_health_probe)
    with TestClient(main.app):
        store.create_memory({"category": "fact", "content": "通过运行时通知同步"})
        assert received.wait(timeout=2)

    assert observed
    assert observed[0][0] == "memory_updated"
    assert observed[0][1]["action"] == "created"
    assert observed[0][1]["count"] == 1


def test_memory_layer_has_no_voice_or_module_imports():
    project_memory_dir = Path(__file__).resolve().parents[1] / "memory"
    for path in project_memory_dir.glob("*.py"):
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                continue
            assert not any(name == "voice" or name.startswith("voice.") for name in names)
            assert not any(name == "modules" or name.startswith("modules.") for name in names)
