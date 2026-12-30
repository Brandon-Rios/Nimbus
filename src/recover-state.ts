import type { StatementSync } from 'node:sqlite';
import type { QueuedMessage } from '../types/domain.js';

type Query = (sql: string) => StatementSync;
type Recorder = (id: number, type: string, data: {status:string; reason:string}) => void;

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object';
}
function isQueueEntry(value: unknown): value is QueuedMessage {
  return isObject(value) && Number.isSafeInteger(value.msgId) && Number.isSafeInteger(value.botId)
    && typeof value.thread === 'string' && typeof value.text === 'string' && typeof value.suffix === 'string';
}

export function recoverQueue(q: Query, record: Recorder): {runId:number; entry:QueuedMessage}[] {
  const jobs = [];
  // Chat messages that were waiting their turn go back in the queue, in order; everything else was cut off.
  const unfinished = q(`SELECT id, bot_id, thread, status, queue_json FROM runs
    WHERE status IN ('running','queued') ORDER BY id`).all();
  q('UPDATE messages SET queued=0 WHERE queued=1').run();
  for (const r of unfinished) {
    let p: unknown;
    if (r.status === 'queued' && typeof r.queue_json === 'string') {
      try { p = JSON.parse(r.queue_json); } catch { /* Interrupt this entry and continue recovery. */ }
    }
    if (!isQueueEntry(p) || p.botId !== r.bot_id || p.thread !== r.thread
        || !q('SELECT 1 FROM messages WHERE id=? AND thread=?').get(p.msgId, r.thread)
        || !q('SELECT 1 FROM bots WHERE id=?').get(r.bot_id)) {
      const reason = r.status === 'queued' && r.queue_json != null
        ? 'interrupted (invalid saved queue entry)' : 'interrupted (Nimbus restarted)';
      q("UPDATE runs SET status='interrupted', ended_at=unixepoch(), fail_reason=? WHERE id=?").run(reason, r.id);
      record(Number(r.id), 'run_end', { status: 'interrupted', reason });
      continue;
    }
    jobs.push({ runId: Number(r.id), entry: p });
    q('UPDATE messages SET queued=1 WHERE id=?').run(p.msgId);
  }
  return jobs;
}

// Ignore damaged records so one bad trace cannot prevent startup.
// after(runId): what happens to that task next, shown on its card (see resume.ts).
export function recoverTraces(q: Query, after: (runId: number) => Record<string, unknown> = () => ({})) {
  const traces = q(`SELECT id, run_id, body FROM messages WHERE kind='trace'
    AND (body LIKE '%"running"%' OR body LIKE '%"stopping"%')`).all();
  for (const m of traces) {
    if (typeof m.body !== "string") continue;
    let body: unknown;
    try { body = JSON.parse(m.body); } catch { continue; }
    if (!isObject(body) || (body.status !== 'running' && body.status !== 'stopping')) continue;
    body.status = 'interrupted';
    body.interruptedByRestart = true;
    Object.assign(body, after(Number(m.run_id)));
    const steps = Array.isArray(body.steps) ? body.steps.filter(isObject) : [];
    body.steps = steps;
    for (const step of steps) {
      if (step.state === 'running' || step.state === 'waiting') { step.cutOff = step.state; step.state = 'error'; }
    }
    q('UPDATE messages SET body=? WHERE id=?').run(JSON.stringify(body), m.id);
  }
}
