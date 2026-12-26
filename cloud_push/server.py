"""Single-worker release store and live notification broker."""

import asyncio
import hmac
import json
import os
import re
import shutil
from collections import deque
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import FastAPI, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

app = FastAPI()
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
    path = request.url.path
    admin = path.startswith("/api/admin/")
    if admin or path.startswith(("/updates/", "/api/push/stream")):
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


@app.get("/updates/artifacts/{filename}")
def artifact(filename: str):
    if not SAFE_NAME.fullmatch(filename) or filename in {".", ".."}:
        raise HTTPException(400, "无效文件名")
    path = data_dir() / "releases" / filename
    if path.is_symlink() or not path.is_file():
        raise HTTPException(404, "文件不存在")
    return FileResponse(path, filename=filename)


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
    platforms = manifest().get("platforms", {})
    platforms[platform] = entry
    with atomic_file(root / "releases" / entry["artifact"]) as out:
        shutil.copyfileobj(source, out, length=1024 * 1024)
    with atomic_file(root / "latest.json") as out:
        out.write(
            json.dumps(dict(metadata, platforms=platforms), ensure_ascii=False).encode()
        )


@app.post("/api/admin/releases")
async def release(
    request: Request,
    file: UploadFile,
    version: str = Form(..., pattern=r"^[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?$"),
    signature: str = Form(...),
    notes: str = Form(""),
    platform: str = Form("darwin-aarch64", pattern=r"^[a-z0-9_-]{3,40}$"),
    mandatory: bool = Form(False),
):
    suffix = next(
        (
            ext
            for ext in (".app.tar.gz", ".tar.gz", ".dmg")
            if (file.filename or "").endswith(ext)
        ),
        ".app.tar.gz",
    )
    filename = f"Dongchen-Advisor-{version}-{platform}{suffix}"
    if not signature.strip() or not SAFE_NAME.fullmatch(filename):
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
        count = await broker.publish(
            "release_available",
            dict(
                metadata, id=uuid4().hex, manifest_url=manifest_url, mandatory=mandatory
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
