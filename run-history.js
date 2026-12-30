// Generated from src/run-history.ts by npm run build. Edit the TypeScript source.
import { q } from './db.js';
import { record, readTrajectory } from './trajectory.js';
export function registerRunHistory(route, { json, runBot, stopRun, resumeRun, botStatus }) {
    q('CREATE INDEX IF NOT EXISTS runs_retry ON runs(retry_of)').run();
    route('GET', '/api/runs', (req, res, p, url) => {
        const params = url.searchParams;
        const where = [], args = [];
        if (params.has('bot')) {
            where.push('bot_id=?');
            args.push(Number(params.get('bot')));
        }
        if (params.has('before')) {
            where.push('id<?');
            args.push(Number(params.get('before')));
        }
        if (params.get('failed') === '1')
            where.push("status IN ('error','interrupted','stopped')");
        const runs = q(`SELECT id,bot_id,thread,status,source,started_at,ended_at,fail_reason,retry_of,
      substr(prompt,1,220) AS prompt, (SELECT MAX(x.id) FROM runs x WHERE x.retry_of=r.id) AS retried_by
      FROM runs r ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 31`).all(...args);
        json(res, 200, { more: runs.length > 30, runs: runs.slice(0, 30) });
    });
    route('GET', '/api/activity', (req, res) => {
        const bots = q('SELECT id,name FROM bots ORDER BY name').all();
        const waiting = new Set(q("SELECT DISTINCT bot_id FROM approvals WHERE status='pending'").all().map(r => r.bot_id));
        for (const bot of bots)
            bot.label = waiting.has(bot.id) ? 'Waiting for approval' : botStatus.get(bot.id)?.label || 'Idle';
        const active = q(`SELECT id,bot_id,status,thread,substr(prompt,1,140) AS prompt FROM runs
      WHERE status IN ('running','queued') ORDER BY id`).all();
        json(res, 200, { bots, active });
    });
    route('POST', '/api/runs/:id/stop', (req, res, p) => { stopRun(p.id); json(res, 200, { ok: true }); });
    // A task a restart cut off: carry on in the same conversation (resume.ts).
    route('POST', '/api/runs/:id/resume', (req, res, p) => { try {
        json(res, 200, { ok: true, runId: resumeRun(p.id) });
    }
    catch (e) {
        json(res, e.status || 500, { error: e.message });
    } });
    // Trajectory (append-only event log of one run) and the hook point for a Replay view: the events in order,
    // plus the run row, its parent and child runs (hand-offs) and retries.
    route('GET', '/api/runs/:id/trajectory', (req, res, p) => {
        const run = q('SELECT id, bot_id, thread, status, source, parent_run, retry_of, fail_reason, cost_usd, started_at, ended_at FROM runs WHERE id=?').get(Number(p.id));
        if (!run)
            return json(res, 404, { error: 'No such run' });
        const children = q('SELECT id, bot_id, status FROM runs WHERE parent_run=? ORDER BY id').all(run.id);
        const retries = q('SELECT id, status FROM runs WHERE retry_of=? ORDER BY id').all(run.id);
        json(res, 200, { run, children, retries, events: readTrajectory(run.id) || [] });
    });
    // Dead-letter list: runs that failed (timeout, rate limit, rejected, crashed, interrupted, refused), newest first.
    route('GET', '/api/runs/failed', (req, res, _p, url) => {
        const since = Number(url.searchParams.get('since')) || Math.floor(Date.now() / 1000) - 7 * 86400;
        json(res, 200, { runs: q(`SELECT r.id, r.bot_id, r.thread, r.status, r.source, r.fail_reason, r.ended_at, substr(r.prompt, 1, 200) AS prompt,
        (SELECT MAX(id) FROM runs x WHERE x.retry_of = r.id) AS retried_by
      FROM runs r WHERE r.status IN ('error','interrupted') AND COALESCE(r.ended_at, r.started_at, 0) >= ? ORDER BY r.id DESC LIMIT 200`).all(since) });
    });
    // Retry: the same prompt again, in the same thread, as the same source, through runBot (so budgets, the
    // sandbox check and the queue all apply). Only for runs that ended without finishing.
    route('POST', '/api/runs/:id/retry', (req, res, p) => {
        const run = q('SELECT * FROM runs WHERE id=?').get(Number(p.id));
        if (!run)
            return json(res, 404, { error: 'No such run' });
        if (!['error', 'interrupted', 'stopped'].includes(run.status))
            return json(res, 409, { error: `Only failed, interrupted or stopped runs can be retried (this one is ${run.status}).` });
        if (run.source?.startsWith('mission:'))
            return json(res, 409, { error: 'Resume from Missions to preserve dependencies and limits.' });
        if (!run.prompt || /^\/compact\b/i.test(run.prompt))
            return json(res, 409, { error: 'Nothing to retry.' });
        if (!q('SELECT 1 FROM bots WHERE id=?').get(run.bot_id))
            return json(res, 404, { error: 'That bot no longer exists.' });
        const active = q("SELECT id FROM runs WHERE retry_of=? AND status IN ('queued','running')").get(run.id);
        if (active)
            return json(res, 409, { error: 'Retry #' + active.id + ' is already active.' });
        const newId = runBot({ botId: run.bot_id, thread: run.thread, prompt: run.prompt, source: run.source || 'user', parentRun: run.parent_run, depth: run.depth || 0, quiet: !!run.quiet });
        q('UPDATE runs SET retry_of=? WHERE id=?').run(run.id, newId);
        record(run.id, 'retry', { bot: run.bot_id, thread: run.thread, newRun: newId, reason: run.fail_reason });
        record(newId, 'retry_of', { of: run.id });
        json(res, 200, { ok: true, runId: newId, status: q('SELECT status FROM runs WHERE id=?').get(newId)?.status });
    });
}
