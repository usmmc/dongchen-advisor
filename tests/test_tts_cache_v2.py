import pytest

from core import db
from voice import tts


@pytest.fixture(autouse=True)
def isolated(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "PATH", tmp_path / "tts.db")
    monkeypatch.setattr(tts, "CACHE_DIR", tmp_path / "audio")
    db.init()


def test_normalized_key_and_pinned_prune(monkeypatch):
    assert tts.cache_key("先生，该喝水了。") == tts.cache_key("先生，该喝水了！")
    tts._dir()
    for key, pinned in (("a" * 64, 0), ("b" * 64, 1)):
        path = tts._dir() / f"{key}.mp3"
        path.write_bytes(b"audio")
        with db.connect() as con:
            con.execute("INSERT INTO tts_cache(hash,path,chars,created_at,pinned,size_bytes) VALUES(?,?,?,?,?,?)", (key, path.name, 1, "2026-01-01", pinned, 5))
    tts.prune_unpinned_cache(0)
    with db.connect() as con:
        assert con.execute("SELECT count(*) FROM tts_cache WHERE pinned=1").fetchone()[0] == 1
        assert con.execute("SELECT count(*) FROM tts_cache WHERE pinned=0").fetchone()[0] == 0


def test_legacy_hash_lookup_still_finds_audio():
    phrase = "先生，该喝水了。"
    key = tts.legacy_cache_key(phrase)
    path = tts._dir() / f"{key}.mp3"
    path.write_bytes(b"legacy audio")
    tts._remember(key, path.name, len(phrase), phrase)
    assert tts.lookup(key) == path
    assert tts.cache_stats()["totalHits"] == 1
