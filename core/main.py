from contextlib import asynccontextmanager
from datetime import datetime

import httpx
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from core import config, cost, db
from core.ws import Hub
from memory.router import router as memory_router
from modules import health as health_module
from modules import life_advisor, news_advisor, shopping_advisor, sysadmin, task_router
from modules.briefing import Briefing
from modules.reminders import Action, Engine, Rule, find, rows
from modules.telemetry import Health
from voice.chat import ChatRequest
from voice.chat import reply as chat_reply
from voice.router import router as voice_router

hub = Hub()


@asynccontextmanager
async def lifespan(app):
    db.init()
    async with httpx.AsyncClient(timeout=5.0) as client:
        health = app.state.health = Health(client)
        engine = app.state.engine = Engine(hub.broadcast)
        app.state.briefing = Briefing(health, engine)

        async def telemetry():
            if hub.clients:
                await hub.broadcast("telemetry", await health.read(live=True))

        engine.start()
        engine.scheduler.add_job(telemetry, "interval", seconds=3)
        engine.scheduler.add_job(
            health.probe,
            "interval",
            seconds=30,
            next_run_time=datetime.now().astimezone(),
        )
        try:
            yield
        finally:
            engine.scheduler.shutdown(wait=False)


app = FastAPI(lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.ORIGINS,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)
app.websocket("/ws/events")(hub.listen)
app.include_router(voice_router)
app.include_router(memory_router)

@app.post("/api/modules/tasks", status_code=202)
async def create_task(body: task_router.TaskRequest):
    return task_router.create(body)


@app.get("/api/modules/tasks")
async def list_tasks():
    return task_router.list_tasks()


@app.post("/api/modules/tasks/{task_id}/confirm")
async def confirm_task(task_id: str, body: dict):
    return await task_router.confirm(task_id, body.get("confirmed") is True, hub.broadcast)


@app.post("/api/modules/tasks/{task_id}/cancel")
async def cancel_task(task_id: str):
    return await task_router.cancel(task_id)


@app.get("/api/modules/sysadmin/apps")
async def sysadmin_apps():
    return sysadmin.apps()


@app.post("/api/modules/sysadmin/apps/action")
async def sysadmin_app_action(body: dict):
    return await sysadmin.app_action(body.get("name", ""), body.get("action", ""), body.get("confirmed") is True)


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
async def life_recommend(body: dict):
    return await life_advisor.recommend(body.get("query", ""), body.get("city"), body.get("budget"), body.get("category"))


@app.post("/api/modules/shopping/advise")
async def shopping_advise(body: dict):
    return shopping_advisor.advise(body.get("query", ""), body.get("budget"), body.get("scene"))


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
        row = con.execute("SELECT * FROM news_subscriptions WHERE id=?", (sid,)).fetchone()
        if not row: raise HTTPException(404, "订阅不存在")
        updates = {k: body[k] for k in ("topic_type", "name", "source_url", "enabled") if k in body}
        if "keywords" in body: updates["keywords"] = ",".join(body["keywords"]) if isinstance(body["keywords"], list) else str(body["keywords"])
        if updates:
            con.execute(f"UPDATE news_subscriptions SET {', '.join(k + '=?' for k in updates)} WHERE id=?", (*updates.values(), sid))
    return next(x for x in news_advisor.subscriptions() if x["id"] == sid)


@app.delete("/api/modules/news/subscriptions/{sid}", status_code=204)
async def delete_news_subscription(sid: int):
    with db.connect() as con:
        cur = con.execute("DELETE FROM news_subscriptions WHERE id=?", (sid,))
    if not cur.rowcount: raise HTTPException(404, "订阅不存在")


@app.get("/api/modules/news/feed")
async def news_feed(refresh: bool = False):
    return await news_advisor.feed(refresh)


@app.post("/api/modules/health/checkin", status_code=201)
async def health_checkin(body: dict):
    try:
        kind = body.get("kind")
        value = body.get("value", body.get("cups", body.get("minutes", 1)))
        return health_module.checkin(kind, value, body.get("date"), **{k: v for k, v in body.items() if k not in {"kind", "value", "cups", "minutes", "date"}})
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, str(exc)) from exc


@app.delete("/api/modules/health/checkin/{item_id}", status_code=204)
async def health_delete(item_id: int):
    if not health_module.delete_checkin(item_id): raise HTTPException(404, "健康记录不存在")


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


@app.patch("/api/reminders/{rid}")
async def edit(request: Request, rid: str, changes: dict):
    return request.app.state.engine.patch(rid, changes)


@app.delete("/api/reminders/{rid}", status_code=204)
async def remove(request: Request, rid: str):
    request.app.state.engine.delete(rid)


@app.post("/api/reminders/{rid}/action")
async def action(request: Request, rid: str, body: Action):
    return request.app.state.engine.action(rid, body.action)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=18765)
