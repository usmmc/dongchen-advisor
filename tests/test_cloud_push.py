import asyncio
import json
from unittest.mock import AsyncMock, Mock

import httpx
import pytest
from fastapi.testclient import TestClient

from cloud_push import server
from core import config, db
from core.main import app
from modules.cloud_push import (
    CloudPushClient,
    is_newer_version,
    parse_sse_lines,
    resolve_manifest_url,
)

ADMIN = {"Authorization": "Bearer publish"}
CLIENT = {"Authorization": "Bearer subscribe"}


@pytest.fixture(autouse=True)
def isolated(monkeypatch, tmp_path):
    monkeypatch.setattr(config, "env", {})
    monkeypatch.setattr(config, "APP_VERSION", "0.2.0")
    monkeypatch.setattr(config, "ENV_PATH", tmp_path / ".env")
    config.ENV_PATH.touch()
    monkeypatch.setattr(db, "PATH", tmp_path / "local.db")
    db.init()
    monkeypatch.setenv("CLOUD_ADMIN_TOKEN", "publish")
    monkeypatch.setenv("CLOUD_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    monkeypatch.delenv("CLOUD_CLIENT_TOKEN", raising=False)
    monkeypatch.setattr(server, "broker", server.Broker())


@pytest.fixture
def cloud():
    with TestClient(server.app) as client:
        yield client


def upload(cloud, **params):
    return cloud.post(
        "/api/admin/releases",
        headers=ADMIN,
        files={"file": ("app.app.tar.gz", b"archive")},
        data={"version": "0.2.1", "signature": "signed", "mandatory": "true", **params},
    )


def test_auth(cloud, monkeypatch):
    for path in ["/api/admin/push", "/api/admin/releases"]:
        assert cloud.post(path).status_code == 401
        assert cloud.post(path, headers=CLIENT).status_code == 401
    monkeypatch.delenv("CLOUD_ADMIN_TOKEN")
    response = cloud.post("/api/admin/push", headers=ADMIN)
    assert (
        response.status_code == 503
        and response.json()["detail"] == "未配置 CLOUD_ADMIN_TOKEN"
    )
    monkeypatch.setenv("CLOUD_CLIENT_TOKEN", "subscribe")
    for path in ["/updates/latest.json", "/updates/artifacts/test", "/api/push/stream"]:
        assert cloud.get(path, headers=ADMIN).status_code == 401
    assert cloud.get("/updates/latest.json", headers=CLIENT).status_code == 404
    assert cloud.get("/health").json()["latest_version"] is None


@pytest.mark.parametrize(
    "params",
    [
        {"version": "v1"},
        {"version": "1.2.3/abc"},
        {"signature": "  "},
        {"platform": "../x"},
    ],
)
def test_release_validation(cloud, params, tmp_path):
    assert upload(cloud, **params).status_code == 422
    assert not (tmp_path / "latest.json").exists()


def test_publish_and_download(cloud, tmp_path, monkeypatch):
    result = upload(cloud).json()
    assert result["artifact"] == "Dongchen-Advisor-0.2.1-darwin-aarch64.app.tar.gz"
    assert result["manifest_url"] == "http://testserver/updates/latest.json"
    assert server.broker.recent_events[-1][1]["mandatory"] is True
    assert upload(cloud, platform="darwin-x86_64").is_success
    stored = json.loads((tmp_path / "latest.json").read_text(encoding="utf-8"))
    assert set(stored["platforms"]) == {"darwin-aarch64", "darwin-x86_64"}
    assert cloud.get("/health").json()["latest_version"] == "0.2.1"
    monkeypatch.setenv("PUBLIC_BASE_URL", "https://push.example/")
    entry = cloud.get("/updates/latest.json").json()["platforms"]["darwin-aarch64"]
    path = "/updates/artifacts/" + result["artifact"]
    assert (
        entry["url"] == "https://push.example" + path and entry["signature"] == "signed"
    )
    monkeypatch.setenv("CLOUD_CLIENT_TOKEN", "subscribe")
    assert cloud.get(path).status_code == 401
    assert cloud.get(path, headers=CLIENT).content == b"archive"
    for bad in ["%2e%2e%2flatest.json", "bad%5Cname", "a" * 181]:
        assert cloud.get("/updates/artifacts/" + bad, headers=CLIENT).status_code in {
            400,
            404,
        }


def test_broadcast_and_replay(tmp_path):
    async def run():
        stream = server.broker.stream(None)
        assert await anext(stream) == ": connected\n\n"
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=server.app), base_url="http://test"
        ) as client:
            response = await client.post(
                "/api/admin/push",
                headers=ADMIN,
                json={"title": "测试", "message": "你好"},
            )
            assert response.json()["notified_clients"] == 1
            frame = await anext(stream)
            name, data = next(iter(parse_sse_lines(frame.splitlines())))
            assert (
                name == "message"
                and data["id"] == response.json()["id"]
                and data["priority"] == 75
            )
            assert json.loads((tmp_path / "events.jsonl").read_text(encoding="utf-8"))["data"] == data
            await stream.aclose()
            await server.broker.publish("message", {"id": "next"})
            replay = server.broker.stream(data["id"])
            await anext(replay)
            assert "id: next" in await anext(replay)
            await replay.aclose()
            assert not server.broker.queues

    asyncio.run(run())


def test_versions_and_frames():
    assert is_newer_version("v0.2.1", "0.2.0")
    assert not is_newer_version("0.2.0", "0.2.0")
    assert not is_newer_version("0.2.0-rc1", "0.2.0")
    assert is_newer_version("1.0.0-rc.10", "1.0.0-rc.2")
    assert list(
        parse_sse_lines(
            [
                ": comment",
                "event: release_available",
                "id: a",
                "data: {",
                'data: "version":"1.2.3"}',
                "",
                "data: bad",
                "",
                "data: {}",
                "",
            ]
        )
    ) == [("release_available", {"id": "a", "version": "1.2.3"}), ("message", {})]


def test_notifications():
    async def run():
        ws, voice = AsyncMock(), AsyncMock()
        client = CloudPushClient(ws, voice)
        event = await client.simulate_push("release_available")
        assert event["has_update"] and client.latest_release == event
        ws.assert_awaited_with("cloud_update", event)
        msg = await client.handle_event("message", {"message": "提醒", "priority": 80})
        ws.assert_awaited_with("cloud_push", msg)
        voice.dispatch.assert_awaited_once_with(
            "提醒", scene="reminder", priority=80, respect_dnd=True, source="cloud_push"
        )
        for _ in range(21):
            await client.simulate_push(speak=False)
        assert (
            len(client.status()["recent_pushes"]) == 20
            and voice.dispatch.await_count == 1
        )

    asyncio.run(run())


def test_manifest(monkeypatch):
    monkeypatch.setenv("DONGCHEN_UPDATER_PLATFORM", "darwin-aarch64")
    async def run():
        client = CloudPushClient()
        assert (await client.check_update())[
            "error"
        ] == "尚未配置云端推送服务或更新清单地址"
        config.env.update(
            CLOUD_PUSH_URL="https://example.com/", CLOUD_PUSH_TOKEN="subscribe"
        )
        assert resolve_manifest_url() == "https://example.com/updates/latest.json"

        def respond(request):
            assert request.headers["authorization"] == "Bearer subscribe"
            if request.url.path == "/error":
                return httpx.Response(401)
            if request.url.path == "/broken":
                return httpx.Response(200, text="bad")
            if request.url.path == "/timeout":
                raise httpx.ReadTimeout("subscribe")
            return httpx.Response(
                200,
                json={
                    "version": "0.3.0",
                    "notes": "new",
                    "platforms": {
                        "darwin-aarch64": {
                            "signature": "signed",
                            "url": "https://example.com/app",
                        }
                    },
                },
            )

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
            result = await client.check_update(client=http)
            assert result["ok"] and result["has_update"] and result["signature_present"]
            assert result["platform_url"] == "https://example.com/app"
            for path in ("error", "broken", "timeout"):
                result = await client.check_update("https://example.com/" + path, http)
                assert (
                    not result["ok"]
                    and result["error"]
                    and "subscribe" not in str(result)
                )

    asyncio.run(run())


def test_subscription_restart_and_shutdown():
    async def run():
        seen = asyncio.Queue()

        def respond(request):
            seen.put_nowait((str(request.url), request.headers.get("authorization")))
            return httpx.Response(
                200, text='event: message\ndata: {"message":"hello"}\n\n'
            )

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
            client = CloudPushClient(client=http)
            client.start()
            await asyncio.sleep(0)
            assert not client.connected
            for host in ["one", "two"]:
                config.env.update(
                    CLOUD_PUSH_URL="https://" + host, CLOUD_PUSH_TOKEN="subscribe"
                )
                client.reconfigure()
                assert await asyncio.wait_for(seen.get(), 1) == (
                    f"https://{host}/api/push/stream",
                    "Bearer subscribe",
                )
            await client.shutdown()
            assert (
                len(client.recent_pushes) == 2
                and not client.connected
                and client._task is None
            )

    asyncio.run(run())


def test_local_routes_and_hot_reload(monkeypatch):
    with TestClient(app) as client:
        assert client.get("/api/cloud/status").json()["enabled"]
        assert not client.post("/api/cloud/check-update").json()["ok"]
        assert client.post(
            "/api/cloud/test-push", json={"kind": "release_available"}
        ).json()["has_update"]
        assert client.post("/api/cloud/test-push", json={"speak": False}).json()[
            "message"
        ]
        assert (
            client.post("/api/cloud/test-push", json={"kind": "invalid"}).status_code
            == 422
        )
        reconnect = Mock()
        monkeypatch.setattr(app.state.cloud_push, "reconfigure", reconnect)
        settings = {
            "cloud_push_token": "private-cloud-secret",
            "cloud_push_url": "http://192.168.1.2:8000",
            "cloud_push_enabled": False,
            "update_manifest_url": "https://test/latest.json",
            "minimax_api_key": "private-minimax-secret",
        }
        response = client.patch("/api/settings", json=settings)
        reconnect.assert_called_once()
        assert response.json()["cloud_push_token_hint"] == "priv****cret"
        assert response.json()["cloud_push_token_configured"]
        assert not response.json()["cloud_push_enabled"]
        assert config.env["CLOUD_PUSH_TOKEN"] == "private-cloud-secret"
        config.reload_env()
        assert resolve_manifest_url() == settings["update_manifest_url"]
        for item in [
            response,
            client.get("/api/settings"),
            client.get("/api/cloud/status"),
        ]:
            assert (
                "private-cloud-secret" not in item.text
                and "private-minimax-secret" not in item.text
            )
        assert client.patch("/api/settings", json={"cloud_push_token": ""}).json()[
            "cloud_push_token_configured"
        ]
        assert not client.patch(
            "/api/settings", json={"clear_cloud_push_token": True}
        ).json()["cloud_push_token_configured"]
        assert "CLOUD_PUSH_TOKEN" not in config.ENV_PATH.read_text()


@pytest.mark.parametrize(
    "url,valid",
    [
        ("https://host", True),
        ("http://localhost:8080", True),
        ("http://127.0.0.1", True),
        ("http://10.1.2.3", True),
        ("http://172.16.1.1", True),
        ("ftp://host", False),
        ("http://93.184.216.34", True),
        ("javascript:alert(1)", False),
        ("http://a:b@93.184.216.34", False),
        ("http:///path", False),
        ("http://93.184.216.34 ", False),
        ("https://host:0", False),
        ("https://user:pass@host", False),
        ("https://a b", False),
        ("https://a\\b", False),
    ],
)
def test_cloud_url_settings(url, valid):
    client = TestClient(app)
    for key in ["cloud_push_url", "update_manifest_url"]:
        assert client.patch("/api/settings", json={key: url}).status_code == (
            200 if valid else 422
        )


def test_minimax_rejects_public_http():
    response = TestClient(app).patch(
        "/api/settings", json={"minimax_tts_url": "http://93.184.216.34"}
    )
    assert response.status_code == 422
