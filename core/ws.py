import asyncio
from datetime import datetime

from fastapi import WebSocket, WebSocketDisconnect

from core.config import ORIGINS


class Hub:
    def __init__(self):
        self.clients = set()

    async def listen(self, ws: WebSocket):
        if ws.headers.get("origin") not in [None, *ORIGINS]:
            await ws.close(code=1008)
            return
        try:
            await ws.accept()
            self.clients.add(ws)
            while (await ws.receive())["type"] != "websocket.disconnect":
                pass
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            self.clients.discard(ws)

    async def broadcast(self, kind, payload):
        event = {
            "type": kind,
            "ts": datetime.now().astimezone().isoformat(),
            "payload": payload,
        }

        async def send(ws):
            try:
                await asyncio.wait_for(ws.send_json(event), 1)
            except (OSError, RuntimeError, TimeoutError):
                self.clients.discard(ws)

        await asyncio.gather(
            *(send(ws) for ws in tuple(self.clients)), return_exceptions=True
        )
