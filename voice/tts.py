"""MiniMax TTS 封装：锁定音色、SHA256 永久缓存、字数预算硬熔断与优雅降级。"""

import asyncio
import base64
import hashlib
import re
import time
import unicodedata
from contextlib import suppress
from datetime import datetime
from pathlib import Path

import httpx

from core import config, cost, db
from voice.persona import AUDIO_FORMAT, PITCH, SCENE_LIMITS, SPEED, VOICE_ID
from voice.scripts import GOLDEN_PHRASES, spoken_summary

CACHE_DIR = config.DATA_DIR / "voice_cache"
DEFAULT_URL = "https://api.minimaxi.com/v1/t2a_v2"
MINIMAX_ENDPOINTS = {"cn": DEFAULT_URL, "global": "https://api.minimax.io/v1/t2a_v2"}
MINIMAX_TTS_MODELS = (
    "speech-02-hd",
    "speech-02-turbo",
    "speech-2.6-hd",
    "speech-2.6-turbo",
)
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


def normalize_cache_text(text: str) -> str:
    body=unicodedata.normalize("NFKC",str(text or ""))
    body=body.translate(str.maketrans({"，":",","。":".","！":"!","？":"?","：":":","；":";","（":"(","）":")","～":"~","—":"-","…":"..."}))
    body=" ".join(body.split())
    return body.rstrip("。！？!?~～….,")


def legacy_cache_key(text, rate=None):
    rate=SPEED if rate is None else rate
    raw=f"{text}|{VOICE_ID}|{rate}|{PITCH}|{model()}|{AUDIO_FORMAT}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def cache_key(text, rate=None):
    """sha256(text + voice_id + speed + pitch)，并追加模型与格式避免换模型命中旧音频。"""
    rate = SPEED if rate is None else rate
    raw = f"{normalize_cache_text(text)}|{VOICE_ID}|{rate}|{PITCH}|{model()}|{AUDIO_FORMAT}"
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
    """Look up current or pre-normalization key and update cache use metadata."""
    legacy=key
    with db.connect() as con:
        row=con.execute("SELECT * FROM tts_cache WHERE hash=? OR normalized_hash=? ORDER BY CASE WHEN hash=? THEN 0 ELSE 1 END LIMIT 1",(key,key,key)).fetchone()
        if not row:
            # Legacy callers may supply an unnormalized key.
            row=con.execute("SELECT * FROM tts_cache WHERE hash=?",(legacy,)).fetchone()
        if not row:return None
        path=Path(CACHE_DIR)/row["path"]
        if not path.is_file() or not path.stat().st_size:return None
        hits=int(row["hit_count"] or 0)+1
        phrase=normalize_cache_text(row["text_preview"] or "")
        golden=any(normalize_cache_text(x)==phrase for x in GOLDEN_PHRASES)
        con.execute("UPDATE tts_cache SET hit_count=?,last_used_at=?,pinned=CASE WHEN ?>=3 OR ? THEN 1 ELSE pinned END WHERE hash=?",(hits,datetime.now().isoformat(),hits,int(golden),row["hash"]))
        return path


def _remember(key, filename, chars, text="", pinned=False):
    path=Path(CACHE_DIR)/filename
    with db.connect() as con:
        con.execute("INSERT OR REPLACE INTO tts_cache(hash,path,chars,created_at,hit_count,last_used_at,pinned,size_bytes,text_preview,normalized_hash) VALUES(?,?,?,?,0,NULL,?,?,?,?)",(key,filename,chars,datetime.now().isoformat(),int(pinned),path.stat().st_size,str(text)[:40],cache_key(text)))
    prune_unpinned_cache()


def prune_unpinned_cache(max_bytes=200*1024*1024):
    with db.connect() as con:
        rows=con.execute("SELECT hash,path,size_bytes FROM tts_cache WHERE pinned=0 ORDER BY COALESCE(last_used_at,created_at),created_at").fetchall()
        total=sum(max(int(r["size_bytes"] or 0),(Path(CACHE_DIR)/r["path"]).stat().st_size if (Path(CACHE_DIR)/r["path"]).exists() else 0) for r in rows)
        removed=0
        for row in rows:
            if total<=max_bytes:break
            path=Path(CACHE_DIR)/row["path"]
            size=max(int(row["size_bytes"] or 0),path.stat().st_size if path.exists() else 0)
            if path.exists():path.unlink()
            con.execute("DELETE FROM tts_cache WHERE hash=?",(row["hash"],));total-=size;removed+=1
    return {"removed":removed,"remainingBytes":total}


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


class MiniMaxError(RuntimeError):
    pass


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
        safe_code = str(code)[:32]
        raise MiniMaxError(safe_code)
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
        hit = lookup(key) or lookup(legacy_cache_key(body, rate))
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
        detail = type(exc).__name__
        if isinstance(exc, httpx.HTTPStatusError):
            detail += f" HTTP {exc.response.status_code}"
        elif isinstance(exc, MiniMaxError):
            detail += f" {exc}"
        return await _degrade(
            base,
            f"语音服务暂时不可用（{detail}），已切换字幕。",
        )
    path = _dir() / f"{key}.{AUDIO_FORMAT}"
    _write(path, data)
    with suppress(Exception):  # 记账失败不影响已合成的音频
        _remember(key, path.name, chars, body, any(normalize_cache_text(body)==normalize_cache_text(x) for x in GOLDEN_PHRASES))
        cost.record("tts", chars)
    return _response(
        base,
        audio_url=f"/api/voice/audio/{path.name}",
        chars_used=chars,
    )


async def warmup_golden_phrases(client=None,limit=None):
    total=len(GOLDEN_PHRASES);already=newly=skipped=errors=0
    for phrase in GOLDEN_PHRASES[:limit] if limit is not None else GOLDEN_PHRASES:
        if lookup(cache_key(phrase)):
            already+=1;continue
        if not api_key() or not budget_ok(len(phrase)):
            skipped+=1;continue
        try:
            result=await synthesize(phrase,"greeting",client=client)
            if not result.get("degraded"):
                with db.connect() as con:con.execute("UPDATE tts_cache SET pinned=1 WHERE hash=?",(result["hash"],))
                newly+=1
            else:errors+=1
        except (OSError, ValueError, RuntimeError):errors+=1
    return {"total":total,"already_cached":already,"newly_cached":newly,"skipped":skipped,"errors":errors}


def cache_stats():
    with db.connect() as con:
        rows=con.execute("SELECT * FROM tts_cache").fetchall()
    total_bytes=sum(max(int(r["size_bytes"] or 0),(Path(CACHE_DIR)/r["path"]).stat().st_size if (Path(CACHE_DIR)/r["path"]).exists() else 0) for r in rows)
    phrases={normalize_cache_text(r["text_preview"] or "") for r in rows}
    golden=sum(normalize_cache_text(p) in phrases for p in GOLDEN_PHRASES)
    return {"totalFiles":len(rows),"pinnedFiles":sum(bool(r["pinned"]) for r in rows),"totalHits":sum(r["hit_count"] or 0 for r in rows),"savedChars":sum(r["chars"] or 0 for r in rows),"totalBytes":total_bytes,"goldenCovered":golden,"goldenTotal":len(GOLDEN_PHRASES),"maxUnpinnedBytes":200*1024*1024,"topPhrases":[r["text_preview"] for r in sorted(rows,key=lambda x:x["hit_count"] or 0,reverse=True)[:10]]}


def status():
    """语音引擎状态：供 /api/voice/status 与健康检查使用。"""
    from voice import asr

    ok, label = ready()
    directory = Path(CACHE_DIR)
    cached = len(list(directory.glob("*.mp3"))) if directory.is_dir() else 0
    return {
        "ttsReady": ok,
        "configured": bool(api_key()),
        "endpoint": str(config.env.get("MINIMAX_TTS_URL") or DEFAULT_URL).strip(),
        "availableModels": list(MINIMAX_TTS_MODELS),
        "ttsLabel": label,
        "provider": "minimax" if api_key() else "text",
        "voiceId": VOICE_ID,
        "speed": speed(),
        "pitch": PITCH,
        "model": model(),
        "cachedAudio": cached,
        "cacheStats": cache_stats(),
        "cacheDir": str(directory),
        "asrReady": asr.available(),
        "asrModel": asr.model_name(),
    }


async def test_connection(
    text: str = "先生，东辰语音通道已就绪。", client=None
) -> dict:
    started = time.monotonic()
    res = await synthesize(text, scene="greeting", allow_cache=False, client=client)
    return {
        **res,
        "ok": not res["degraded"],
        "latency_ms": round((time.monotonic() - started) * 1000),
        "endpoint": endpoint().split("?")[0],
        "model": model(),
    }
