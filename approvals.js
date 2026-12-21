// Generated from src/approvals.ts by npm run build. Edit the TypeScript source.
// Approvals: one module for the rules of a pending action (create, decide, expire, wait).
// The server adds what happens around a decision (the chat card, the trace, the live update). The app
// reads an approval in one shape everywhere: { id, run_id, bot_id, thread, tool, input, status, note, created_at, decided_at }.
import { q } from './db.js';
import { redact } from './redact.js';
import { record } from './trajectory.js';
const waiters = new Map(); // approval id -> Set of resolve functions
export function createApproval({ runId, botId, thread, tool, input, why = null }) {
    const r = q('INSERT INTO approvals (run_id, bot_id, thread, tool, input) VALUES (?,?,?,?,?)')
        .run(runId, botId, thread, tool, redact(JSON.stringify(input || {})));
    const id = Number(r.lastInsertRowid);
    record(runId, 'approval_request', { approval: id, bot: botId, thread, tool, input: input || {}, ...(why ? { why } : {}) });
    return id;
}
export function getApproval(id) {
    const a = q('SELECT * FROM approvals WHERE id=?').get(Number(id));
    return a ? { ...a, input: JSON.parse(a.input || '{}') } : null;
}
export function listPending() {
    return q("SELECT * FROM approvals WHERE status='pending' ORDER BY id").all().map((a) => ({ ...a, input: JSON.parse(a.input || '{}') }));
}
// Returns the decided approval. Throws 409 when it was already decided (or doesn't exist).
export function decideApproval(id, { decision, note = null }) {
    const a = getApproval(id);
    if (!a || a.status !== 'pending')
        throw Object.assign(new Error('Already decided'), { status: 409 });
    const status = decision === 'approve' ? 'approved' : 'rejected';
    q('UPDATE approvals SET status=?, note=?, decided_at=unixepoch() WHERE id=?').run(status, note || null, a.id);
    record(a.run_id, 'approval_decision', { approval: a.id, bot: a.bot_id, thread: a.thread, tool: a.tool, decision: status, note: note || null, waitedSec: Math.max(0, Math.floor(Date.now() / 1000) - a.created_at) });
    notify(a.id);
    return { ...a, status, note };
}
// Cancel approvals that can no longer be answered (a run ended, or the server restarted).
export function expireApprovals(runId = null) {
    if (runId == null)
        q("UPDATE approvals SET status='expired' WHERE status='pending'").run();
    else
        q("UPDATE approvals SET status='expired', decided_at=unixepoch() WHERE run_id=? AND status='pending'").run(runId);
}
// Resolves when the approval is decided, or after timeoutMs (then the caller reports the current status).
export function waitForDecision(id, timeoutMs = 50000) {
    return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); waiters.get(id)?.delete(done); resolve(); };
        const timer = setTimeout(done, timeoutMs);
        if (!waiters.has(id))
            waiters.set(id, new Set());
        waiters.get(id).add(done);
    });
}
function notify(id) {
    for (const fn of waiters.get(id) || [])
        fn();
    waiters.delete(id);
}
// The user's decision route. server.js passes in what happens around a decision (chat card, trace, live update).
export function registerApprovals(route, { json, body, broadcast, parseBot, saveBot, rememberRule, updateMessage, markTraceWaiting }) {
    route('POST', '/api/approvals/:id', async (req, res, p) => {
        const { decision, note, remember } = await body(req);
        const before = getApproval(p.id);
        let a;
        try {
            a = decideApproval(p.id, { decision, note });
        }
        catch (e) {
            return json(res, e.status || 500, { error: e.message });
        } // 409 if already decided
        if (remember && a.status === 'approved' && before) {
            const bot = parseBot(q('SELECT * FROM bots WHERE id=?').get(a.bot_id));
            const rule = rememberRule(a.tool, before.input, remember);
            if (!bot.allow_rules.includes(rule))
                saveBot(bot.id, { allow_rules: JSON.stringify([...bot.allow_rules, rule]) });
        }
        const msg = q("SELECT * FROM messages WHERE kind='approval' AND run_id=? AND body LIKE ?").get(a.run_id, `%"approvalId":${a.id},%`);
        if (msg)
            updateMessage(msg.id, { ...JSON.parse(msg.body), status: a.status, note: note || null });
        markTraceWaiting(a.run_id, a.tool, false);
        broadcast('approvals_changed', {});
        json(res, 200, { ok: true });
    });
}
