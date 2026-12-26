import sqlite3
from contextlib import closing, contextmanager

from core import config

PATH = config.DATA_DIR / "dongchen.db"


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
        CREATE TABLE IF NOT EXISTS mem_trees(
            id TEXT PRIMARY KEY, name TEXT NOT NULL, domain TEXT NOT NULL, parent_id TEXT,
            weight REAL NOT NULL DEFAULT 1.0, tree_version INTEGER NOT NULL DEFAULT 1,
            neuron_count INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS mem_neurons(
            id TEXT PRIMARY KEY, legacy_memory_id INTEGER UNIQUE, tree_id TEXT NOT NULL,
            kind TEXT NOT NULL CHECK(kind IN ('anchor','episode','fact','procedure')),
            content TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
            importance INTEGER NOT NULL DEFAULT 3, confidence REAL NOT NULL DEFAULT 0.8,
            state TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(state IN ('ACTIVE','DORMANT','DELETED')),
            valid_from TEXT NOT NULL, valid_until TEXT, recorded_at TEXT NOT NULL, superseded_by TEXT,
            pinned INTEGER NOT NULL DEFAULT 0, recall_count INTEGER NOT NULL DEFAULT 0,
            last_recalled_at TEXT, activation REAL NOT NULL DEFAULT 1.0, embedding BLOB,
            embed_model TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT 'auto',
            pending_consolidation INTEGER NOT NULL DEFAULT 0);
        CREATE INDEX IF NOT EXISTS neuron_tree ON mem_neurons(tree_id,state);
        CREATE VIRTUAL TABLE IF NOT EXISTS mem_neurons_fts USING fts5(content,summary,tags);
        CREATE TRIGGER IF NOT EXISTS neuron_add AFTER INSERT ON mem_neurons BEGIN
            INSERT INTO mem_neurons_fts(rowid,content,summary,tags) VALUES(new.rowid,new.content,new.summary,new.tags); END;
        CREATE TRIGGER IF NOT EXISTS neuron_edit AFTER UPDATE OF content,summary,tags ON mem_neurons BEGIN
            UPDATE mem_neurons_fts SET content=new.content,summary=new.summary,tags=new.tags WHERE rowid=old.rowid; END;
        CREATE TRIGGER IF NOT EXISTS neuron_del AFTER DELETE ON mem_neurons BEGIN
            DELETE FROM mem_neurons_fts WHERE rowid=old.rowid; END;
        CREATE TABLE IF NOT EXISTS mem_fibers(
            id TEXT PRIMARY KEY, src_id TEXT NOT NULL, dst_id TEXT NOT NULL,
            fiber_type TEXT NOT NULL CHECK(fiber_type IN ('HIERARCHY','TEMPORAL','ASSOCIATIVE','PRIMED_SHORTCUT','TRIGGER')),
            relation TEXT NOT NULL DEFAULT '', weight REAL NOT NULL DEFAULT 0.6,
            inhibition REAL NOT NULL DEFAULT 0.0, state TEXT NOT NULL DEFAULT 'ACTIVE',
            valid_from TEXT NOT NULL, valid_until TEXT, recorded_at TEXT NOT NULL,
            superseded_by TEXT, hit_count INTEGER NOT NULL DEFAULT 0, last_used_at TEXT,
            UNIQUE(src_id,dst_id,fiber_type,relation));
        CREATE INDEX IF NOT EXISTS fiber_dst ON mem_fibers(dst_id);
        CREATE TABLE IF NOT EXISTS mem_primed_capsules(
            id TEXT PRIMARY KEY, anchor_neuron_id TEXT NOT NULL, tree_id TEXT NOT NULL,
            tree_version INTEGER NOT NULL, trigger_keywords TEXT NOT NULL DEFAULT '[]',
            capsule_json TEXT NOT NULL, confidence REAL NOT NULL DEFAULT 0.7,
            expires_at TEXT NOT NULL, created_at TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS mem_capsule_keys(keyword TEXT, capsule_id TEXT,
            PRIMARY KEY(keyword,capsule_id)) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS capsule_ref ON mem_capsule_keys(capsule_id);
        CREATE TRIGGER IF NOT EXISTS capsule_del AFTER DELETE ON mem_primed_capsules BEGIN
            DELETE FROM mem_capsule_keys WHERE capsule_id=old.id; END;
        CREATE TABLE IF NOT EXISTS prospective_triggers(
            id TEXT PRIMARY KEY, neuron_id TEXT, tree_id TEXT NOT NULL, title TEXT NOT NULL,
            spoken_prompt TEXT NOT NULL, trigger_type TEXT NOT NULL CHECK(trigger_type IN
            ('time_window','weather','keyword','entity_reunion','habit_deviation','idle')),
            trigger_expr TEXT NOT NULL DEFAULT '{}', confidence REAL NOT NULL DEFAULT 0.75,
            value_score REAL NOT NULL DEFAULT 0.75, status TEXT NOT NULL DEFAULT 'pending',
            fire_after TEXT, expires_at TEXT, last_evaluated_at TEXT, fired_at TEXT,
            feedback TEXT, created_at TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS trigger_owner ON prospective_triggers(neuron_id);
        CREATE TABLE IF NOT EXISTS habit_patterns(
            id TEXT PRIMARY KEY, domain TEXT NOT NULL, pattern_key TEXT NOT NULL UNIQUE,
            pattern_json TEXT NOT NULL, accept_count INTEGER NOT NULL DEFAULT 0,
            dismiss_count INTEGER NOT NULL DEFAULT 0, interruption_cost REAL NOT NULL DEFAULT 0.30,
            confidence REAL NOT NULL DEFAULT 0.5, updated_at TEXT NOT NULL);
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
        CREATE TABLE IF NOT EXISTS task_history(
            id TEXT PRIMARY KEY, tool TEXT, task TEXT, summary TEXT, status TEXT,
            created_at TEXT, deadline TEXT, result TEXT);
        """)
        con.executemany(
            "INSERT OR IGNORE INTO mem_trees(id,name,domain,updated_at) VALUES(?,?,?,CURRENT_TIMESTAMP)",
            [(key,name,key) for key,name in {
                "work":"工作与项目", "family":"家庭与人际", "health":"健康与作息",
                "lifestyle":"饮食与消费品味", "schedule":"行程与日常计划"
            }.items()],
        )
        columns = {r[1] for r in con.execute("PRAGMA table_info(tts_cache)")}
        for name, definition in {
            "hit_count":"INTEGER NOT NULL DEFAULT 0", "last_used_at":"TEXT",
            "pinned":"INTEGER NOT NULL DEFAULT 0", "size_bytes":"INTEGER NOT NULL DEFAULT 0",
            "text_preview":"TEXT NOT NULL DEFAULT ''", "normalized_hash":"TEXT",
        }.items():
            if name not in columns:
                con.execute(f"ALTER TABLE tts_cache ADD COLUMN {name} {definition}")
        con.execute("CREATE INDEX IF NOT EXISTS tts_normalized ON tts_cache(normalized_hash)")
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


config.register_setting_reader(get)
