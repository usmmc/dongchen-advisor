"""兼容 docs/api-contract.md 约定的 `voice.lines.build_briefing` 钩子路径。"""

from voice.scripts import (  # noqa: F401
    build_briefing,
    clip,
    date_line,
    greeting,
    hardware_line,
    holiday_name,
    period,
    reminder_line,
    spoken_summary,
    todo_line,
    weather_line,
)
