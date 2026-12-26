
import asyncio
import json

import httpx
import pytest

from core import config, db
from memory import model_router, neuro_engine


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "neuro.db")
    db.init()


def test_dietary_conflict_requires_shared_object_and_allows_wakeup():
    coffee = neuro_engine.ingest_fact("我喜欢喝冰美式")
    restriction = neuro_engine.ingest_fact("我最近胃疼不喝冰美式")
    hotpot = neuro_engine.ingest_fact("我喜欢吃火锅")
    cilantro = neuro_engine.ingest_fact("我不吃香菜")

    with db.connect() as con:
        states = dict(con.execute("SELECT id, state FROM mem_neurons"))
    assert states[coffee["id"]] == "DORMANT"
    for item in (restriction, hotpot, cilantro):
        assert states[item["id"]] == "ACTIVE"

    result = neuro_engine.recall_guided("胃好了，以前喝的冰美式能解禁吗")
    assert any(item["id"] == coffee["id"] for item in result["dormant_chain"])


def test_sync_recall_conflict_and_dormant_isolation():
    from memory import store

    old = store.create_memory({"category": "fact", "content": "我住在杭州", "importance": 4})
    assert neuro_engine.sync_legacy_memories() == 1
    neuro_engine.ingest_fact("我搬到苏州", importance=4)
    result = neuro_engine.recall_guided("以前杭州")
    assert result["dormant_chain"]
    assert all(item["id"] != result["dormant_chain"][0]["id"] for item in result["active_memories"])
    assert old["id"]


def test_priming_feedback_and_wipe():
    item = neuro_engine.ingest_fact("我对花生过敏", "taboo", importance=5)
    with db.connect() as con:
        nid = con.execute("SELECT id FROM mem_neurons WHERE content=?", (item["content"],)).fetchone()[0]
    assert neuro_engine.prime_neuron_locally(nid)
    assert neuro_engine.recall_guided("花生过敏") ["primed_hit"]
    neuro_engine.record_feedback("neuron", nid, "irrelevant")
    assert neuro_engine.wipe_neuron(nid)
    assert not neuro_engine.wipe_neuron(nid)


def test_triggers_and_consolidation():
    neuro_engine.ingest_fact("下周体检，记得预约", "event")
    assert neuro_engine.evaluate_proactive_triggers({"recent_message": "下周体检"})
    report = neuro_engine.run_sleep_consolidation()
    assert report["completed_at"]


def test_custom_embedding_router_and_offline_vectors(monkeypatch):
    monkeypatch.setattr(config, "env", {
        "MEMORY_EMBED_URL": "http://127.0.0.1:11434/v1/embeddings",
        "MEMORY_EMBED_MODEL": "nomic-embed-text",
    })
    seen = {}

    def handler(request):
        seen["payload"] = json.loads(request.content)
        return httpx.Response(200, json={"data": [{"embedding": [1.0, 0.0]}]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        vectors, model = model_router.embed_texts(["本地模型"], client=client)
    assert seen["payload"] == {"model": "nomic-embed-text", "input": ["本地模型"]}
    assert vectors == [[1.0, 0.0]] and model == "nomic-embed-text"
    monkeypatch.setattr(config, "env", {})
    first, first_model = model_router.embed_texts(["离线向量"])
    second, _ = model_router.embed_texts(["离线向量"])
    assert first == second and first_model == model_router.LOCAL_MODEL


def test_fast_slot_extracts_fenced_json(monkeypatch):
    monkeypatch.setattr(config, "env", {
        "MEMORY_FAST_URL": "http://127.0.0.1:11434/v1/chat/completions",
        "MEMORY_FAST_MODEL": "local-chat",
    })

    def handler(_request):
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "```json\n{\"action\":\"ADD\"}\n```"}}],
            "usage": {"total_tokens": 4},
        })

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = model_router.complete_json("system", "user", client=client)
    assert result == {"action": "ADD"}


def _seed_neuron(content, tree, vector, *, importance=3, tags=None, pinned=0, kind="fact", when="2026-12-20T00:00:00+00:00"):
    with db.connect() as con:
        nid = neuro_engine._id()
        con.execute(
            """INSERT INTO mem_neurons(id,tree_id,kind,content,tags,importance,pinned,valid_from,recorded_at,embedding,embed_model)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
            (nid, tree, kind, content, json.dumps(tags or []), importance, pinned, when, when,
             model_router.pack_vector(vector), model_router.LOCAL_MODEL),
        )
    return nid


def _fiber(src, dst, *, weight=1.0, kind="ASSOCIATIVE"):
    with db.connect() as con:
        fid = neuro_engine._id()
        stamp = neuro_engine._now()
        con.execute(
            "INSERT INTO mem_fibers(id,src_id,dst_id,fiber_type,relation,weight,valid_from,recorded_at) VALUES(?,?,?,?,?,?,?,?)",
            (fid, src, dst, kind, "semantic", weight, stamp, stamp),
        )
    return fid


def test_recall_two_hop_directional_ppr_damps_and_inhibits_hub(monkeypatch):
    monkeypatch.setattr(model_router, "local_vector", lambda _query: [1.0, 0.0])
    seed = _seed_neuron("旅行计划主记忆", "schedule", [1.0, 0.0])
    middle = _seed_neuron("路线安排", "schedule", [1.0, 0.0])
    target = _seed_neuron("健康旅行过敏提醒", "health", [1.0, 0.0])
    hub = _seed_neuron("无关项目枢纽", "work", [1.0, 0.0])
    off_topic = _seed_neuron("完全无关的噪声", "work", [0.0, 1.0])
    _fiber(seed, middle)
    _fiber(middle, target)
    hub_edge = _fiber(seed, hub)
    inhibited_edge = _fiber(hub, off_topic)
    for index in range(7):
        leaf = _seed_neuron(f"项目分支{index}", "work", [0.0, 1.0])
        _fiber(hub, leaf)
    neuro_engine.record_feedback("fiber", inhibited_edge, "irrelevant")

    result = neuro_engine.recall_guided("旅行计划", intent="food", limit=8)
    assert target in {item["id"] for item in result["active_memories"]}
    with db.connect() as con:
        rows = {row["id"]: row for row in con.execute("SELECT * FROM mem_neurons WHERE state='ACTIVE'")}
        similarity = neuro_engine._similarities("旅行计划", list(rows.values()))
        flows, trace, _fibers = neuro_engine._propagate(con, rows, {seed: 1.0}, similarity, "food")
    target_trace = [row for row in trace if row["to_id"] == target and row["hop"] == 2]
    assert target_trace and target_trace[0]["pruned"] is False
    leaf = next(row["id"] for row in rows.values() if row["content"] == "项目分支0")
    with db.connect() as con:
        inhibited = con.execute("SELECT weight,inhibition FROM mem_fibers WHERE id=?", (inhibited_edge,)).fetchone()
    assert inhibited["inhibition"] == pytest.approx(0.25)
    assert flows[off_topic] == pytest.approx(flows[leaf] * 0.66)
    assert flows[leaf] < flows[hub]
    assert hub_edge


def test_ingest_auto_primes_and_evolves_older_tags_then_version_invalidates():
    old = _seed_neuron("旧的旅行项目资料", "work", model_router.local_vector("项目资料"), tags=["project"])
    item = neuro_engine.ingest_fact("重要项目计划：蓝色发布", tags=["project", "blue"], importance=5)
    with db.connect() as con:
        anchor = con.execute("SELECT id FROM mem_neurons WHERE content=?", (item["content"],)).fetchone()[0]
        old_tags = json.loads(con.execute("SELECT tags FROM mem_neurons WHERE id=?", (old,)).fetchone()[0])
        capsule = con.execute("SELECT * FROM mem_primed_capsules WHERE anchor_neuron_id=?", (anchor,)).fetchone()
    assert "blue" in old_tags
    assert capsule is not None
    assert neuro_engine.recall_guided("重要项目计划 蓝色发布")["primed_hit"] is True
    with db.connect() as con:
        con.execute("UPDATE mem_trees SET tree_version=tree_version+1 WHERE id=?", (capsule["tree_id"],))
    assert neuro_engine.recall_guided("重要项目计划 蓝色发布")["primed_hit"] is False


def test_enrichment_update_and_invalidate_preserve_temporal_history(monkeypatch):
    old = neuro_engine.ingest_fact("我住在杭州", importance=4)
    invalidated = neuro_engine.ingest_fact("我每天跑步", importance=4)
    with db.connect() as con:
        ids = {r["content"]: r["id"] for r in con.execute("SELECT id,content FROM mem_neurons")}

    def fake_complete(_system, _user, slot="fast", **_kwargs):
        assert slot == "fast"
        return {"facts": [
            {"action": "UPDATE", "target_id": ids[old["content"]], "content": "我搬到苏州", "category": "fact", "importance": 4},
            {"action": "INVALIDATE", "target_id": ids[invalidated["content"]], "content": "我现在不再跑步", "category": "fact", "importance": 3},
        ], "triggers": []}

    monkeypatch.setattr(model_router, "complete_json", fake_complete)
    result = asyncio.run(neuro_engine.enrich_message_async("我搬到苏州并且不再跑步"))
    assert result["facts_added"] == 2
    with db.connect() as con:
        for target in (ids[old["content"]], ids[invalidated["content"]]):
            assert con.execute("SELECT state FROM mem_neurons WHERE id=?", (target,)).fetchone()[0] == "DORMANT"
            assert con.execute("SELECT 1 FROM mem_fibers WHERE dst_id=? AND fiber_type='TEMPORAL' AND relation='supersedes'", (target,)).fetchone()


def test_sleep_consolidation_partitions_habits_anticipations_and_deep_model(monkeypatch):
    for index in range(42):
        _seed_neuron(f"共享标签项目记忆{index}", "work", model_router.local_vector(f"共享标签项目记忆{index}"), tags=["shared-project"])
    pinned = _seed_neuron("重要过敏安全锚点", "health", model_router.local_vector("过敏安全"), tags=["allergy"], pinned=1, kind="anchor")
    with db.connect() as con:
        con.execute("UPDATE mem_neurons SET activation=.1 WHERE id=?", (pinned,))
        con.execute("INSERT INTO health_logs(kind,value,created_at) VALUES('sleep',5,'2026-12-25T23:30:00+00:00')")
        con.execute("INSERT INTO conversations(role,content,created_at) VALUES('user','hello','2026-12-26T23:45:00+00:00')")
        con.execute("INSERT INTO reminders(id,title,category,repeat,at,enabled,nextAt) VALUES('r1','Morning review','work','daily','07:30',1,'2026-12-28T07:30:00+00:00')")
        con.execute("INSERT INTO habit_patterns(id,domain,pattern_key,pattern_json,accept_count,dismiss_count,interruption_cost,updated_at) VALUES('habit','health','health:sleep','{}',7,2,.42,'2026-12-20T00:00:00+00:00')")
    neuro_engine.ingest_fact("下周出差去上海", "event", importance=5)
    monkeypatch.setattr(model_router, "router_status", lambda: {"deep": {"configured": True}})
    monkeypatch.setattr(model_router, "complete_json", lambda *_args, **_kwargs: {"anticipations": [{"title": "deep-model anticipation"}]})

    report = neuro_engine.run_sleep_consolidation()
    assert report["habits_updated"] >= 1
    assert "work:shared-project" in report["split_trees"]
    assert report["anticipations_created"] >= 1
    assert report["used_deep_model"] is True
    with db.connect() as con:
        assert con.execute("SELECT activation FROM mem_neurons WHERE id=?", (pinned,)).fetchone()[0] >= 1.5
        row = con.execute("SELECT accept_count,dismiss_count,interruption_cost FROM habit_patterns WHERE pattern_key='health:sleep'").fetchone()
        assert tuple(row) == (7, 2, pytest.approx(0.42))


def test_forest_endpoint_returns_complete_snapshot():
    from fastapi.testclient import TestClient

    from core.main import app

    neuro_engine.ingest_fact("下周体检，记得预约", "event", importance=5)
    response = TestClient(app).get("/api/memory/forest")
    assert response.status_code == 200
    payload = response.json()
    assert set(payload) == {"trees", "summary", "neurons", "dormant_neurons", "fibers", "anticipations", "habits", "model_router"}
    assert set(payload["summary"]) == {"active_neurons", "dormant_neurons", "total_fibers", "primed_capsules", "pending_triggers", "habit_patterns"}


def test_dispatch_due_anticipations_weather_speaks_once_and_respects_quiet():
    with db.connect() as con:
        con.execute(
            "INSERT INTO prospective_triggers(id,tree_id,title,spoken_prompt,trigger_type,trigger_expr,confidence,value_score,status,created_at) "
            "VALUES('tw1','schedule','雨天带伞','先生，外面有雨记得带伞。','weather',?,0.95,0.95,'pending',?)",
            (json.dumps({"conditions": ["雨"]}), neuro_engine._now()),
        )
        con.execute(
            "INSERT INTO prospective_triggers(id,tree_id,title,spoken_prompt,trigger_type,trigger_expr,confidence,value_score,status,created_at) "
            "VALUES('tw2','health','早睡提醒','先生，今晚记得早点休息。','time_window',?,0.95,0.95,'pending',?)",
            (json.dumps({"hour_start": 21, "hour_end": 23}), neuro_engine._now()),
        )

    events = []
    spoken = []

    async def fake_broadcast(kind, payload):
        events.append((kind, payload))

    class FakeDispatcher:
        async def dispatch(self, lines, **kwargs):
            spoken.append((lines, kwargs))

    # 1. Weather match & not quiet -> speaks once and marks fired
    fired = asyncio.run(
        neuro_engine.dispatch_due_anticipations(
            {"weather_condition": "小雨", "local_hour": 14},
            broadcast=fake_broadcast,
            voice_dispatcher=FakeDispatcher(),
            quiet=False,
        )
    )
    assert len(fired) == 1 and fired[0]["id"] == "tw1" and fired[0]["spoken"] is True
    assert len(events) == 1 and events[0][0] == "reminder" and events[0][1]["silent"] is False
    assert len(spoken) == 1 and "带伞" in spoken[0][0]

    # 2. Second tick with same weather -> never double-fires!
    again = asyncio.run(
        neuro_engine.dispatch_due_anticipations(
            {"weather_condition": "小雨", "local_hour": 14},
            broadcast=fake_broadcast,
            voice_dispatcher=FakeDispatcher(),
            quiet=False,
        )
    )
    assert again == []

    # 3. Quiet hours on time_window match -> broadcasts silently without speaking
    fired_quiet = asyncio.run(
        neuro_engine.dispatch_due_anticipations(
            {"weather_condition": "晴", "local_hour": 22},
            broadcast=fake_broadcast,
            voice_dispatcher=FakeDispatcher(),
            quiet=True,
        )
    )
    assert len(fired_quiet) == 1 and fired_quiet[0]["id"] == "tw2" and fired_quiet[0]["spoken"] is False
    assert events[-1][1]["silent"] is True
    assert len(spoken) == 1
