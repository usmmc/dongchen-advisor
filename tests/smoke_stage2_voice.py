r"""阶段 2 语音自测：台词引擎、TTS 缓存/降级、ASR 状态与简报钩子。

用法：.\.venv\Scripts\python -X utf8 tests/smoke_stage2_voice.py
只打印“是否配置 Key”，绝不输出密钥明文；真实合成会写入 data/voice_cache 与 data/dongchen.db。
"""

import asyncio
import sys
import time
from datetime import datetime
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from core import cost, db
from voice import asr, scripts, tts
from voice.lines import build_briefing

BASE = "http://127.0.0.1:18765"
TEXT = "先生，晚上好。"
FALLBACK = {
    "city": "北京",
    "temperatureC": -1.6,
    "weatherCondition": "多云",
    "clothingTip": "注意保暖，穿厚外套",
    "weatherSource": "Open-Meteo",
    "weekdayText": "星期四",
    "holiday": "平安夜",
    "todoCount": 1,
    "todos": [{"id": "a", "time": "20:00", "title": "取件", "done": False}],
    "greetingTitle": TEXT,
    "health": {
        "cpuPercent": 12.5,
        "memoryPercent": 71.8,
        "networkOnline": True,
        "diskFreeGb": 9.02,
    },
}
results = []


def check(name, ok, detail=""):
    results.append(ok)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))


def live(path):
    try:
        response = httpx.get(BASE + path, timeout=15.0)
        return response
    except Exception as exc:  # noqa: BLE001 - 自测脚本允许离线
        print(f"       （本地服务不可达：{type(exc).__name__}）")
        return None


def main():
    db.init()
    now = datetime.now()

    print("== 1. 人设与台词引擎 ==")
    print(f"时段：{scripts.period(now)}｜节日：{scripts.holiday_name(now)}")
    greeting = scripts.greeting(now)
    print(f"开机问候：{greeting}")
    check("问候称呼先生", "先生" in greeting)

    response = live("/api/briefing/today")
    lines = build_briefing(FALLBACK)
    source = "本地台词引擎（后端不可达）"
    if response is not None and response.status_code == 200:
        lines = response.json().get("spokenLines") or []
        source = "运行中的后端 /api/briefing/today"
    joined = "".join(lines)
    print(f"简报口播（{source}，{len(joined)} 字）：")
    for line in lines:
        print("   ", line)
    check("口播稿 ≤180 字", 0 < len(joined) <= 180, f"{len(joined)} 字")
    check("口播稿含先生", "先生" in joined)

    for category in ("sedentary", "water", "sleep", "schedule"):
        line = scripts.reminder_line(category, "取件")
        print(f"提醒[{category}]（{len(line)} 字）：{line}")
        check(f"提醒台词 {category} ≤40 字", len(line) <= 40 and "先生" in line)

    print("== 2. TTS ==")
    _, label = tts.ready()
    print(f"Key 已配置：{bool(tts.api_key())}｜引擎：{label}｜模型：{tts.model()}")
    before = cost.summary()["today"]["tts"]
    start = time.perf_counter()
    first = tts_run()
    first_ms = round((time.perf_counter() - start) * 1000)
    start = time.perf_counter()
    second = tts_run()
    second_ms = round((time.perf_counter() - start) * 1000)
    after = cost.summary()["today"]["tts"]
    print(f"首次：{first_ms} ms，{first}")
    print(f"二次：{second_ms} ms，{second}")
    print(f"当日计费字数：{before} → {after}")
    if first["degraded"]:
        check("无 Key/超额时优雅降级", first["fallback_text_only"] or first["audio_url"])
        check("降级原因可读", bool(first["reason"]), first["reason"])
        check("降级零计费", after == before)
    else:
        path = tts.audio_path(first["audio_url"].rsplit("/", 1)[1])
        check("真实合成出 mp3", bool(path) and path.stat().st_size > 0, f"{path}")
        check("缓存命中", second["cached"] is True and second["chars_used"] == 0)
        check("命中响应 <200ms", second_ms < 200, f"{second_ms} ms")
        check("计费仅首次", after - before == first["chars_used"], f"+{after - before}")

    print("== 3. ASR ==")
    print(f"faster-whisper 已安装：{asr.available()}｜模型：{asr.model_name()}")
    if not asr.available():
        print("       引导：", asr.guide()["hint"])
    check("ASR 缺失时给出中文引导", asr.available() or bool(asr.guide()["message"]))

    print("== 4. 路由挂载 ==")
    from core.main import app

    paths = {getattr(route, "path", "") for route in app.routes}
    check("voice 路由已挂载", "/api/voice/tts" in paths and "/api/voice/asr" in paths)
    probe = httpx.post(f"{BASE}/api/voice/tts", json={"text": TEXT}, timeout=10.0) if response is not None else None
    if probe is not None:
        live_ok = probe.status_code == 200
        print(f"运行中实例 POST /api/voice/tts → {probe.status_code}")
        if not live_ok:
            print("       运行中的进程启动于本次改动之前，需重启后才会暴露语音路由。")

    print(f"\n结论：{sum(results)}/{len(results)} 项通过")
    return 0 if all(results) else 1


def tts_run():
    return asyncio.run(tts.synthesize(TEXT, "greeting"))


if __name__ == "__main__":
    raise SystemExit(main())
