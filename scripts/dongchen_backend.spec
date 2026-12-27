import sys
import platform
from pathlib import Path
from PyInstaller.utils.hooks import collect_data_files, collect_submodules

root = Path(SPECPATH).parent
arch = {
    'arm64': 'aarch64',
    'aarch64': 'aarch64',
    'amd64': 'x86_64',
    'x86_64': 'x86_64',
}.get(platform.machine().lower(), platform.machine().lower())
os_triple = {
    'win32': 'pc-windows-msvc',
    'darwin': 'apple-darwin',
    'linux': 'unknown-linux-gnu',
}[sys.platform]
imports = """
uvicorn.logging uvicorn.loops uvicorn.loops.auto uvicorn.protocols
uvicorn.protocols.http uvicorn.protocols.http.auto uvicorn.protocols.websockets
uvicorn.protocols.websockets.auto uvicorn.lifespan uvicorn.lifespan.on websockets
apscheduler.schedulers.asyncio apscheduler.triggers.date apscheduler.triggers.interval
apscheduler.triggers.cron apscheduler.executors.asyncio apscheduler.jobstores.memory
multipart python_multipart
voice.router voice.lines voice.dispatcher voice.chat voice.tts voice.asr voice.scripts
voice.persona voice.memory_extractor
memory.router memory.associator memory.context memory.extractor memory.history
memory.model_router memory.neuro_engine memory.profile memory.store
memory.weights memory.data_curator memory.evaluator memory.trainer memory.training_api
memory.temporal_parser memory.schedule_hub cn2an proces chinese_calendar
modules.briefing modules.health modules.life_advisor modules.news_advisor
modules.reminders modules.shopping_advisor modules.sysadmin modules.task_router
modules.schedule_hub
modules.telemetry modules.cloud_push modules.web_search modules.visual_scene
modules.beta_telemetry
core.config core.cost core.db core.ws core.runtime_hooks core.settings core.main
trafilatura
""".split()
imports += collect_submodules('trafilatura')
if sys.platform == 'win32':
    imports += ['pyttsx3.drivers', 'pyttsx3.drivers.sapi5', 'winreg']
datas = collect_data_files('trafilatura') + collect_data_files('cn2an') + collect_data_files('chinese_calendar')

analysis = Analysis(
    [str(root / 'core/backend_entry.py')],
    pathex=[str(root)],
    datas=datas,
    hiddenimports=imports,
    excludes=['pytest', 'ruff', 'tkinter', '_pytest'],
)
pyz = PYZ(analysis.pure)
exe = EXE(
    pyz, analysis.scripts, analysis.binaries, analysis.datas, [],
    name=f'dongchen-backend-{arch}-{os_triple}',
    console=True,
    upx=False,
)
