import asyncio
import os
from datetime import datetime
from time import monotonic

import psutil

GB = 1024**3


def gpu():
    try:
        import pynvml as nv

        nv.nvmlInit()
        try:
            device = nv.nvmlDeviceGetHandleByIndex(0)
            mem = nv.nvmlDeviceGetMemoryInfo(device)
            return {
                "temperatureC": nv.nvmlDeviceGetTemperature(
                    device, nv.NVML_TEMPERATURE_GPU
                ),
                "usedGb": round(mem.used / GB, 2),
                "totalGb": round(mem.total / GB, 2),
            }
        finally:
            nv.nvmlShutdown()
    except Exception:  # noqa: BLE001 - NVML may be absent or fail inside the driver
        return None


def sample():
    mem = psutil.virtual_memory()
    disk = psutil.disk_usage(os.getenv("SystemDrive", "") + "/")
    return {
        "checkedAt": datetime.now().astimezone().isoformat(),
        "cpuPercent": psutil.cpu_percent(interval=0.1),
        "memoryUsedGb": round(mem.used / GB, 2),
        "memoryTotalGb": round(mem.total / GB, 2),
        "memoryPercent": mem.percent,
        "diskFreeGb": round(disk.free / GB, 2),
        "diskTotalGb": round(disk.total / GB, 2),
        "gpu": gpu(),
    }


def voice_state():
    """语音引擎状态：接入 voice 模块后反映真实可用性，缺失时保持“待接入”。"""
    try:
        from voice import tts

        return tts.ready()
    except Exception:  # noqa: BLE001 - 语音模块异常不得影响健康检查
        return False, "待接入"


class Health:
    def __init__(self, client):
        self.client = client
        self.network = (False, 0)
        self.expires = 0
        self.lock = asyncio.Lock()

    async def probe(self):
        async with self.lock:
            if monotonic() < self.expires:
                return
            start = monotonic()
            try:
                async with asyncio.timeout(5):
                    response = await self.client.get(
                        "https://open-meteo.com/robots.txt", timeout=5.0
                    )
                    self.network = (
                        response.is_success,
                        round((monotonic() - start) * 1000),
                    )
            except Exception:  # noqa: BLE001 - offline probes must always degrade
                self.network = (False, 0)
            self.expires = monotonic() + 30

    async def read(self, live=False):
        if not live:
            await self.probe()
        result = await asyncio.to_thread(sample)
        online, latency = self.network
        ready, label = voice_state()
        result.update(
            networkOnline=online,
            networkLatencyMs=latency,
            voiceServiceReady=ready,
            voiceEngineLabel=label,
        )
        cpu, mem, disk = (
            result["cpuPercent"],
            result["memoryPercent"],
            result["diskFreeGb"],
        )
        items = [
            ("cpu", "处理器", f"{cpu}%", "当前占用", cpu < 90),
            ("memory", "内存", f"{mem}%", f"共 {result['memoryTotalGb']} GB", mem < 90),
            ("disk", "系统盘", f"{disk} GB", "剩余空间", disk >= 10),
            (
                "network",
                "网络",
                "在线" if online else "未连通",
                f"{latency} ms" if online else "探测失败",
                online,
            ),
            ("voice", "语音", "在线" if ready else "字幕模式", label, ready),
        ]
        result["checks"] = [
            {
                "id": key,
                "label": label,
                "value": value,
                "detail": detail,
                "status": "ok" if ok else "warn",
            }
            for key, label, value, detail, ok in items
        ]
        return result
