"""MiniMax TTS 封装：锁定音色、SHA256 永久缓存、字数预算硬熔断与优雅降级。"""

import asyncio
import base64
import hashlib
import re
from contextlib import suppress
from datetime import datetime
from pathlib import Path

import httpx

from core import config, cost, db
from voice.persona import AUDIO_FORMAT, PITCH, SCENE_LIMITS, SPEED, VOICE_ID
from voice.scripts import spoken_summary

CACHE_DIR = config.ROOT / "data" / "voice_cache"
DEFAULT_URL = "https://api.minimaxi.com/v1/t2a_v2"
DEFAULT_MODEL = "speech-02-hd"
TIMEOUT = 8.0
MAX_CHARS = 2000
SPEED_RANGE = (0.85, 1.15)
AUDIO_NAME = re.compile(r"[0-9a-f]{64}(?:\.local)?\.(?:mp3|wav)")


def api_key():
    return str(config.env.get("MINIMAX_API_KEY") or "").strip()


def group_id():
    return str(config.env.get("MINIMAX_GROUP_ID") or "").strip()


def model():
    return str(config.env.get("MINIMAX_TTS_MODEL") or DEFAULT_MODEL).strip()


def endpoint():
    """官方 HTTP 接口地址；配置 GroupId 时按旧版要求追加查询参数。"""
    url = str(config.env.get("MINIMAX_TTS_URL") or DEFAULT_URL).strip()
    gid = group_id()
    if gid and "GroupId=" not in url:
        url += ("&" if "?" in url else "?") + "GroupId=" + gid
    return url


def speed():
    """默认锁定 1.0；仅允许设置页在 0.85–1.15 之间微调。"""
    raw = db.get("tts_speed") or config.env.get("TTS_SPEED")
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return SPEED
    return min(SPEED_RANGE[1], max(SPEED_RANGE[0], value))


def cache_key(text, rate=None):
    """sha256(text + voice_id + speed + pitch)，并追加模型与格式避免换模型命中旧音频。"""
    rate = SPEED if rate is None else rate
    raw = f"{text}|{VOICE_ID}|{rate}|{PITCH}|{model()}|{AUDIO_FORMAT}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def usage():
    """当日/当月已用字数与上限；settings 表可覆盖日上限。"""
    summary = cost.summary()
    daily = summary["limits"]["ttsDaily"]
    monthly = summary["limits"]["ttsMonthly"]
    try:
        daily = max(0, int(db.get("tts_daily_limit")))
    except (TypeError, ValueError):
        pass
    return daily, monthly, summary["today"]["tts"], summary["month"]["tts"]


def budget_ok(chars):
    daily, monthly, used_day, used_month = usage()
    return used_day + chars <= daily and used_month + chars <= monthly


def ready():
    """语音服务是否可真实合成；用于健康检查的语音项。"""
    try:
        if not api_key():
            return False, "字幕模式（未配置语音 Key）"
        daily, monthly, used_day, used_month = usage()
        if used_day >= daily or used_month >= monthly:
            return False, "字幕模式（语音额度已用尽）"
        return True, f"MiniMax {VOICE_ID}"
    except Exception:  # noqa: BLE001 - 语音状态不得影响健康检查
        return False, "待接入"


def lookup(key):
    """按哈希查缓存索引，文件缺失视为未命中。"""
    with db.connect() as con:
        row = con.execute("SELECT path FROM tts_cache WHERE hash=?", (key,)).fetchone()
    if not row:
        return None
    path = Path(CACHE_DIR) / row["path"]
    return path if path.is_file() and path.stat().st_size > 0 else None


def _remember(key, filename, chars):
    with db.connect() as con:
        con.execute(
            "INSERT OR REPLACE INTO tts_cache(hash,path,chars,created_at)"
            " VALUES(?,?,?,?)",
            (key, filename, chars, datetime.now().isoformat()),
        )


def audio_path(filename):
    """只允许访问缓存目录内符合命名规则的音频文件。"""
    if not AUDIO_NAME.fullmatch(str(filename or "")):
        return None
    path = Path(CACHE_DIR) / filename
    return path if path.is_file() else None


def _dir():
    path = Path(CACHE_DIR)
    path.mkdir(parents=True, exist_ok=True)
    return path


def _write(path, data):
    temp = path.with_name(path.name + ".part")
    temp.write_bytes(data)
    temp.replace(path)


def _decode(response):
    try:
        body = response.json()
    except ValueError as exc:
        raise RuntimeError(f"语音服务响应异常（HTTP {response.status_code}）") from exc
    if not isinstance(body, dict):
        raise TypeError("语音服务响应异常")
    base = body.get("base_resp") or {}
    code = base.get("status_code")
    if code not in (None, 0):
        raise RuntimeError(f"语音服务返回 {code}：{base.get('status_msg') or '未知错误'}")
    audio = (body.get("data") or {}).get("audio")
    if not isinstance(audio, str) or not audio:
        raise RuntimeError("语音服务未返回音频")
    if audio.startswith("http"):
        return audio
    try:
        return bytes.fromhex(audio)
    except ValueError:
        try:
            return base64.b64decode(audio, validate=True)
        except Exception as exc:  # 兼容 hex/base64 两种返回
            raise RuntimeError("语音服务音频格式异常") from exc


async def _post(url, client=None, **kwargs):
    if client is not None:
        return await client.post(url, **kwargs)
    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
        return await http.post(url, **kwargs)


async def _request(text, rate, client=None):
    payload = {
        "model": model(),
        "text": text,
        "stream": False,
        "voice_setting": {
            "voice_id": VOICE_ID,
            "speed": rate,
            "vol": 1.0,
            "pitch": PITCH,
        },
        "audio_setting": {
            "sample_rate": 32000,
            "bitrate": 128000,
            "format": AUDIO_FORMAT,
            "channel": 1,
        },
    }
    headers = {
        "Authorization": f"Bearer {api_key()}",
        "Content-Type": "application/json",
    }
    response = await _post(
        endpoint(), client, json=payload, headers=headers, timeout=TIMEOUT
    )
    data = _decode(response)
    if isinstance(data, str):
        media = await _post(data, client, timeout=TIMEOUT)
        if media.status_code >= 400:
            raise RuntimeError("音频下载失败")
        return media.content
    return data


async def _local(text, key):
    """降级：Windows 本地 SAPI5（pyttsx3）生成 wav，不计费。"""
    try:
        import pyttsx3
    except ImportError:
        return None
    path = _dir() / f"{key}.local.wav"

    def run():
        engine = pyttsx3.init()
        try:
            engine.save_to_file(text, str(path))
            engine.runAndWait()
        finally:
            with suppress(Exception):  # 释放本地语音引擎
                engine.stop()

    await asyncio.to_thread(run)
    return path if path.is_file() and path.stat().st_size > 0 else None


def _response(base, **fields):
    result = {
        **base,
        "audio_url": None,
        "cached": False,
        "chars_used": 0,
        "degraded": False,
        "fallback_text_only": False,
        "engine": "minimax",
        "reason": None,
    }
    result.update(fields)
    return result


def text_only(text, scene="chat", reason=""):
    """纯字幕降级响应：前端只展示字幕，不报错。"""
    body = spoken_summary(text, SCENE_LIMITS.get(scene, SCENE_LIMITS["chat"]))
    base = {
        "text": body,
        "scene": scene,
        "voice_id": VOICE_ID,
        "speed": SPEED,
        "pitch": PITCH,
        "hash": cache_key(body),
        "clipped": len(body) != len(" ".join(str(text or "").split())),
    }
    return _response(
        base,
        degraded=True,
        fallback_text_only=True,
        engine="text",
        reason=reason,
    )


async def _degrade(base, reason):
    try:
        path = await _local(base["text"], base["hash"])
    except Exception:  # noqa: BLE001 - 本地语音失败继续退到纯字幕
        path = None
    if path:
        return _response(
            base,
            audio_url=f"/api/voice/audio/{path.name}",
            degraded=True,
            engine="pyttsx3",
            reason=reason,
        )
    return _response(
        base,
        degraded=True,
        fallback_text_only=True,
        engine="text",
        reason=f"{reason}（本地语音也不可用）",
    )


async def synthesize(text, scene="chat", allow_cache=True, client=None):
    """合成一段语音；任何失败都降级，绝不抛出中断主流程的异常。"""
    body = spoken_summary(text, SCENE_LIMITS.get(scene, SCENE_LIMITS["chat"]))
    if not body:
        raise ValueError("文本不能为空")
    if len(body) > MAX_CHARS:
        body = body[:MAX_CHARS]
    rate = speed()
    key = cache_key(body, rate)
    base = {
        "text": body,
        "scene": scene,
        "voice_id": VOICE_ID,
        "speed": rate,
        "pitch": PITCH,
        "hash": key,
        "clipped": len(body) != len(" ".join(str(text or "").split())),
    }
    if allow_cache:
        hit = lookup(key)
        if hit:
            return _response(
                base,
                audio_url=f"/api/voice/audio/{hit.name}",
                cached=True,
                chars_used=0,
            )
    if not api_key():
        return await _degrade(base, "未配置 MINIMAX_API_KEY，暂以字幕播报。")
    chars = len(body)
    if not budget_ok(chars):
        return await _degrade(base, "今日语音额度已用尽，暂以字幕播报。")
    try:
        data = await _request(body, rate, client)
        if not data:
            raise RuntimeError("语音服务返回空音频")
    except Exception as exc:  # noqa: BLE001 - 网络/额度/服务异常统一降级
        detail = str(exc).strip()[:60]
        return await _degrade(
            base,
            f"语音服务暂时不可用（{type(exc).__name__}：{detail}），已切换字幕。",
        )
    path = _dir() / f"{key}.{AUDIO_FORMAT}"
    _write(path, data)
    with suppress(Exception):  # 记账失败不影响已合成的音频
        _remember(key, path.name, chars)
        cost.record("tts", chars)
    return _response(
        base,
        audio_url=f"/api/voice/audio/{path.name}",
        chars_used=chars,
    )


def status():
    """语音引擎状态：供 /api/voice/status 与健康检查使用。"""
    from voice import asr

    ok, label = ready()
    directory = Path(CACHE_DIR)
    cached = len(list(directory.glob("*.mp3"))) if directory.is_dir() else 0
    return {
        "ttsReady": ok,
        "ttsLabel": label,
        "provider": "minimax" if api_key() else "text",
        "voiceId": VOICE_ID,
        "speed": speed(),
        "pitch": PITCH,
        "model": model(),
        "cachedAudio": cached,
        "cacheDir": str(directory),
        "asrReady": asr.available(),
        "asrModel": asr.model_name(),
    }
