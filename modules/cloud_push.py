"""Live cloud notifications and read-only OTA manifest checks."""

import asyncio
import json
import os
import platform
import re
import sys
from collections import deque
from datetime import UTC, datetime
from uuid import uuid4

import httpx

from core import config


def current_updater_platform() -> str:
    override = os.getenv("DONGCHEN_UPDATER_PLATFORM", "").strip()
    if override:
        return override
    os_name = {
        "win32": "windows",
        "darwin": "darwin",
        "linux": "linux",
    }.get(sys.platform, sys.platform)
    machine = platform.machine().lower()
    arch = {
        "arm64": "aarch64",
        "aarch64": "aarch64",
        "amd64": "x86_64",
        "x86_64": "x86_64",
    }.get(machine, machine)
    return f"{os_name}-{arch}"


def semver_key(version: str) -> tuple:
    match = re.fullmatch(
        r"v?([0-9]+)\.([0-9]+)\.([0-9]+)(?:-([a-zA-Z0-9.-]+))?", version.strip()
    )
    if not match:
        raise ValueError("无效版本号")
    pre = match[4] or ""
    parts = tuple((0, int(p)) if p.isdigit() else (1, p) for p in pre.split(".") if p)
    return (int(match[1]), int(match[2]), int(match[3]), int(not pre), parts)


def is_newer_version(latest: str, current: str) -> bool:
    try:
        return semver_key(latest) > semver_key(current)
    except (ValueError, AttributeError):
        return False


def resolve_server_url() -> str:
    return str(config.env.get("CLOUD_PUSH_URL") or "").strip().rstrip("/")


def resolve_manifest_url() -> str:
    base = resolve_server_url()
    return str(config.env.get("UPDATE_MANIFEST_URL") or "").strip() or (
        f"{base}/updates/latest.json" if base else ""
    )


def headers():
    token = str(config.env.get("CLOUD_PUSH_TOKEN") or "").strip()
    return {"Authorization": f"Bearer {token}"} if token else {}


def parse_sse_lines(lines):
    name, event_id, data = "message", "", []
    for line in lines:
        line = line.rstrip("\r\n")
        if not line:
            if data:
                try:
                    payload = json.loads("\n".join(data))
                except ValueError:
                    payload = None
                if isinstance(payload, dict):
                    if event_id:
                        payload.setdefault("id", event_id)
                    yield name, payload
            name, event_id, data = "message", "", []
            continue
        field, _, value = line.partition(":")
        value = value.removeprefix(" ")
        if field == "event":
            name = value or "message"
        elif field == "id":
            event_id = value
        elif field == "data":
            data.append(value)


def now():
    return datetime.now(UTC).isoformat()


class CloudPushClient:
    def __init__(self, broadcast=None, dispatcher=None, client=None):
        self.broadcast = broadcast
        self.dispatcher = dispatcher
        self.client = client
        self.connected = False
        self.last_event_at: str | None = None
        self.last_error: str | None = None
        self.latest_release: dict | None = None
        self.recent_pushes = deque(maxlen=20)
        self._task: asyncio.Task | None = None
        self._stop = asyncio.Event()
        self._wake = asyncio.Event()
        self._last_id = None

    def start(self):
        if self._task is None or self._task.done():
            self._stop.clear()
            self._task = asyncio.create_task(self._run())

    def reconfigure(self):
        task = self._task
        if task and not task.done():
            task.get_loop().call_soon_threadsafe(self._wake.set)

    async def shutdown(self):
        self._stop.set()
        self._wake.set()
        if self._task:
            await self._task
            self._task = None

    async def _run(self):
        while not self._stop.is_set():
            self._wake.clear()
            self._last_id = self.last_error = None
            worker = asyncio.create_task(self._subscribe())
            try:
                await self._wake.wait()
            finally:
                worker.cancel()
                await asyncio.gather(worker, return_exceptions=True)
                self.connected = False

    async def _subscribe(self):
        delay = 2
        while True:
            try:
                base = resolve_server_url()
                if not base or not config.enabled("cloud_push"):
                    return
                if self.client is None:
                    timeout = httpx.Timeout(
                        connect=10.0, read=None, write=10.0, pool=10.0
                    )
                    async with httpx.AsyncClient(timeout=timeout) as client:
                        await self._stream(client, base)
                else:
                    await self._stream(self.client, base)
                self.last_error = "推送连接已断开"
            except (
                httpx.HTTPError,
                OSError,
                ValueError,
                RuntimeError,
                KeyError,
                TypeError,
            ) as exc:
                self.last_error = f"推送连接失败 ({type(exc).__name__})"
            finally:
                self.connected = False
            await asyncio.sleep(delay)
            delay = min(30, delay * 2)

    async def _stream(self, client, base):
        auth = headers()
        if self._last_id:
            auth["Last-Event-ID"] = self._last_id
        async with client.stream(
            "GET", base + "/api/push/stream", headers=auth
        ) as response:
            response.raise_for_status()
            self.connected = True
            self.last_error = None
            frame = []
            async for line in response.aiter_lines():
                if line.startswith(":"):
                    continue
                frame.append(line)
                if not line:
                    for name, payload in parse_sse_lines(frame):
                        if name in {"message", "release_available"}:
                            await self.handle_event(name, payload)
                            self._last_id = payload.get("id")
                    frame.clear()

    async def handle_event(self, event_name: str, payload: dict) -> dict:
        timestamp = self.last_event_at = now()
        if event_name == "release_available":
            result = dict(
                payload,
                current_version=config.APP_VERSION,
                has_update=is_newer_version(
                    payload.get("version", ""), config.APP_VERSION
                ),
                manifest_url=payload.get("manifest_url") or resolve_manifest_url(),
                received_at=timestamp,
            )
            self.latest_release = result
            if self.broadcast:
                await self.broadcast("cloud_update", result)
            return result
        if event_name != "message":
            return {}
        msg = str(payload.get("message") or "")
        priority = int(payload.get("priority", 75))
        result = {
            "id": payload.get("id") or uuid4().hex,
            "title": payload.get("title") or "云端推送",
            "message": msg,
            "speak": payload.get("speak", True) is True,
            "category": payload.get("category") or "cloud",
            "priority": priority,
            "created_at": payload.get("created_at") or timestamp,
        }
        self.recent_pushes.append(result)
        if self.broadcast:
            await self.broadcast("cloud_push", result)
        if result["speak"] and self.dispatcher and msg:
            await self.dispatcher.dispatch(
                msg,
                scene="reminder",
                priority=priority,
                respect_dnd=True,
                source="cloud_push",
            )
        return result

    async def check_update(self, manifest_url: str | None = None, client=None) -> dict:
        url = manifest_url or resolve_manifest_url()
        target_key = current_updater_platform()
        result = {
            "ok": False,
            "has_update": False,
            "current_version": config.APP_VERSION,
            "latest_version": None,
            "notes": "",
            "pub_date": None,
            "manifest_url": url,
            "platform": target_key,
            "platform_url": None,
            "signature_present": False,
            "error": None,
        }
        if not url:
            result["error"] = "尚未配置云端推送服务或更新清单地址"
            return result
        try:
            client = client or self.client
            if client is None:
                async with httpx.AsyncClient(timeout=10.0) as session:
                    response = await session.get(url, headers=headers())
            else:
                response = await client.get(url, headers=headers())
            response.raise_for_status()
            data = response.json()
            version = data["version"].strip()
            semver_key(version)
            platforms = data.get("platforms", {})
            platform_entry = platforms.get(target_key)
            if platform_entry is None:
                os_prefix = target_key.partition("-")[0] + "-"
                platform_entry = next(
                    (
                        entry
                        for key, entry in platforms.items()
                        if key.startswith(os_prefix) and isinstance(entry, dict)
                    ),
                    {},
                )
            if not isinstance(platform_entry, dict):
                platform_entry = {}
            result.update(
                ok=True,
                latest_version=version,
                has_update=is_newer_version(version, config.APP_VERSION),
                notes=data.get("notes") or "",
                pub_date=data.get("pub_date"),
                platform_url=platform_entry.get("url"),
                signature_present=bool(platform_entry.get("signature")),
            )
        except httpx.HTTPStatusError as exc:
            result["error"] = f"更新清单请求失败 (HTTP {exc.response.status_code})"
        except (
            httpx.HTTPError,
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
        ) as exc:
            result["error"] = f"无法读取更新清单 ({type(exc).__name__})"
        return result

    async def simulate_push(
        self,
        kind: str = "message",
        title: str = "云端测试推送",
        message: str = "先生，云端推送通道工作正常。",
        version: str = "0.2.1",
        notes: str = "云端推送联调测试版本",
        speak: bool = True,
    ) -> dict:
        payload = (
            {"version": version, "notes": notes, "pub_date": now(), "mandatory": False}
            if kind == "release_available"
            else {"title": title, "message": message, "speak": speak}
        )
        return await self.handle_event(kind, dict(payload, id=uuid4().hex))

    def status(self) -> dict:
        return {
            "enabled": config.enabled("cloud_push"),
            "connected": self.connected,
            "server_url": resolve_server_url(),
            "manifest_url": resolve_manifest_url(),
            "current_version": config.APP_VERSION,
            "last_event_at": self.last_event_at,
            "last_error": self.last_error,
            "latest_release": self.latest_release,
            "recent_pushes": list(self.recent_pushes),
        }
