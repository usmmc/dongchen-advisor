"""Run against a local single-worker service. Removes only the created reminder."""

import itertools
import json
from datetime import datetime, timedelta
from time import monotonic

import httpx
import psutil
from websockets.sync.client import connect


def smoke(client, ws):
    for path in ["system/health", "briefing/today", "cost/summary"]:
        response = client.get(path).raise_for_status()
        print(
            path,
            response.status_code,
            {
                k: v
                for k, v in response.json().items()
                if k not in {"checks", "health", "todos", "highlights", "spokenLines"}
            },
        )
    at = datetime.now() + timedelta(seconds=5)
    response = client.post(
        "reminders", json={"title": "P2-1 smoke", "at": at.isoformat()}
    )
    assert response.status_code == 201
    rid = response.json()["id"]
    path = "reminders/" + rid
    try:
        assert any(item["id"] == rid for item in client.get("reminders").json())
        assert client.patch(path, json={"title": "P2-1 edited"}).status_code == 200
        print("create/list/patch 201/200/200")
        telemetry = []
        fired = False
        deadline = monotonic() + 20
        while not fired or len(telemetry) < 5:
            event = json.loads(ws.recv(timeout=max(0, deadline - monotonic())))
            if event["type"] == "telemetry":
                telemetry.append(datetime.fromisoformat(event["ts"]))
            elif event["type"] == "reminder" and event["payload"]["id"] == rid:
                assert event["payload"]["title"] == "P2-1 edited"
                fired = True
        print(
            "reminder received; telemetry seconds",
            [
                (b - a).total_seconds()
                for a, b in itertools.pairwise(telemetry)
            ],
        )
        for action in ["snooze", "mute_today", "ack"]:
            assert client.post(path + "/action", json={"action": action}).json()["ok"]
            print(action, 200)
    finally:
        assert client.delete(path).status_code == 204
        assert client.get(path).status_code == 404
        print("delete/get 204/404")


if __name__ == "__main__":
    process = psutil.Process(
        next(
            c.pid
            for c in psutil.net_connections("tcp")
            if c.laddr == ("127.0.0.1", 18765) and c.status == "LISTEN"
        )
    )
    with (
        httpx.Client(base_url="http://127.0.0.1:18765/api/", timeout=8) as client,
        connect("ws://127.0.0.1:18765/ws/events") as ws,
    ):
        process.cpu_percent()
        smoke(client, ws)
        print("server CPU %", process.cpu_percent())
