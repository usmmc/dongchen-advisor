import asyncio
import os
from contextlib import asynccontextmanager, suppress
from datetime import datetime
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from core import config, cost, db, runtime_hooks
from core.settings import _valid_url
from core.settings import router as settings_router
from core.ws import Hub
from memory import neuro_engine
from memory.router import router as memory_router
from memory.training_api import router as training_router
from modules import (
    beta_telemetry,
    life_advisor,
    news_advisor,
    shopping_advisor,
    sysadmin,
    task_router,
)
from modules import health as health_module
from modules.briefing import Briefing
from modules.cloud_push import CloudPushClient
from modules.reminders import Action, Engine, Rule, find, parse_ics_events, quiet, rows
from modules.telemetry import Health
from voice import tts
from voice.chat import ChatRequest
from voice.chat import reply as chat_reply
from voice.dispatcher import VoiceDispatcher
from voice.router import router as voice_router

hub = Hub()


@asynccontextmanager
async def lifespan(app):
    loop = asyncio.get_running_loop()
    db.init()
    neuro_engine.sync_legacy_memories()
    async with httpx.AsyncClient(timeout=5.0) as client:
        health = app.state.health = Health(client)
        engine = app.state.engine = Engine(hub.broadcast)
        briefing = app.state.briefing = Briefing(health, engine)

        async def telemetry():
            if hub.clients:
                await hub.broadcast("telemetry", await health.read(live=True))

        app.state.voice_dispatcher = VoiceDispatcher(hub.broadcast, client=client)
        engine.start()
        engine.scheduler.add_job(telemetry, "interval", seconds=3)

        async def consolidate():
            await asyncio.to_thread(neuro_engine.run_sleep_consolidation)
            if _memory_auto_enabled():
                from memory.trainer import run_autonomous_training_cycle
                await asyncio.to_thread(run_autonomous_training_cycle, mode='sleep')

        async def _auto_memory_trainer_loop():
            from memory.trainer import run_autonomous_training_cycle
            await asyncio.sleep(45)
            if not _memory_auto_enabled():
                while True:
                    await asyncio.sleep(300)
                    if _memory_auto_enabled(): break
            interval=max(5,min(720,config.number('MEMORY_TRAIN_INTERVAL_MIN',15,5)))
            with db.connect() as con:
                row=con.execute('SELECT started_at FROM mem_training_runs ORDER BY started_at DESC LIMIT 1').fetchone()
            due=True
            if row:
                try:
                    from datetime import UTC
                    elapsed=(datetime.now(UTC)-datetime.fromisoformat(row[0])).total_seconds()/60
                    due=elapsed>=interval
                except (ValueError,TypeError): pass
            if due:
                await asyncio.to_thread(run_autonomous_training_cycle, mode='auto', intensity='eco')
            while True:
                await asyncio.sleep(interval*60)
                if _memory_auto_enabled():
                    await asyncio.to_thread(run_autonomous_training_cycle, mode='auto')

        def _memory_auto_enabled():
            return str(config.value('MEMORY_AUTO_TRAIN','true')).lower() not in {'0','no','false','off'}

        async def evaluate_triggers():
            cached = briefing.cached if isinstance(briefing.cached, dict) else {}
            upcoming = [
                str(item.get("title") or "")
                for item in rows()
                if item.get("enabled")
            ]
            ctx = {
                "city": cached.get("city") or "",
                "weather_condition": cached.get("weatherCondition") or "",
                "temperature_c": cached.get("temperatureC"),
                "upcoming_titles": " ".join(upcoming[:10]),
                "local_hour": datetime.now().hour,
            }
            await neuro_engine.dispatch_due_anticipations(
                ctx,
                broadcast=hub.broadcast,
                voice_dispatcher=app.state.voice_dispatcher,
                quiet=quiet(datetime.now()),
            )

        consolidate_at = config.clock("SLEEP_CONSOLIDATE_TIME", "03:15")
        engine.scheduler.add_job(
            consolidate,
            "cron",
            hour=consolidate_at.hour,
            minute=consolidate_at.minute,
            id="sleep-consolidation",
            replace_existing=True,
        )
        engine.scheduler.add_job(
            evaluate_triggers,
            "interval",
            minutes=15,
            id="proactive-evaluation",
            replace_existing=True,
        )
        engine.scheduler.add_job(
            health.probe,
            "interval",
            seconds=30,
            next_run_time=datetime.now().astimezone(),
        )
        async def auto_beta_submit():
            if beta_telemetry.is_auto_enabled() and beta_telemetry.resolve_server_url():
                await beta_telemetry.submit_bundle()
        engine.scheduler.add_job(auto_beta_submit, "interval", hours=6, id="beta-telemetry-auto-submit", replace_existing=True)
        app.state.cloud_push = CloudPushClient(
            hub.broadcast, dispatcher=app.state.voice_dispatcher
        )
        app.state.cloud_push.start()

        def _on_cloud_changed():
            app.state.cloud_push.reconfigure()

        def _on_city_changed():
            briefing.expires = 0

        def _on_training_updated():
            payload=getattr(runtime_hooks,'_training_payload',None) or {}
            try:loop.call_soon_threadsafe(lambda:asyncio.create_task(hub.broadcast('memory_training_updated',payload)))
            except RuntimeError:pass

        def _on_memory_updated():
            payload = getattr(
                runtime_hooks,
                "_memory_updated_payload",
                None,
            ) or {"action": "changed", "count": 1}

            def broadcast():
                asyncio.create_task(hub.broadcast("memory_updated", payload))

            try:
                loop.call_soon_threadsafe(broadcast)
            except RuntimeError:
                pass

        runtime_hooks.clear()
        runtime_hooks.register("cloud_push_config_changed", _on_cloud_changed)
        runtime_hooks.register("city_changed", _on_city_changed)
        runtime_hooks.register("memory_updated", _on_memory_updated)
        runtime_hooks.register("memory_training_updated", _on_training_updated)

        async def _boot_tts_warmup():
            await asyncio.sleep(18)
            if not config.enabled("TTS_WARMUP_ON_BOOT") or not tts.api_key():
                return
            await tts.warmup_golden_phrases(client=client, limit=8)

        training_task=asyncio.create_task(_auto_memory_trainer_loop())
        warmup_task = (
            asyncio.create_task(_boot_tts_warmup())
            if config.enabled("TTS_WARMUP_ON_BOOT")
            else None
        )
        try:
            yield
        finally:
            if warmup_task is not None and not warmup_task.done():
                warmup_task.cancel()
                with suppress(asyncio.CancelledError):
                    await warmup_task
            training_task.cancel()
            with suppress(asyncio.CancelledError): await training_task
            runtime_hooks.clear()
            await app.state.cloud_push.shutdown()
            engine.scheduler.shutdown(wait=False)
            await app.state.voice_dispatcher.shutdown()


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)
app.websocket("/ws/events")(hub.listen)
app.router.routes.extend(voice_router.routes)
app.include_router(memory_router)
app.include_router(training_router)


class UpdateCheck(BaseModel):
    manifest_url: str | None = None


class TestPushBody(BaseModel):
    kind: Literal["message", "release_available"] = "message"
    title: str = "云端测试推送"
    message: str = "先生，云端推送通道工作正常。"
    version: str = "0.2.1"
    notes: str = "云端推送联调测试版本"
    speak: bool = True


@app.get("/api/beta/status")
def beta_status():
    return beta_telemetry.status()


@app.get("/api/beta/export")
def beta_export(include_chat: bool = True, include_logs: bool = True, max_log_lines: int = 300, download: bool = False):
    payload = beta_telemetry.export_bundle(include_chat=include_chat, include_logs=include_logs, max_log_lines=max_log_lines)
    if download:
        return JSONResponse(payload, headers={"Content-Disposition": f'attachment; filename="dongchen-beta-training-{payload["client"]["tester_id"]}.json"'})
    return payload


@app.post("/api/beta/submit")
async def beta_submit(body: dict | None = None):
    body = body or {}
    return await beta_telemetry.submit_bundle(
        include_chat=body.get("include_chat"),
        include_logs=body.get("include_logs"),
        note=body.get("note", ""),
        endpoint_url=body.get("endpoint_url"),
    )


@app.get("/api/cloud/status")
async def cloud_status(request: Request):
    return request.app.state.cloud_push.status()


@app.post("/api/cloud/check-update")
async def cloud_update(request: Request, body: UpdateCheck | None = None):
    url = body.manifest_url if body else None
    if url and not _valid_url(url):
        raise HTTPException(422, "更新清单地址无效")
    return await request.app.state.cloud_push.check_update(url)


@app.post("/api/cloud/test-push")
async def cloud_test(request: Request, body: TestPushBody | None = None):
    return await request.app.state.cloud_push.simulate_push(**(body.model_dump() if body else {}))


@app.post("/api/modules/tasks", status_code=202)
async def create_task(body: task_router.TaskRequest):
    return task_router.create(body)


@app.get("/api/modules/tasks")
async def list_tasks():
    return task_router.list_tasks()


@app.post("/api/modules/tasks/{task_id}/confirm")
async def confirm_task(task_id: str, body: dict):
    return await task_router.confirm(
        task_id, body.get("confirmed") is True, hub.broadcast
    )


@app.post("/api/modules/tasks/{task_id}/cancel")
async def cancel_task(task_id: str):
    return await task_router.cancel(task_id)


@app.get("/api/modules/sysadmin/apps")
async def sysadmin_apps():
    return sysadmin.apps()


@app.post("/api/modules/sysadmin/apps/action")
async def sysadmin_app_action(body: dict):
    return await sysadmin.app_action(
        body.get("name", ""), body.get("action", ""), body.get("confirmed") is True
    )


@app.post("/api/modules/sysadmin/files/preview")
async def sysadmin_files_preview(body: dict):
    return sysadmin.preview(body.get("directory", ""))


@app.post("/api/modules/sysadmin/files/apply")
async def sysadmin_files_apply(body: dict):
    return sysadmin.apply(body.get("plan_id", ""), body.get("confirmed") is True)


@app.post("/api/modules/sysadmin/files/rollback/{plan_id}")
async def sysadmin_files_rollback(plan_id: str):
    return sysadmin.rollback(plan_id)


@app.get("/api/modules/sysadmin/jobs")
async def sysadmin_jobs(request: Request):
    return sysadmin.jobs(request.app.state.engine.scheduler)


@app.get("/api/system/diagnostics")
async def diagnostics(request: Request):
    from memory.neuro_engine import forest
    return {"memoryForest":forest(),"ttsCache":__import__('voice.tts',fromlist=['cache_stats']).cache_stats()}


@app.get("/api/system/health")
async def health(request: Request):
    return await request.app.state.health.read()


@app.get("/api/briefing/today")
async def briefing(request: Request):
    return await request.app.state.briefing.today()


@app.post("/api/chat")
async def chat(body: ChatRequest):
    if not body.message.strip():
        raise HTTPException(422, "消息不能为空")
    return await chat_reply(body.message, body.session_id, body.need_voice)


@app.post("/api/modules/life/recommend")
async def life_recommend(request: Request, body: dict):
    return await life_advisor.recommend(
        body.get("query", ""),
        body.get("city"),
        body.get("budget"),
        body.get("category"),
        request.app.state.health.client,
    )


@app.post("/api/modules/shopping/advise")
async def shopping_advise(body: dict):
    return shopping_advisor.advise(
        body.get("query", ""), body.get("budget"), body.get("scene")
    )


@app.get("/api/modules/news/subscriptions")
async def news_subscriptions():
    return news_advisor.subscriptions()


@app.post("/api/modules/news/subscriptions", status_code=201)
async def news_subscription(body: dict):
    try:
        return news_advisor.add_subscription(body)
    except (KeyError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@app.patch("/api/modules/news/subscriptions/{sid}")
async def patch_news_subscription(sid: int, body: dict):
    with db.connect() as con:
        row = con.execute(
            "SELECT * FROM news_subscriptions WHERE id=?", (sid,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "订阅不存在")
        updates = {
            k: body[k]
            for k in ("topic_type", "name", "source_url", "enabled")
            if k in body
        }
        if "keywords" in body:
            updates["keywords"] = (
                ",".join(body["keywords"])
                if isinstance(body["keywords"], list)
                else str(body["keywords"])
            )
        if updates:
            con.execute(
                f"UPDATE news_subscriptions SET {', '.join(k + '=?' for k in updates)} WHERE id=?",
                (*updates.values(), sid),
            )
    return next(x for x in news_advisor.subscriptions() if x["id"] == sid)


@app.delete("/api/modules/news/subscriptions/{sid}", status_code=204)
async def delete_news_subscription(sid: int):
    with db.connect() as con:
        cur = con.execute("DELETE FROM news_subscriptions WHERE id=?", (sid,))
    if not cur.rowcount:
        raise HTTPException(404, "订阅不存在")


@app.get("/api/modules/news/feed")
async def news_feed(refresh: bool = False):
    return await news_advisor.feed(refresh)


@app.post("/api/modules/health/checkin", status_code=201)
async def health_checkin(body: dict):
    try:
        kind = body.get("kind")
        value = body.get("value", body.get("cups", body.get("minutes", 1)))
        return health_module.checkin(
            kind,
            value,
            body.get("date"),
            **{
                k: v
                for k, v in body.items()
                if k not in {"kind", "value", "cups", "minutes", "date"}
            },
        )
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@app.delete("/api/modules/health/checkin/{item_id}", status_code=204)
async def health_delete(item_id: int):
    if not health_module.delete_checkin(item_id):
        raise HTTPException(404, "健康记录不存在")


@app.get("/api/modules/health/summary")
async def health_summary(days: int = 7):
    return health_module.summary(days)


@app.get("/api/cost/summary")
def summary():
    return cost.summary()


@app.get("/api/reminders")
async def reminders():
    return rows()


@app.get("/api/reminders/{rid}")
async def get_one(rid: str):
    return find(rid)


@app.post("/api/reminders", status_code=201)
async def create(request: Request, rule: Rule):
    return request.app.state.engine.write(rule)


@app.post("/api/reminders/import-ics", status_code=201)
async def import_ics(request: Request, body: dict):
    text = body.get("ics_text")
    if not isinstance(text, str) or not text.strip():
        raise HTTPException(422, "ics_text 不能为空")
    events = parse_ics_events(text)
    if not events:
        raise HTTPException(422, "没有有效日历事件")
    imported, skipped, saved = 0, 0, []
    now = datetime.now()
    for event in events:
        if event["repeat"] == "once" and event["at"] <= now:
            skipped += 1
            continue
        try:
            rule = Rule(title=event["title"], at=event["at"], repeat=event["repeat"])
            saved.append(request.app.state.engine.write(rule))
            imported += 1
        except (HTTPException, ValueError):
            skipped += 1
    return {"imported": imported, "skipped": skipped, "reminders": saved}


@app.patch("/api/reminders/{rid}")
async def edit(request: Request, rid: str, changes: dict):
    return request.app.state.engine.patch(rid, changes)


@app.delete("/api/reminders/{rid}", status_code=204)
async def remove(request: Request, rid: str):
    request.app.state.engine.delete(rid)


@app.post("/api/reminders/{rid}/action")
async def action(request: Request, rid: str, body: Action):
    return request.app.state.engine.action(rid, body.action)


app.include_router(settings_router)


@app.get("/api/search/status")
async def search_status():
    from modules.web_search import status
    return status()


@app.post("/api/search/query")
async def search_query(body: dict):
    from modules.web_search import search_and_synthesize
    queries = body.get("queries") or [body.get("query", "")]
    if not isinstance(queries, list) or any(not isinstance(q, str) for q in queries):
        raise HTTPException(422, "queries 必须为字符串列表")
    return await search_and_synthesize(queries, max_results=5, fetch_pages=body.get("fetch_pages", True) is True)


@app.post("/api/visual/generate")
async def visual_generate(body: dict):
    from modules.visual_scene import generate_scene_image
    if not isinstance(body.get("prompt"), str):
        raise HTTPException(422, "prompt 必须为字符串")
    return await generate_scene_image(body["prompt"])


@app.get("/api/visual/cache/{filename}")
async def visual_cache(filename: str):
    import re

    from fastapi.responses import FileResponse
    if not re.fullmatch(r"[a-f0-9]{64}\.png", filename):
        raise HTTPException(404, "图片不存在")
    path = config.DATA_DIR / "visual_cache" / filename
    if not path.is_file() or path.is_symlink():
        raise HTTPException(404, "图片不存在")
    return FileResponse(path, media_type="image/png")


dist = config.ROOT / "app" / "dist"
if os.getenv("DONGCHEN_SERVE_STATIC") == "1" and (dist / "index.html").is_file():
    app.mount("/", StaticFiles(directory=dist, html=True), name="spa")


def run_server():
    import uvicorn

    uvicorn.run(
        app,
        host=os.getenv("DONGCHEN_HOST", "127.0.0.1"),
        port=int(os.getenv("DONGCHEN_PORT", "18765")),
    )


if __name__ == "__main__":
    run_server()
