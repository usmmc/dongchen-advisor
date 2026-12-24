import sqlite3
from contextlib import closing, contextmanager

from core.config import ROOT

PATH = ROOT / "data" / "dongchen.db"


@contextmanager
def connect():
    with closing(sqlite3.connect(PATH)) as con, con:
        con.row_factory = sqlite3.Row
        yield con


def init():
    PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as con:
        con.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS reminders(
            id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
            repeat TEXT NOT NULL, at TEXT NOT NULL, enabled INTEGER NOT NULL,
            nextAt TEXT, snoozeAt TEXT, mutedOn TEXT);
        CREATE TABLE IF NOT EXISTS tts_cache(
            hash TEXT PRIMARY KEY, path TEXT NOT NULL, chars INTEGER, created_at TEXT);
        CREATE TABLE IF NOT EXISTS cost_ledger(
            id INTEGER PRIMARY KEY, at TEXT NOT NULL, kind TEXT NOT NULL, units INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS ledger_at ON cost_ledger(at);
        CREATE TABLE IF NOT EXISTS user_profile(key TEXT PRIMARY KEY, value TEXT);
        CREATE TABLE IF NOT EXISTS memories(
            id INTEGER PRIMARY KEY,
            category TEXT NOT NULL DEFAULT 'fact',
            content TEXT NOT NULL,
            tags TEXT NOT NULL DEFAULT '[]',
            importance INTEGER NOT NULL DEFAULT 3,
            source TEXT NOT NULL DEFAULT 'manual',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(content);
        CREATE TRIGGER IF NOT EXISTS mem_add AFTER INSERT ON memories BEGIN
            INSERT INTO memories_fts(rowid, content) VALUES(new.id, new.content); END;
        CREATE TRIGGER IF NOT EXISTS mem_edit AFTER UPDATE ON memories BEGIN
            UPDATE memories_fts SET rowid=new.id, content=new.content WHERE rowid=old.id; END;
        CREATE TRIGGER IF NOT EXISTS mem_del AFTER DELETE ON memories BEGIN
            DELETE FROM memories_fts WHERE rowid=old.id; END;
        CREATE TABLE IF NOT EXISTS conversations(id INTEGER PRIMARY KEY, session_id TEXT,
            role TEXT, content TEXT, voice_summary TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS health_logs(id INTEGER PRIMARY KEY, kind TEXT, value REAL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP);
        CREATE TABLE IF NOT EXISTS news_subscriptions(
            id INTEGER PRIMARY KEY AUTOINCREMENT, topic_type TEXT NOT NULL,
            name TEXT NOT NULL, source_url TEXT NOT NULL, keywords TEXT NOT NULL DEFAULT '',
            enabled INTEGER NOT NULL DEFAULT 1);
        CREATE TABLE IF NOT EXISTS news_cache(
            id INTEGER PRIMARY KEY AUTOINCREMENT, fetched_at TEXT NOT NULL,
            payload TEXT NOT NULL, stale INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS file_op_logs(
            plan_id TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL);
        """)
        memory_columns = {
            row[1] for row in con.execute("PRAGMA table_info(memories)").fetchall()
        }
        migrations = {
            "category": "ALTER TABLE memories ADD COLUMN category TEXT NOT NULL DEFAULT 'fact'",
            "tags": "ALTER TABLE memories ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'",
            "importance": "ALTER TABLE memories ADD COLUMN importance INTEGER NOT NULL DEFAULT 3",
            "source": "ALTER TABLE memories ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'",
            "updated_at": "ALTER TABLE memories ADD COLUMN updated_at TEXT",
        }
        for column, statement in migrations.items():
            if column not in memory_columns:
                con.execute(statement)
        con.execute("UPDATE memories SET updated_at=COALESCE(updated_at, created_at, CURRENT_TIMESTAMP)")
        conversation_columns = {
            row[1] for row in con.execute("PRAGMA table_info(conversations)").fetchall()
        }
        if "voice_summary" not in conversation_columns:
            con.execute("ALTER TABLE conversations ADD COLUMN voice_summary TEXT")


def get(key):
    with connect() as con:
        row = con.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
        return row[0] if row else None


def put(key, value):
    with connect() as con:
        con.execute("INSERT OR REPLACE INTO settings VALUES(?,?)", (key, value))
