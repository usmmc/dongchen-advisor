"""本地离线语音识别（faster-whisper，small INT8 CPU 量化模型）。"""

import asyncio
import tempfile
from pathlib import Path

from core import config

DEFAULT_MODEL = "small"
PROMPT = "以下是普通话的句子，使用简体中文。"
_model = None
_lock = asyncio.Lock()


class ASRError(Exception):
    """可预期的识别失败：带中文引导与安装说明，不抛 500。"""

    def __init__(self, code, message, hint=None, status=503):
        super().__init__(message)
        self.code, self.message, self.hint, self.status = code, message, hint, status

    def payload(self):
        return {"code": self.code, "message": self.message, "hint": self.hint}


def model_name():
    return str(config.env.get("ASR_MODEL") or DEFAULT_MODEL).strip() or DEFAULT_MODEL


def available():
    try:
        import faster_whisper  # noqa: F401
    except ImportError:
        return False
    return True


def guide():
    name = model_name()
    return {
        "code": "asr_unavailable",
        "message": "本地语音识别还没装好，东辰先用文字陪您。",
        "hint": (
            "安装命令：pip install faster-whisper；"
            f"首次调用会自动下载 {name} 模型（约 460 MB），请联网后重试。"
        ),
    }


def reset():
    """测试用：清空已加载模型。"""
    global _model
    _model = None


async def _load(factory):
    global _model
    async with _lock:
        if _model is None:
            name = model_name()
            try:
                _model = await asyncio.to_thread(
                    factory, name, device="cpu", compute_type="int8"
                )
            except Exception as exc:  # 模型未下载或离线
                raise ASRError(
                    "asr_model_missing",
                    "语音识别模型还没下载好，东辰先用文字陪您。",
                    hint=(
                        f"首次使用会自动下载 {name} 模型（约 460 MB），"
                        f"请联网后重试；错误：{type(exc).__name__}"
                    ),
                ) from exc
    return _model


async def transcribe(data, filename=None):
    """把上传的 webm/wav 音频转写为简体中文，返回 {text, duration_ms}。"""
    if not data:
        raise ASRError(
            "empty_audio", "没有录到声音，请按住麦克风再说一次。", status=400
        )
    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise ASRError(**guide()) from exc
    model = await _load(WhisperModel)
    suffix = Path(filename or "audio.webm").suffix or ".webm"
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / f"input{suffix}"
        path.write_bytes(data)

        def run():
            segments, info = model.transcribe(
                str(path),
                language="zh",
                beam_size=5,
                vad_filter=True,
                initial_prompt=PROMPT,
            )
            text = "".join(segment.text for segment in segments).strip()
            return text, info

        try:
            text, info = await asyncio.to_thread(run)
        except Exception as exc:  # 解码或推理失败
            raise ASRError(
                "asr_failed",
                "语音识别没成功，请重试一次，或直接打字告诉东辰。",
                hint=f"错误类型：{type(exc).__name__}",
                status=500,
            ) from exc
    return {
        "text": text,
        "duration_ms": round((getattr(info, "duration", 0) or 0) * 1000),
        "model": model_name(),
        "language": getattr(info, "language", "zh"),
    }
