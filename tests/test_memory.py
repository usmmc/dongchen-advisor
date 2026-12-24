import json

import pytest
from fastapi.testclient import TestClient

from core import db
from core.main import app
from memory.context import build_memory_context


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "memory.db")
    db.init()


def test_memory_crud_search_update_delete_and_export():
    with TestClient(app) as client:
        rows = [
            {"category": "preference", "content": "我喜欢喝美式咖啡", "tags": ["饮食", "咖啡"], "importance": 4, "source": "test"},
            {"category": "taboo", "content": "我不吃香菜", "tags": ["饮食", "忌口"], "importance": 5, "source": "test"},
            {"category": "date", "content": "我的生日是六月一日", "tags": ["生日"], "importance": 3, "source": "test"},
        ]
        created = [client.post("/api/memories", json=row).json() for row in rows]
        assert len(created) == 3
        found = client.get("/api/memories", params={"q": "香菜"}).json()
        assert [item["content"] for item in found] == ["我不吃香菜"]

        updated = client.patch(f"/api/memories/{created[0]['id']}", json={"content": "我喜欢喝冷萃咖啡"}).json()
        assert updated["content"] == "我喜欢喝冷萃咖啡"
        assert client.get("/api/memories", params={"q": "美式"}).json() == []
        assert client.get("/api/memories", params={"q": "冷萃"}).json()[0]["id"] == created[0]["id"]

        assert client.delete(f"/api/memories/{created[2]['id']}").status_code == 204
        assert client.get("/api/memories", params={"category": "date"}).json() == []
        exported = client.get("/api/memories/export").json()
        assert {item["category"] for item in exported["memories"]} == {"preference", "taboo"}
        assert json.loads(json.dumps(exported, ensure_ascii=False))["profile"] is not None


def test_profile_history_and_context_survive_new_connection():
    with TestClient(app) as client:
        profile = client.patch("/api/profile", json={"nickname": "先生", "dietary_preferences": ["清淡"], "taboos": ["香菜"]}).json()
        assert profile["nickname"] == "先生"
        assert profile["taboos"] == ["香菜"]
        client.post("/api/memories", json={"category": "taboo", "content": "我不吃香菜", "tags": ["忌口"], "importance": 5})
        with db.connect() as con:
            con.execute("SELECT 1")
        context = build_memory_context("今晚吃什么", "default")
        assert context["profile"]["nickname"] == "先生"
        assert any("香菜" in item["content"] for item in context["memories"])
        assert context["recent_history"] == []


def test_clear_requires_confirmation():
    with TestClient(app) as client:
        client.post("/api/memories", json={"category": "fact", "content": "测试记忆"})
        assert client.delete("/api/memories").status_code == 400
        assert client.delete("/api/memories", params={"confirm": "true"}).status_code == 204
        assert client.get("/api/memories").json() == []
