"""语音路由：TTS 合成、缓存音频读取、本地 ASR 与语音状态。"""

from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import AliasChoices, BaseModel, Field

from voice import asr, tts
from voice.dispatcher import VoiceDispatcher

router = APIRouter()
MEDIA = {".mp3": "audio/mpeg", ".wav": "audio/wav"}


def _multipart():
    for name in ("python_multipart", "multipart"):
        try:
            __import__(name)
            return True
        except ImportError:
            continue
    return False


MULTIPART = _multipart()


class Speech(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    scene: Literal["greeting", "briefing", "reminder", "chat"] = "chat"
    allow_cache: bool = True


@router.post("/api/voice/tts")
async def speak(body: Speech):
    if not " ".join(body.text.split()):
        raise HTTPException(422, "文本不能为空")
    try:
        return await tts.synthesize(body.text, body.scene, body.allow_cache)
    except Exception as exc:  # noqa: BLE001 - 语音失败一律降级为字幕
        return tts.text_only(
            body.text, body.scene, f"语音模块异常（{type(exc).__name__}），已切换字幕。"
        )


@router.get("/api/voice/audio/{filename}")
async def audio(filename: str):
    path = tts.audio_path(filename)
    if not path:
        raise HTTPException(404, "音频不存在")
    return FileResponse(path, media_type=MEDIA.get(path.suffix, "audio/mpeg"))


@router.get("/api/voice/status")
async def status():
    return tts.status()


async def _read_audio(request):
    if request.headers.get("content-type", "").startswith("multipart/"):
        if not MULTIPART:
            raise asr.ASRError(
                "multipart_unavailable",
                "语音上传组件还没装好，东辰先用文字陪您。",
                hint="安装命令：pip install python-multipart",
            )
        form = await request.form()
        for field in ("audio", "file"):
            item = form.get(field)
            if item is not None and hasattr(item, "read"):
                return await item.read(), getattr(item, "filename", None)
        raise asr.ASRError("empty_audio", "没有收到音频文件，请重新录音。", status=400)
    return await request.body(), None


@router.post("/api/voice/asr")
async def listen(request: Request):
    try:
        data, name = await _read_audio(request)
        return await asr.transcribe(data, name)
    except asr.ASRError as exc:
        return JSONResponse(status_code=exc.status, content=exc.payload())


_fallback = None


def _dispatcher(request: Request):
    global _fallback
    dispatcher = getattr(request.app.state, "voice_dispatcher", None)
    if dispatcher is not None:
        return dispatcher
    if _fallback is None:
        _fallback = VoiceDispatcher()
    return _fallback


Scene = Literal["greeting", "briefing", "reminder", "chat", "audition"]


class Dispatch(BaseModel):
    lines: str | list[str] = Field(validation_alias=AliasChoices("lines", "text"))
    scene: Scene = "chat"
    priority: int | None = None
    interrupt: bool | None = None
    allow_cache: bool = True
    respect_dnd: bool = False
    source: str = "api"


class Cancel(BaseModel):
    job_id: str | None = None
    scene: Scene | None = None


class Mute(BaseModel):
    muted: bool


class ConnectionTest(BaseModel):
    text: str = Field(
        default="先生，东辰语音通道已就绪。", min_length=1, max_length=2000
    )


@router.post("/api/voice/dispatch")
async def dispatch(request: Request, body: Dispatch):
    try:
        return await _dispatcher(request).dispatch(**body.model_dump())
    except ValueError as exc:
        raise HTTPException(422, "文本不能为空") from exc


@router.post("/api/voice/dispatch/{job_id}/complete")
async def complete(request: Request, job_id: str):
    return await _dispatcher(request).complete(job_id)


@router.post("/api/voice/cancel")
async def cancel(request: Request, body: Cancel | None = None):
    body = body or Cancel()
    return await _dispatcher(request).cancel(**body.model_dump())


@router.post("/api/voice/mute")
async def mute(request: Request, body: Mute):
    return await _dispatcher(request).set_muted(body.muted)


@router.post("/api/voice/test")
async def connection_test(request: Request, body: ConnectionTest | None = None):
    body = body or ConnectionTest()
    if not body.text.strip():
        raise HTTPException(422, "文本不能为空")
    return await tts.test_connection(body.text, client=_dispatcher(request).client)


@router.get("/api/voice/dispatcher")
async def dispatcher_status(request: Request):
    return _dispatcher(request).snapshot()

@router.get('/api/voice/cache/stats')
def cache_stats(): return tts.cache_stats()

@router.post('/api/voice/cache/warmup')
async def cache_warmup(body: dict | None = None):
    limit=(body or {}).get('limit')
    return await tts.warmup_golden_phrases(limit=limit)

@router.post('/api/voice/cache/prune')
def cache_prune(body: dict | None = None):
    max_mb=(body or {}).get('max_mb',200)
    try:max_bytes=max(0,int(max_mb))*1024*1024
    except (ValueError,TypeError):raise HTTPException(422,'max_mb 无效')
    return tts.prune_unpinned_cache(max_bytes)
