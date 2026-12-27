import multiprocessing
import sys

from core.main import run_server


def _configure_utf8_streams():
    for stream in (sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            try:
                reconfigure(encoding="utf-8", errors="replace")
            except (OSError, ValueError):
                pass


if __name__ == "__main__":
    _configure_utf8_streams()
    multiprocessing.freeze_support()
    run_server()
