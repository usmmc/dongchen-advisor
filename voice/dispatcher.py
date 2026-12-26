import asyncio
import inspect
import sqlite3
import time
from collections import deque
from contextlib import suppress
from datetime import datetime
from uuid import uuid4

from core import db
from modules import reminders
from voice import tts
from voice.persona import SCENE_LIMITS
from voice.scripts import spoken_summary

PRIORITY = {"audition": 95, "chat": 90, "reminder": 70, "greeting": 50, "briefing": 40}
SCENES = set(PRIORITY)


class VoiceDispatcher:
    PRIORITY = PRIORITY
    SCENES = SCENES

    def __init__(
        self,
        broadcast=None,
        client=None,
        max_prefetch_concurrency: int = 2,
        dedup_window_sec: float = 3.0,
    ):
        self.broadcast = broadcast
        self.client = client
        self.muted = False
        with suppress(sqlite3.Error):
            self.muted = db.get("voice_muted") == "true"
        self.generation = self._seq = 0
        self.active_job = None
        self.queue = []
        self.recent_jobs = deque(maxlen=12)
        self._prefetch_tasks = {}
        self._slots = asyncio.Semaphore(max(1, max_prefetch_concurrency))
        self._dedup = {}
        self.dedup_window_sec = dedup_window_sec
        self.stats = dict.fromkeys(
            (
                "dispatched",
                "cancelled",
                "cache_hits",
                "cache_misses",
                "degraded",
                "dedup_skipped",
                "suppressed",
            ),
            0,
        )

    async def _emit(self, event, **data):
        if self.broadcast:
            result = self.broadcast("voice_dispatch", {"event": event, **data})
            if inspect.isawaitable(result):
                await result

    def _depth(self):
        return {
            "queue_depth": len(self.queue),
            "prefetch_inflight": sum(
                not t.done() for tasks in self._prefetch_tasks.values() for t in tasks
            ),
        }

    def _record(self, res):
        self.stats["cache_hits" if res.get("cached") else "cache_misses"] += 1
        self.stats["degraded"] += int(res.get("degraded", False))

    def _stop(self, job, status):
        job["status"] = status
        if job is self.active_job:
            self.active_job = None
        else:
            self.queue.remove(job)
        cancelled_tasks = []
        for task in self._prefetch_tasks.get(job["job_id"], ()):
            task.cancel()
            cancelled_tasks.append(task)
        if status == "cancelled":
            self.stats["cancelled"] += 1
        return cancelled_tasks

    def _jobs(self):
        return ([self.active_job] if self.active_job else []) + self.queue

    async def dispatch(
        self,
        lines,
        scene="chat",
        *,
        priority=None,
        interrupt=None,
        allow_cache=True,
        respect_dnd=False,
        source="api",
    ) -> dict:
        if scene not in SCENES:
            raise ValueError("未知语音场景")
        if isinstance(lines, str):
            lines = [lines]
        lines = [x.strip() for x in lines if isinstance(x, str) and x.strip()][:10]
        if not lines:
            raise ValueError("文本不能为空")
        prio = PRIORITY.get(scene, 50) if priority is None else priority
        active = self.active_job
        if interrupt is None:
            interrupt = scene in ("audition", "chat") or (
                scene == "reminder" and (not active or prio > active["priority"])
            )
        reason = (
            "muted"
            if self.muted
            else "dnd"
            if respect_dnd and reminders.quiet(datetime.now())
            else None
        )
        key = (scene, lines[0])
        dedup = len(lines) == 1 and scene != "audition" and allow_cache and not reason
        now = time.monotonic()
        self._dedup = {
            k: v
            for k, v in self._dedup.items()
            if now - v[0] < self.dedup_window_sec and v[1]["status"] != "cancelled"
        }
        if dedup and key in self._dedup:
            self.stats["dedup_skipped"] += 1
            return {**self._dedup[key][1], "deduplicated": True, **self._depth()}
        cancelled = []
        if not reason and interrupt and (active is None or prio >= active["priority"]):
            self.generation += 1
            cancelled_tasks = []
            for old in self._jobs():
                if old["priority"] <= prio:
                    cancelled_tasks.extend(self._stop(old, "cancelled"))
                    cancelled.append(old["job_id"])
                else:
                    old["generation"] = self.generation
            if cancelled_tasks:
                await asyncio.gather(*cancelled_tasks, return_exceptions=True)
        tts_scene = "greeting" if scene == "audition" else scene
        items = [
            (
                tts.text_only(line, tts_scene, reason) | {"status": "ready"}
                if reason
                else {
                    "status": "pending",
                    "text": spoken_summary(line, SCENE_LIMITS[tts_scene]),
                    "audio_url": None,
                }
            )
            for line in lines
        ]
        self._seq += 1
        jid = uuid4().hex
        job = {
            "job_id": jid,
            "seq": self._seq,
            "source": source,
            "generation": self.generation,
            "scene": scene,
            "priority": prio,
            "interrupt": interrupt,
            "muted": self.muted,
            "suppressed": bool(reason),
            "reason": reason,
            "deduplicated": False,
            "status": "suppressed",
            "items": items,
        }
        self.recent_jobs.appendleft(job)
        if reason:
            self.stats["suppressed"] += 1
            job.update(self._depth())
            await self._emit("suppressed", **job)
            return job
        # Reserve the slot before network I/O so a concurrent interrupt can supersede it.
        if not self.active_job:
            job["status"] = "active"
            self.active_job = job
        else:
            job["status"] = "queued"
            self.queue.append(job)
            self.queue.sort(key=lambda j: (-j["priority"], j["seq"]))
        for old_id in cancelled:
            await self._emit("cancelled", job_id=old_id)
        if job["status"] in ("active", "queued"):
            res = await tts.synthesize(
                lines[0], tts_scene, allow_cache=allow_cache, client=self.client
            )
            self._record(res)
            if job["status"] in ("active", "queued"):
                items[0] = {**res, "status": "ready"}
                self.stats["dispatched"] += 1
                if dedup:
                    self._dedup[key] = (time.monotonic(), job)
                for index, line in enumerate(lines[1:], 1):
                    task = asyncio.create_task(
                        self._prefetch(job, index, line, tts_scene, allow_cache)
                    )
                    self._prefetch_tasks.setdefault(jid, set()).add(task)
                    task.add_done_callback(lambda t: self._finished(jid, t))
                job.update(self._depth())
                await self._emit("dispatched", **job)
        job.update(self._depth())
        return job

    def _finished(self, jid, task):
        tasks = self._prefetch_tasks.get(jid)
        if tasks is None:
            return
        tasks.discard(task)
        if not tasks:
            del self._prefetch_tasks[jid]
        with suppress(asyncio.CancelledError, Exception):
            task.exception()

    async def _prefetch(self, job, index, line, scene, allow_cache):
        async with self._slots:
            res = await tts.synthesize(
                line, scene, allow_cache=allow_cache, client=self.client
            )
            if (
                job["status"] not in ("active", "queued")
                or job["generation"] != self.generation
            ):
                return
            self._record(res)
            item = job["items"][index]
            item.update(res, status="ready")
            await self._emit(
                "prefetch_ready", job_id=job["job_id"], index=index, item=item
            )

    async def _advance(self):
        if not self.active_job and self.queue:
            job = self.active_job = self.queue.pop(0)
            job["status"] = "active"
            await self._emit("activated", job_id=job["job_id"], items=job["items"])
        return {
            "active_job_id": self.active_job["job_id"] if self.active_job else None,
            "queue_depth": len(self.queue),
        }

    async def complete(self, job_id: str) -> dict:
        for job in self._jobs():
            if job["job_id"] == job_id:
                await asyncio.gather(
                    *self._stop(job, "completed"), return_exceptions=True
                )
                state = await self._advance()
                await self._emit("completed", job_id=job_id)
                return {"job_id": job_id, "status": "completed", **state}
        return await self._advance()

    async def cancel(self, job_id: str | None = None, scene: str | None = None) -> dict:
        matches = [
            j
            for j in self._jobs()
            if (job_id is None or j["job_id"] == job_id)
            and (scene is None or j["scene"] == scene)
        ]
        cancelled_tasks = []
        for job in matches:
            cancelled_tasks.extend(self._stop(job, "cancelled"))
        if cancelled_tasks:
            await asyncio.gather(*cancelled_tasks, return_exceptions=True)
        for job in matches:
            await self._emit("cancelled", job_id=job["job_id"])
        return {"cancelled_count": len(matches), **await self._advance()}

    async def set_muted(self, muted: bool) -> dict:
        self.muted = bool(muted)
        with suppress(sqlite3.Error):
            db.put("voice_muted", "true" if self.muted else "false")
        if self.muted:
            cancelled_tasks = []
            for task_set in self._prefetch_tasks.values():
                for task in task_set:
                    task.cancel()
                    cancelled_tasks.append(task)
            if cancelled_tasks:
                await asyncio.gather(*cancelled_tasks, return_exceptions=True)
        await self._emit("mute_changed", muted=self.muted)
        return {"muted": self.muted}

    def snapshot(self) -> dict:
        return dict(
            muted=self.muted,
            generation=self.generation,
            active_job=self.active_job,
            queued_jobs=list(self.queue),
            recent_jobs=list(self.recent_jobs),
            stats=self.stats.copy(),
            tts=tts.status(),
            **self._depth(),
        )

    async def shutdown(self):
        tasks = [t for group in self._prefetch_tasks.values() for t in group]
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._prefetch_tasks.clear()
