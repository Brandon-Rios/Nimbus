// Reconcile persisted work before the runner schedules any new jobs.
import { q } from './db.js';
import { record } from './trajectory.js';

export function recoverQueue() {
  const jobs = [];
  // Chat messages that were waiting their turn go back in the queue, in order; everything else was cut off.
  const unfinished = q(`SELECT id, bot_id, thread, status, queue_json FROM runs
    WHERE status IN ('running','queued') ORDER BY id`).all();
  q('UPDATE messages SET queued=0 WHERE queued=1').run();
  for (const r of unfinished) {
    let p = null;
    if (r.status === 'queued' && r.queue_json) {
      try { p = JSON.parse(r.queue_json); } catch { /* Interrupt this entry and continue recovery. */ }
    }
    const restorable = Number.isSafeInteger(p?.msgId) && p.botId === r.bot_id && p.thread === r.thread
      && typeof p.text === 'string' && typeof p.suffix === 'string'
      && q('SELECT 1 FROM messages WHERE id=? AND thread=?').get(p.msgId, r.thread)
      && q('SELECT 1 FROM bots WHERE id=?').get(r.bot_id);
    if (!restorable) {
      const reason = r.status === 'queued' && r.queue_json != null
        ? 'interrupted (invalid saved queue entry)' : 'interrupted (Nimbus restarted)';
      q("UPDATE runs SET status='interrupted', ended_at=unixepoch(), fail_reason=? WHERE id=?").run(reason, r.id);
      record(r.id, 'run_end', { status: 'interrupted', reason });
      continue;
    }
    jobs.push({ runId: r.id, entry: p });
    q('UPDATE messages SET queued=1 WHERE id=?').run(p.msgId);
  }
  return jobs;
}

// Ignore damaged records so one bad trace cannot prevent startup.
export function recoverTraces() {
  const traces = q(`SELECT id, body FROM messages WHERE kind='trace'
    AND (body LIKE '%"running"%' OR body LIKE '%"stopping"%')`).all();
  for (const m of traces) {
    let body;
    try { body = JSON.parse(m.body); } catch { continue; }
    if (!['running', 'stopping'].includes(body?.status)) continue;
    body.status = 'interrupted';
    body.interruptedByRestart = true;
    body.steps = Array.isArray(body.steps) ? body.steps.filter(step => step && typeof step === 'object') : [];
    for (const step of body.steps) {
      if (step.state === 'running' || step.state === 'waiting') step.state = 'error';
    }
    q('UPDATE messages SET body=? WHERE id=?').run(JSON.stringify(body), m.id);
  }
}
