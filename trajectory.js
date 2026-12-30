// Generated from src/trajectory.ts by npm run build. Edit the TypeScript source.
// Trajectory log: every run's events (turns, tool calls, approvals, hand-offs, diffs, errors) as an append-only
// JSONL stream per run, data/trajectories/<yyyy-mm>/<run id>.jsonl, written by the server as things happen
// (outside the Claude process). Lines are only ever appended, never rewritten. Every string goes through
// redact.js first. Approvals, routine skips, refused runs and hand-offs also land in the audit table, so
// GET /api/audit can search and filter them.
import fs from 'node:fs';
import path from 'node:path';
import { q, db, DATA_DIR } from './db.js';
import { redact } from './redact.js';
export const TRAJ_DIR = path.join(DATA_DIR, 'trajectories');
db.exec(`CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER, type TEXT, run_id INTEGER, bot_id INTEGER, thread TEXT,
  tool TEXT, decision TEXT, note TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS audit_at ON audit(at);
CREATE INDEX IF NOT EXISTS audit_type ON audit(type, bot_id);`);
// Event types that are also audit rows.
const AUDIT = new Set(['approval_request', 'approval_decision', 'approval_forwarded', 'approval_expired', 'routine_skip', 'run_refused', 'handoff', 'handoff_refused', 'retry', 'guard_deny']);
const MAX_STR = 4000;
// Redact every string (and clip very long ones) so no secret or huge output lands on disk.
export function scrub(v, depth = 0) {
    if (typeof v === 'string') {
        const s = redact(v);
        return s.length > MAX_STR ? s.slice(0, MAX_STR) + `… [${s.length - MAX_STR} more chars]` : s;
    }
    if (v == null || typeof v !== 'object' || depth > 6)
        return v;
    if (Array.isArray(v))
        return v.slice(0, 200).map((x) => scrub(x, depth + 1));
    const o = {};
    for (const [k, x] of Object.entries(v))
        o[k] = /^(token|password|secret|api[_-]?key|authorization)$/i.test(k) && typeof x === 'string' ? '[REDACTED]' : scrub(x, depth + 1);
    return o;
}
const files = new Map(); // run id -> file path (the month the run started in)
function fileFor(runId) {
    let f = files.get(runId);
    if (f)
        return f;
    f = findFile(runId);
    if (!f) {
        const d = new Date(), month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        fs.mkdirSync(path.join(TRAJ_DIR, month), { recursive: true });
        f = path.join(TRAJ_DIR, month, `${runId}.jsonl`);
    }
    files.set(runId, f);
    if (files.size > 500)
        files.delete(files.keys().next().value);
    return f;
}
function findFile(runId) {
    let months = [];
    try {
        months = fs.readdirSync(TRAJ_DIR).sort().reverse();
    }
    catch {
        return null;
    }
    for (const m of months) {
        const f = path.join(TRAJ_DIR, m, `${Number(runId)}.jsonl`);
        if (fs.existsSync(f))
            return f;
    }
    return null;
}
// When a run last did anything (unix ms), or 0.
export function lastEventAt(runId) { const f = findFile(runId); try {
    return f ? fs.statSync(f).mtimeMs : 0;
}
catch {
    return 0;
} }
// record(runId, type, data): one event. runId may be null for events with no run (e.g. a skipped routine):
// those go to the audit table only. Never throws (logging must not break a run).
export function record(runId, type, data = {}) {
    try {
        const ev = { t: Date.now(), type, ...scrub(data) };
        if (runId != null) {
            ev.run = Number(runId);
            fs.appendFileSync(fileFor(Number(runId)), JSON.stringify(ev) + '\n', { mode: 0o600 });
        }
        if (AUDIT.has(type)) {
            const extra = { ...ev };
            for (const k of ['t', 'type', 'run', 'bot', 'thread', 'tool', 'decision', 'note'])
                delete extra[k];
            q('INSERT INTO audit (at, type, run_id, bot_id, thread, tool, decision, note, detail) VALUES (?,?,?,?,?,?,?,?,?)')
                .run(Math.floor(ev.t / 1000), type, runId == null ? null : Number(runId), ev.bot ?? null, ev.thread ?? null, ev.tool ?? null, ev.decision ?? null, ev.note ?? null, JSON.stringify(extra));
        }
    }
    catch (e) {
        console.error('trajectory', runId, type, e.message);
    }
}
export function readTrajectory(runId) {
    const f = findFile(runId);
    if (!f)
        return null;
    return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try {
        return JSON.parse(l);
    }
    catch {
        return null;
    } }).filter(Boolean);
}
// Search the audit log: { bot, type (exact or prefix like "approval"), q (text), since (unix seconds), limit }.
export function searchAudit({ bot, type, q: text, since, limit = 200 } = {}) {
    const where = [], args = [];
    if (bot) {
        where.push('bot_id=?');
        args.push(Number(bot));
    }
    if (type) {
        where.push('(type=? OR type LIKE ?)');
        args.push(type, type + '_%');
    }
    if (since) {
        where.push('at>=?');
        args.push(Number(since));
    }
    if (text) {
        where.push("(IFNULL(tool,'') || ' ' || IFNULL(note,'') || ' ' || IFNULL(decision,'') || ' ' || IFNULL(detail,'')) LIKE ?");
        args.push(`%${text}%`);
    }
    const sql = `SELECT * FROM audit ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
    return db.prepare(sql).all(...args, Math.min(1000, Math.max(1, Number(limit) || 200)))
        .map((r) => ({ ...r, detail: JSON.parse(String(r.detail || '{}')) }));
}
// Watches Claude Code's stream-json output for the trajectory: assistant text (turns), tool calls (name and a
// short input summary; Edit/Write also keep the diff) and tool results (output size, error or not).
export function trajectoryTap(runId) {
    let buf = '';
    const names = new Map();
    const summary = (name, input = {}) => String(input.command ?? input.file_path ?? input.notebook_path ?? input.url ?? input.pattern ?? input.query ?? JSON.stringify(input)).slice(0, 300);
    const size = (c) => (typeof c === 'string' ? c.length : Array.isArray(c) ? c.reduce((n, b) => n + String(b?.text ?? '').length, 0) : JSON.stringify(c ?? '').length);
    function line(l) {
        let m;
        try {
            m = JSON.parse(l);
        }
        catch {
            return;
        }
        if (m.type === 'system' && m.subtype === 'init')
            record(runId, 'session', { session: m.session_id, model: m.model });
        for (const b of (m.type === 'assistant' || m.type === 'user') && Array.isArray(m.message?.content) ? m.message.content : []) {
            if (b.type === 'text' && m.type === 'assistant' && b.text?.trim())
                record(runId, 'turn', { role: 'assistant', text: b.text });
            else if (b.type === 'tool_use') {
                names.set(b.id, b.name);
                record(runId, 'tool_call', { id: b.id, tool: b.name, input: summary(b.name, b.input) });
                if (/^(Edit|MultiEdit|Write)$/.test(b.name))
                    record(runId, 'diff', { tool: b.name, file: b.input?.file_path, old: b.input?.old_string ?? (b.input?.edits ? JSON.stringify(b.input.edits) : undefined), new: b.input?.new_string ?? b.input?.content });
            }
            else if (b.type === 'tool_result')
                record(runId, 'tool_result', { id: b.tool_use_id, tool: names.get(b.tool_use_id), bytes: size(b.content), error: !!b.is_error });
        }
        if (m.type === 'result')
            record(runId, 'result', { error: !!m.is_error, cost: m.total_cost_usd, turns: m.num_turns, subtype: m.subtype });
    }
    return {
        feed(chunk) {
            buf += chunk;
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const l = buf.slice(0, i);
                buf = buf.slice(i + 1);
                if (l.trim())
                    line(l);
            }
            if (buf.length > 4e6)
                buf = '';
        },
    };
}
// Why a run failed, in a word the UI can show and filter on: timeout, rate_limit, rejected, crashed, interrupted, refused.
export function failReason({ timedOut, stderr = '', reply = '', code, rejected }) {
    if (timedOut)
        return 'timeout';
    if (/rate.?limit|usage limit|429|overloaded|limit reached|quota/i.test(stderr + '\n' + reply))
        return 'rate_limit';
    if (rejected)
        return 'rejected';
    return code == null ? 'crashed' : `crashed (exit ${code})`;
}
