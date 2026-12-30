// Generated from src/database.ts by npm run build. Edit the TypeScript source.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
export const DATA_DIR = path.resolve(process.env.NIMBUS_DATA || './data');
// Only the Nimbus user can read the data folder and database files.
try {
    fs.chmodSync(DATA_DIR, 0o700);
    for (const f of fs.readdirSync(DATA_DIR))
        if (/\.db($|[-.])/.test(f))
            fs.chmodSync(path.join(DATA_DIR, f), 0o600);
}
catch { }
fs.mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(path.join(DATA_DIR, 'nimbus.db'));
try {
    fs.chmodSync(path.join(DATA_DIR, 'nimbus.db'), 0o600);
}
catch { }
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS bots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT DEFAULT '',
  instructions TEXT DEFAULT '',
  color TEXT DEFAULT '#c9c2f0',
  effort TEXT DEFAULT 'medium',
  model TEXT DEFAULT '',
  approval_rules TEXT DEFAULT '[]',
  allow_rules TEXT DEFAULT '[]',
  created_at INTEGER DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  goal TEXT DEFAULT '',
  lead_bot_id INTEGER,
  bots_can_talk INTEGER DEFAULT 1,
  created_at INTEGER DEFAULT (unixepoch())
);
CREATE TABLE IF NOT EXISTS room_members (
  room_id INTEGER, bot_id INTEGER, PRIMARY KEY (room_id, bot_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread TEXT NOT NULL,
  author TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'text',
  body TEXT NOT NULL,
  run_id INTEGER,
  created_at INTEGER DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread, id);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id INTEGER, thread TEXT, status TEXT DEFAULT 'queued',
  prompt TEXT, session_id TEXT, cost_usd REAL DEFAULT 0, effort TEXT,
  started_at INTEGER, ended_at INTEGER
);
CREATE TABLE IF NOT EXISTS sessions (
  bot_id INTEGER, thread TEXT, session_id TEXT, PRIMARY KEY (bot_id, thread)
);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id INTEGER, bot_id INTEGER, thread TEXT, tool TEXT, input TEXT,
  status TEXT DEFAULT 'pending', note TEXT,
  created_at INTEGER DEFAULT (unixepoch()), decided_at INTEGER
);
CREATE TABLE IF NOT EXISTS routines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bot_id INTEGER, cron TEXT, prompt TEXT, enabled INTEGER DEFAULT 1, last_run INTEGER
);
`);
db.exec(`
CREATE TABLE IF NOT EXISTS plugins (id TEXT PRIMARY KEY, secrets TEXT DEFAULT '{}', installed_at INTEGER DEFAULT (unixepoch()));
CREATE TABLE IF NOT EXISTS bot_plugins (bot_id INTEGER, plugin_id TEXT, PRIMARY KEY (bot_id, plugin_id));
`);
for (const [col, type] of [['shape', "TEXT DEFAULT 'blob'"], ['template', "TEXT DEFAULT ''"], ['computer', 'INTEGER DEFAULT 0'], ['hidden', 'INTEGER DEFAULT 0'], ['provider', "TEXT DEFAULT 'claude'"]]) {
    if (!db.prepare('PRAGMA table_info(bots)').all().some((c) => c.name === col))
        db.exec(`ALTER TABLE bots ADD COLUMN ${col} ${type}`);
}
// Server settings edited in the app (Settings → Server). Values here override the matching env vars.
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
// Lookups the server does all the time (status, usage, busy chats, pending approvals).
db.exec(`CREATE INDEX IF NOT EXISTS runs_bot_started ON runs(bot_id, started_at);
  CREATE INDEX IF NOT EXISTS runs_thread_status ON runs(thread, status);
  CREATE INDEX IF NOT EXISTS runs_status ON runs(status);
  CREATE INDEX IF NOT EXISTS approvals_status ON approvals(status, bot_id);
  CREATE INDEX IF NOT EXISTS messages_run ON messages(run_id);`);
// A numeric setting, with a default when it is empty (0 is a real value).
export function settingNumber(key, fallback) {
    const v = getSetting(key);
    return v === '' || v === undefined ? fallback : Number(v);
}
export function getSetting(key, envName) {
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get(key);
    return row ? String(row.value) : (envName ? process.env[envName] || '' : '');
}
export function setSetting(key, value) {
    if (value === '' || value == null)
        db.prepare('DELETE FROM settings WHERE key=?').run(key);
    else
        db.prepare('INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}
// Local models only: no bot or helper may use a cloud model (localonly.js).
export const localOnly = () => getSetting('local_only', 'NIMBUS_LOCAL_ONLY') === '1';
if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'files'))
    db.exec("ALTER TABLE messages ADD COLUMN files TEXT DEFAULT '[]'");
if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'queued'))
    db.exec('ALTER TABLE messages ADD COLUMN queued INTEGER DEFAULT 0');
if (!db.prepare('PRAGMA table_info(runs)').all().some((c) => c.name === 'queue_json'))
    db.exec('ALTER TABLE runs ADD COLUMN queue_json TEXT');
if (!db.prepare('PRAGMA table_info(runs)').all().some((c) => c.name === 'parent_run'))
    db.exec('ALTER TABLE runs ADD COLUMN parent_run INTEGER');
// messages.steered_run: the running task this message was sent into. runs.live_json: what is needed to pick a task up
// again after a restart (conversation, process, the last step let through; see resume.ts).
if (!db.prepare('PRAGMA table_info(messages)').all().some((c) => c.name === 'steered_run'))
    db.exec('ALTER TABLE messages ADD COLUMN steered_run INTEGER');
for (const [c, t] of [['source', 'TEXT'], ['quiet', 'INTEGER DEFAULT 0'], ['depth', 'INTEGER DEFAULT 0'], ['fail_reason', 'TEXT'], ['retry_of', 'INTEGER'], ['live_json', 'TEXT']])
    if (!db.prepare('PRAGMA table_info(runs)').all().some((x) => x.name === c))
        db.exec(`ALTER TABLE runs ADD COLUMN ${c} ${t}`);
if (!db.prepare('PRAGMA table_info(routines)').all().some((c) => c.name === 'quiet'))
    db.exec('ALTER TABLE routines ADD COLUMN quiet INTEGER DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS context_notes(thread TEXT PRIMARY KEY, note TEXT);
CREATE TRIGGER IF NOT EXISTS forget_note AFTER DELETE ON messages
WHEN EXISTS(SELECT 1 FROM context_notes WHERE thread=OLD.thread)
AND NOT EXISTS(SELECT 1 FROM messages WHERE thread=OLD.thread)
BEGIN DELETE FROM context_notes WHERE thread=OLD.thread; END;
CREATE INDEX IF NOT EXISTS approvals_run_lookup ON approvals(run_id);
CREATE TABLE IF NOT EXISTS run_metrics(run_id INTEGER PRIMARY KEY, tokens INTEGER, tools INTEGER, failed INTEGER);
CREATE TABLE IF NOT EXISTS run_models(run_id INTEGER PRIMARY KEY, provider TEXT, model TEXT);`);
