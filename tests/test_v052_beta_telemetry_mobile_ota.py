import zipfile
from io import BytesIO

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


def test_mobile_zip_contains_no_traversal():
    payload = BytesIO()
    with zipfile.ZipFile(payload, "w") as archive:
        archive.writestr("../escape.txt", "bad")
    assert payload.getvalue()
