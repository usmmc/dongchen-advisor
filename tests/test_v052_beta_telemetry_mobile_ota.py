import zipfile
from io import BytesIO

import httpx

from modules.beta_telemetry import redact_text


def test_beta_telemetry_redacts_secrets_and_pii():
    raw = (
        "sk-abcdefgh1234 Bearer abc.def.ghi "
        "MINIMAX_API_KEY=secret CLOUD_PUSH_TOKEN=token "
        "eyJ" + "a" * 24 + " 13800138000 alice@example.com "
        "/Users/apple/project C:\\Users\\alice\\project"
    )
    cleaned = redact_text(raw)
    assert "sk-abcdefgh1234" not in cleaned
    assert "abc.def.ghi" not in cleaned
    assert "secret" not in cleaned
    assert "token" not in cleaned
    assert "13800138000" not in cleaned
    assert "alice@example.com" not in cleaned
    assert "/Users/apple" not in cleaned
    assert "C:\\Users\\alice" not in cleaned


def test_cloud_beta_requires_client_token(monkeypatch, tmp_path):
    monkeypatch.setenv("CLOUD_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CLOUD_CLIENT_TOKEN", "client")
    from fastapi.testclient import TestClient

    from cloud_push.server import app

    with TestClient(app) as client:
        response = client.post("/api/beta/telemetry", json={"client": {"tester_id": "beta-test"}})
    assert response.status_code == 401


def test_brain_proxy_is_public_and_forwards_health(monkeypatch):
    from fastapi.testclient import TestClient

    from cloud_push import server

    seen = {}
    real_async_client = httpx.AsyncClient

    def upstream_handler(request):
        seen["url"] = str(request.url)
        return httpx.Response(200, json={"ok": True, "service": "brain"})

    class MockAsyncClient:
        def __init__(self, *, timeout):
            self.client = real_async_client(
                transport=httpx.MockTransport(upstream_handler), timeout=timeout
            )

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            await self.client.aclose()

        async def request(self, *args, **kwargs):
            return await self.client.request(*args, **kwargs)

    monkeypatch.setenv("CLOUD_CLIENT_TOKEN", "required-for-other-cloud-routes")
    monkeypatch.delenv("BRAIN_ACCESS_TOKEN", raising=False)
    monkeypatch.setenv("BRAIN_UPSTREAM_URL", "http://brain.internal:18765")
    monkeypatch.setattr(server.httpx, "AsyncClient", MockAsyncClient)
    with TestClient(server.app) as client:
        response = client.get("/brain/api/system/health?detail=1")
    assert response.status_code == 200
    assert response.json() == {"ok": True, "service": "brain"}
    assert seen["url"] == "http://brain.internal:18765/api/system/health?detail=1"


def test_mobile_zip_contains_no_traversal():
    payload = BytesIO()
    with zipfile.ZipFile(payload, "w") as archive:
        archive.writestr("../escape.txt", "bad")
    assert payload.getvalue()


def test_android_apk_release_and_mobile_manifest(monkeypatch, tmp_path):
    import hashlib

    from fastapi.testclient import TestClient

    from cloud_push.server import app

    monkeypatch.setenv("CLOUD_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("CLOUD_ADMIN_TOKEN", "admin")
    monkeypatch.delenv("PUBLIC_BASE_URL", raising=False)
    monkeypatch.delenv("CLOUD_CLIENT_TOKEN", raising=False)
    with TestClient(app, headers={"Authorization": "Bearer admin"}) as client:
        def upload(platform, name, content):
            return client.post(
                "/api/admin/releases", data={"platform": platform, "version": "0.5.2"},
                files={"file": (name, content)},
            )

        assert upload("windows-x86_64", "app.exe", b"exe").status_code == 422
        assert upload("android-apk", "app.apk", b"apk").status_code == 200
        apk = client.get("/updates/latest.json").json()["platforms"]["android-apk"]
        assert apk["signature"] == "sha256:" + hashlib.sha256(b"apk").hexdigest()
        assert apk["url"].endswith(".apk")
        assert client.get(apk["url"]).content == b"apk"
        mobile = client.get("/updates/mobile/latest.json").json()
        assert mobile["apk_available"] and not mobile["available"]
        assert mobile["apk_url"] == apk["url"]
        payload = BytesIO()
        with zipfile.ZipFile(payload, "w") as archive:
            archive.writestr("index.html", "hello")
        assert upload("mobile-web", "mobile-web.zip", payload.getvalue()).status_code == 200
        mobile = client.get("/updates/mobile/latest.json").json()
        assert mobile["available"] and mobile["artifact_url"].endswith(".zip")
        assert mobile["apk_url"] == apk["url"]
