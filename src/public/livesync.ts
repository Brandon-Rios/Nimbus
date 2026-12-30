// The app's half of sending only what changed: puts the server's patches on the copies it has (statesync.ts, tracepatch.ts)
// and keeps the replies being written. No page code here, so tests can run it.
import type { SyncPatch } from '../statesync.js';
import type { TracePatch } from '../tracepatch.js';
import type { LiveEvent } from '../livereply.js';

type Obj = Record<string, any>;
export function applySync(old: Obj, p: SyncPatch): Obj {
  const out: Obj = { ...old, ...(p.set || {}) };
  for (const k of p.del || []) delete out[k];
  for (const [k, m] of Object.entries(p.maps || {})) { out[k] = { ...old[k], ...m.set }; for (const r of m.del) delete out[k][r]; }
  for (const [k, l] of Object.entries(p.lists || {})) {
    const rows = new Map<string | number, Obj>((old[k] as Obj[]).map((x) => [x.id, x]));
    for (const x of l.set) rows.set(x.id, x);
    out[k] = (l.ids || (old[k] as Obj[]).map((x) => x.id)).map((id) => rows.get(id)).filter(Boolean);
  }
  return out;
}

// The step card after a patch; 'old' when it is already newer, null when a patch in between was missed.
export function applyTrace(body: string, p: TracePatch): string | 'old' | null {
  let b: Obj; try { b = JSON.parse(body); } catch { return null; }
  const v = Number(b.v) || 0;
  if (v >= p.v) return 'old';
  if (v !== p.base) return null;
  Object.assign(b, p.set || {});
  for (const k of p.del || []) delete b[k];
  const steps: unknown[] = Array.isArray(b.steps) ? b.steps : [];
  for (const [i, s] of p.steps || []) steps[i] = s;
  if (steps.length !== p.n) return null;
  b.steps = steps; b.v = p.v;
  return JSON.stringify(b);
}

export interface Live { run: number; bot: number; thread: string; text: string }
// Replies being written in the open chat, by run. False when a piece doesn't fit what is here (the start was missed).
export function applyLive(all: Map<number, Live>, e: LiveEvent): boolean {
  if (e.end || (!e.at && !e.text)) { all.delete(e.run); return true; }
  const had = all.get(e.run)?.text || '';
  if (e.at > had.length) return false;
  all.set(e.run, { run: e.run, bot: e.bot, thread: e.thread, text: had.slice(0, e.at) + e.text });
  return true;
}
// Unfinished Markdown: an open code block is closed so the rest of the chat doesn't turn into code.
export function closeOpen(text: string): string {
  return ((text.match(/^\s*```/gm) || []).length % 2 ? text + '\n```' : text);
}
