import platform
from pathlib import Path

root = Path(SPECPATH).parent
arch = {'arm64': 'aarch64', 'x86_64': 'x86_64'}[platform.machine()]
imports = """
uvicorn.logging uvicorn.loops uvicorn.loops.auto uvicorn.protocols
uvicorn.protocols.http uvicorn.protocols.http.auto uvicorn.protocols.websockets
uvicorn.protocols.websockets.auto uvicorn.lifespan uvicorn.lifespan.on websockets
apscheduler.schedulers.asyncio apscheduler.triggers.date apscheduler.triggers.interval
apscheduler.triggers.cron apscheduler.executors.asyncio apscheduler.jobstores.memory
multipart python_multipart
voice.router voice.lines voice.dispatcher voice.chat voice.tts voice.asr voice.scripts
voice.persona voice.memory_extractor
memory.router memory.context memory.extractor memory.history memory.model_router
memory.neuro_engine memory.profile memory.store
modules.briefing modules.health modules.life_advisor modules.news_advisor
modules.reminders modules.shopping_advisor modules.sysadmin modules.task_router
modules.telemetry modules.cloud_push
core.config core.cost core.db core.ws core.runtime_hooks core.settings core.main
""".split()

analysis = Analysis(
    [str(root / 'core/backend_entry.py')],
    pathex=[str(root)],
    hiddenimports=imports,
    excludes=['pytest', 'ruff', 'tkinter', '_pytest'],
)
pyz = PYZ(analysis.pure)
exe = EXE(
    pyz, analysis.scripts, analysis.binaries, analysis.datas, [],
    name=f'dongchen-backend-{arch}-apple-darwin',
    console=True,
    upx=False,
)
