"""Single-worker release store and live notification broker."""

import asyncio
import hashlib
import hmac
import json
import os
import re
import shutil
import tempfile
import zipfile
from collections import deque
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
import websockets
from fastapi import (
    FastAPI,
    Form,
    HTTPException,
    Request,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET", "POST", "OPTIONS"], allow_headers=["Authorization", "Content-Type", "Last-Event-ID"])
SAFE_NAME = re.compile(r"[A-Za-z0-9._-]{1,180}")


def data_dir():
    return Path(os.getenv("CLOUD_DATA_DIR") or "./cloud_push/data")


def base_url(request):
    return (os.getenv("PUBLIC_BASE_URL", "").strip() or str(request.base_url)).rstrip(
        "/"
    )


def now():
    return datetime.now(UTC).isoformat()


@app.middleware("http")
async def authorize(request: Request, call_next):
    if request.method == "OPTIONS" and "access-control-request-method" in request.headers:
        return await call_next(request)
    path = request.url.path
    if path == "/brain" or path.startswith("/brain/"):
        token = os.getenv("BRAIN_ACCESS_TOKEN", "").strip()
        if token:
            scheme, _, supplied = request.headers.get("authorization", "").partition(" ")
            supplied = supplied if scheme.lower() == "bearer" else request.query_params.get("token", "")
            if not hmac.compare_digest(supplied.encode(), token.encode()):
                return JSONResponse(
                    {"detail": "Unauthorized"}, 401, headers={"WWW-Authenticate": "Bearer"}
                )
        return await call_next(request)
    admin = path.startswith("/api/admin/")
    if admin or path.startswith(("/updates/", "/api/push/stream", "/api/beta/")):
        token = os.getenv(
            "CLOUD_ADMIN_TOKEN" if admin else "CLOUD_CLIENT_TOKEN", ""
        ).strip()
        if admin and not token:
            return JSONResponse({"detail": "未配置 CLOUD_ADMIN_TOKEN"}, 503)
        scheme, _, supplied = request.headers.get("authorization", "").partition(" ")
        if token and (
            scheme.lower() != "bearer"
            or not hmac.compare_digest(supplied.encode(), token.encode())
        ):
            return JSONResponse(
                {"detail": "Unauthorized"}, 401, headers={"WWW-Authenticate": "Bearer"}
            )
    return await call_next(request)


def brain_upstream_url():
    return os.getenv("BRAIN_UPSTREAM_URL", "http://127.0.0.1:18765").rstrip("/")


@app.websocket("/brain/ws/events")
async def brain_events(websocket: WebSocket):
    token = os.getenv("BRAIN_ACCESS_TOKEN", "").strip()
    if token:
        scheme, _, supplied = websocket.headers.get("authorization", "").partition(" ")
        supplied = supplied if scheme.lower() == "bearer" else websocket.query_params.get("token", "")
        if not hmac.compare_digest(supplied.encode(), token.encode()):
            await websocket.close(code=1008)
            return
    await websocket.accept()
    ws_upstream = (
        brain_upstream_url().replace("http://", "ws://", 1).replace("https://", "wss://", 1)
        + "/ws/events"
    )
    try:
        async with websockets.connect(ws_upstream) as upstream:
            async def client_to_upstream():
                while True:
                    message = await websocket.receive()
                    if message["type"] == "websocket.disconnect":
                        return
                    if message.get("text") is not None:
                        await upstream.send(message["text"])
                    elif message.get("bytes") is not None:
                        await upstream.send(message["bytes"])

            async def upstream_to_client():
                async for message in upstream:
                    if isinstance(message, bytes):
                        await websocket.send_bytes(message)
                    else:
                        await websocket.send_text(message)

            tasks = {
                asyncio.create_task(client_to_upstream()),
                asyncio.create_task(upstream_to_client()),
            }
            done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
            for task in pending:
                task.cancel()
            await asyncio.gather(*pending, return_exceptions=True)
            for task in done:
                try:
                    task.result()
                except WebSocketDisconnect:
                    pass
    except (OSError, websockets.exceptions.WebSocketException):
        try:
            await websocket.close(code=1013)
        except RuntimeError:
            pass


@app.api_route("/brain", methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])
@app.api_route(
    "/brain/{path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
)
async def brain_http_proxy(path: str, request: Request):
    if request.method == "OPTIONS":
        return Response(status_code=204)
    upstream_url = f"{brain_upstream_url()}/{path}"
    if request.url.query:
        upstream_url += f"?{request.url.query}"
    headers = {
        name: value
        for name, value in request.headers.items()
        if name.lower() in {"content-type", "accept", "range", "authorization"}
    }
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(connect=10.0, read=60.0, write=30.0, pool=10.0)
        ) as client:
            upstream_response = await client.request(
                request.method,
                upstream_url,
                headers=headers,
                content=await request.body(),
            )
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.NetworkError):
        return JSONResponse({"detail": "远端东辰大脑暂未就绪"}, status_code=502)
    response_headers = {
        name: value
        for name, value in upstream_response.headers.items()
        if name.lower()
        in {"content-type", "content-disposition", "cache-control", "content-range", "accept-ranges"}
    }
    return Response(
        content=upstream_response.content,
        status_code=upstream_response.status_code,
        headers=response_headers,
    )


def append_event(record):
    root = data_dir()
    root.mkdir(parents=True, exist_ok=True)
    with (root / "events.jsonl").open("a", encoding="utf8") as log:
        log.write(json.dumps(record, ensure_ascii=False) + "\n")


class Broker:
    def __init__(self):
        self.queues = set()
        self.recent_events = deque(maxlen=20)
        self.lock = asyncio.Lock()

    async def publish(self, name, payload):
        event = (name, payload)
        await asyncio.to_thread(append_event, {"event": name, "data": payload})
        self.recent_events.append(event)
        for queue in self.queues:
            if queue.full():
                queue.get_nowait()
            queue.put_nowait(event)
        return len(self.queues)

    async def stream(self, last_id):
        queue = asyncio.Queue(maxsize=64)
        replay = False
        for event in self.recent_events:
            if replay:
                queue.put_nowait(event)
            replay = event[1]["id"] == last_id or replay
        self.queues.add(queue)
        try:
            yield ": connected\n\n"
            while True:
                try:
                    name, payload = await asyncio.wait_for(queue.get(), 20)
                except TimeoutError:
                    yield ": keepalive\n\n"
                    continue
                yield f"event: {name}\nid: {payload['id']}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
        finally:
            self.queues.discard(queue)


broker = Broker()


@app.get("/api/push/stream")
async def stream(request: Request):
    return StreamingResponse(
        broker.stream(request.headers.get("last-event-id")),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def manifest():
    try:
        return json.loads((data_dir() / "latest.json").read_text(encoding="utf8"))
    except FileNotFoundError:
        return {}


@app.get("/health")
def health():
    return {
        "ok": True,
        "latest_version": manifest().get("version"),
        "connected_clients": len(broker.queues),
        "ts": now(),
    }


@app.get("/updates/latest.json")
def latest(request: Request):
    result = manifest()
    if not result:
        raise HTTPException(404, "尚未发布版本")
    for entry in result["platforms"].values():
        url = urlsplit(entry.get("url") or "")
        if entry.get("artifact") or not url.scheme:
            filename = entry.get("artifact") or Path(url.path).name
            entry["url"] = f"{base_url(request)}/updates/artifacts/{filename}"
    return result


@app.get("/updates/mobile/latest.json")
def mobile_latest(request: Request):
    result = latest(request)
    platforms = result["platforms"]
    entry = platforms.get("mobile-web", {})
    apk_url = platforms.get("android-apk", {}).get("url")
    if not entry and not apk_url:
        raise HTTPException(404, "尚未发布移动端版本")
    return {
        "version": result.get("version"), "notes": result.get("notes", ""),
        "pub_date": result.get("pub_date"), "platform": "mobile-web",
        "available": bool(entry), "artifact_url": entry.get("url"),
        "web_url": entry.get("web_url") or f"{base_url(request)}/mobile/",
        "apk_url": apk_url, "apk_available": bool(apk_url),
    }


def _mobile_path(asset_path):
    root = (data_dir() / "mobile_web").resolve()
    candidate = (root / asset_path).resolve()
    if candidate != root and root not in candidate.parents:
        raise HTTPException(400, "无效路径")
    return root, candidate


@app.get("/mobile")
@app.get("/mobile/")
@app.get("/mobile/{asset_path:path}")
def mobile(asset_path: str = ""):
    root, path = _mobile_path(asset_path)
    if path.is_symlink():
        raise HTTPException(404, "文件不存在")
    if not path.is_file():
        path = root / "index.html"
    if not path.is_file():
        raise HTTPException(404, "移动端尚未发布")
    headers = {}
    name = path.name
    if name in {"index.html", "sw.js", "manifest.webmanifest"}:
        headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    elif "assets" in path.relative_to(root).parts:
        headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return FileResponse(path, headers=headers)


@app.get("/updates/artifacts/{filename}")
def artifact(filename: str):
    if not SAFE_NAME.fullmatch(filename) or filename in {".", ".."}:
        raise HTTPException(400, "无效文件名")
    path = data_dir() / "releases" / filename
    if path.is_symlink() or not path.is_file():
        raise HTTPException(404, "文件不存在")
    return FileResponse(path, filename=filename)


def _safe_tester(value):
    value = str(value or "unknown")
    return value if SAFE_NAME.fullmatch(value) else "unknown"


@app.post("/api/beta/telemetry")
async def receive_telemetry(request: Request):
    raw = await request.body()
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(413, "请求体过大")
    try:
        body = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise HTTPException(400, "JSON 无效") from exc
    if not isinstance(body, dict):
        raise HTTPException(400, "请求必须为对象")
    received = now()
    client = body.get("client") or {}
    submission_id = f"{datetime.now(UTC).strftime('%Y%m%d-%H%M%S')}-{uuid4().hex[:8]}"
    record = dict(body, submission_id=submission_id, received_at=received)
    root = data_dir() / "telemetry"
    root.mkdir(parents=True, exist_ok=True)
    with atomic_file(root / f"{submission_id}.json") as out:
        out.write(json.dumps(record, ensure_ascii=False).encode())
    summary = {"submission_id": submission_id, "received_at": received, "tester_id": _safe_tester(client.get("tester_id")), "app_version": str(client.get("app_version") or ""), "platform": str(client.get("platform") or ""), "counts": body.get("counts") or {}, "bytes": len(raw)}
    with (root / "index.jsonl").open("a", encoding="utf8") as out:
        out.write(json.dumps(summary, ensure_ascii=False) + "\n")
    return {"ok": True, "submission_id": submission_id, "received_at": received, "bytes": len(raw), "counts": body.get("counts") or {}}


def _telemetry_index():
    path = data_dir() / "telemetry" / "index.jsonl"
    if not path.exists():
        return []
    rows = []
    for line in path.read_text(encoding="utf8").splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return rows


@app.get("/api/admin/telemetry")
def telemetry_list(limit: int = 100, tester_id: str | None = None):
    rows = [row for row in reversed(_telemetry_index()) if not tester_id or row.get("tester_id") == tester_id]
    return {"total": len(rows), "items": rows[:max(1, min(limit, 1000))]}


@app.get("/api/admin/telemetry/export/merged")
def telemetry_merged_early(request: Request, format: str = "jsonl", kind: str = "all", since: str | None = None, tester_id: str | None = None):
    return telemetry_merged(request, format, kind, since, tester_id)


@app.get("/api/admin/telemetry/{submission_id}")
def telemetry_detail(submission_id: str):
    if not SAFE_NAME.fullmatch(submission_id):
        raise HTTPException(400, "无效 submission_id")
    path = data_dir() / "telemetry" / f"{submission_id}.json"
    if not path.is_file():
        raise HTTPException(404, "提交不存在")
    return json.loads(path.read_text(encoding="utf8"))


def telemetry_merged(request: Request, format: str = "jsonl", kind: str = "all", since: str | None = None, tester_id: str | None = None):
    records = []
    for summary in _telemetry_index():
        if tester_id and summary.get("tester_id") != tester_id:
            continue
        if since and str(summary.get("received_at", "")) < since:
            continue
        path = data_dir() / "telemetry" / f"{summary.get('submission_id')}.json"
        if not path.is_file():
            continue
        try:
            body = json.loads(path.read_text(encoding="utf8"))
        except (OSError, json.JSONDecodeError):
            continue
        td = body.get("training_data") or {}
        for name in ("recall_episodes", "dialogue_samples", "training_runs", "diagnostic_issues"):
            if kind != "all" and kind != name:
                continue
            for item in td.get(name) or []:
                records.append(dict(item, _kind=name, _tester_id=summary.get("tester_id"), _submission_id=summary.get("submission_id"), _app_version=summary.get("app_version"), _received_at=summary.get("received_at")))
    if format == "json":
        return {"exported_at": now(), "submissions_count": len(_telemetry_index()), "record_count": len(records), "records": records}
    if format != "jsonl":
        raise HTTPException(400, "format 无效")
    payload = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in records)
    return Response(payload, media_type="application/x-ndjson", headers={"Content-Disposition": 'attachment; filename="dongchen-beta-merged.jsonl"'})


@contextmanager
def atomic_file(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            yield tmp
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def save_release(source, metadata, platform, entry):
    root = data_dir()
    existing = manifest()
    platforms = (
        dict(existing.get("platforms", {}))
        if existing.get("version") == metadata.get("version")
        else {}
    )
    platforms[platform] = entry
    with atomic_file(root / "releases" / entry["artifact"]) as out:
        digest = hashlib.sha256() if not entry["signature"] else None
        while chunk := source.read(1024 * 1024):
            out.write(chunk)
            if digest:
                digest.update(chunk)
        if digest:
            entry["signature"] = f"sha256:{digest.hexdigest()}"
    with atomic_file(root / "latest.json") as out:
        out.write(
            json.dumps(dict(metadata, platforms=platforms), ensure_ascii=False).encode()
        )


@app.post("/api/admin/releases")
async def release(
    request: Request,
    file: UploadFile,
    version: str = Form(..., pattern=r"^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$"),
    signature: str = Form(""),
    notes: str = Form(""),
    platform: str = Form("darwin-aarch64", pattern=r"^[a-z0-9_-]{3,40}$"),
    mandatory: bool = Form(False),
):
    suffix = next(
        (
            ext
            for ext in (
                ".app.tar.gz",
                ".nsis.zip",
                ".msi.zip",
                ".tar.gz",
                ".dmg",
                ".exe",
                ".msi",
                ".zip",
                ".apk",
            )
            if (file.filename or "").endswith(ext)
        ),
        ".app.tar.gz",
    )
    filename = f"Dongchen-Advisor-{version}-{platform}{suffix}"
    if platform not in ("mobile-web", "android-apk") and not signature.strip():
        raise HTTPException(422, "签名为空")
    if not SAFE_NAME.fullmatch(filename):
        raise HTTPException(422, "签名为空或文件名过长")
    base = base_url(request)
    manifest_url = f"{base}/updates/latest.json"
    entry = {
        "signature": signature.strip(),
        "artifact": filename,
        "url": f"{base}/updates/artifacts/{filename}",
    }
    async with broker.lock:
        metadata = {"version": version, "notes": notes, "pub_date": now()}
        await asyncio.to_thread(save_release, file.file, metadata, platform, entry)
        if platform == "mobile-web" and (file.filename or "").endswith(".zip"):
            release_path = data_dir() / "releases" / filename
            with tempfile.TemporaryDirectory(dir=data_dir()) as temp_name:
                temp_root = Path(temp_name)
                try:
                    with zipfile.ZipFile(release_path) as archive:
                        for member in archive.infolist():
                            target = (temp_root / member.filename).resolve()
                            if member.filename.startswith(("/", "\\")) or (temp_root not in target.parents and target != temp_root):
                                raise HTTPException(400, "ZIP 路径无效")
                            if member.external_attr >> 16 & 0o170000 == 0o120000:
                                raise HTTPException(400, "ZIP 符号链接不允许")
                        archive.extractall(temp_root)
                except zipfile.BadZipFile as exc:
                    raise HTTPException(400, "ZIP 无效") from exc
                extracted = temp_root / "dist"
                if not extracted.is_dir():
                    extracted = temp_root
                mobile_root = data_dir() / "mobile_web"
                backup = data_dir() / "mobile_web.previous"
                if mobile_root.exists():
                    shutil.rmtree(backup, ignore_errors=True)
                    os.replace(mobile_root, backup)
                os.replace(extracted, mobile_root)
                shutil.rmtree(backup, ignore_errors=True)
            entry["web_url"] = f"{base}/mobile/"
            with atomic_file(data_dir() / "latest.json") as out:
                existing = manifest()
                platforms = dict(existing.get("platforms", {}))
                platforms[platform] = entry
                out.write(json.dumps(dict(metadata, platforms=platforms), ensure_ascii=False).encode())
        count = await broker.publish(
            "release_available",
            dict(
                metadata, id=uuid4().hex, manifest_url=manifest_url, mandatory=mandatory,
                platform=platform, mobile_url=entry.get("web_url")
            ),
        )
    return {
        "ok": True,
        "version": version,
        "platform": platform,
        "artifact": filename,
        "manifest_url": manifest_url,
        "notified_clients": count,
    }


class Push(BaseModel):
    title: str
    message: str
    speak: bool = True
    category: str = "cloud"
    priority: int = 75


@app.post("/api/admin/push")
async def push(body: Push):
    payload = dict(body.model_dump(), id=uuid4().hex, created_at=now())
    count = await broker.publish("message", payload)
    return {"ok": True, "id": payload["id"], "notified_clients": count}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
