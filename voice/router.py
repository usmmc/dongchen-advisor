"""语音路由：TTS 合成、缓存音频读取、本地 ASR 与语音状态。"""

from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from voice import asr, tts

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
        raise asr.ASRError(
            "empty_audio", "没有收到音频文件，请重新录音。", status=400
        )
    return await request.body(), None


@router.post("/api/voice/asr")
async def listen(request: Request):
    try:
        data, name = await _read_audio(request)
        return await asr.transcribe(data, name)
    except asr.ASRError as exc:
        return JSONResponse(status_code=exc.status, content=exc.payload())
