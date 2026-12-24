from datetime import date

from core import config, db
from modules.health import checkin, delete_checkin, summary


def test_health_checkins_and_summary(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "test.db")
    monkeypatch.setattr(config, "env", {})
    db.init()
    water = checkin("water", 2)
    checkin("exercise", 25)
    checkin("stretch", 1, date.today().isoformat())
    assert summary(7)["today"]["water"] == 2
    assert summary(7)["today"]["exercise"] == 25
    assert delete_checkin(water["id"])
    assert summary(7)["today"]["water"] == 0
