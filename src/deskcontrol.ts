// Taking control of a bot's computer. While you have it, the bot's next step waits in the approval check, so you never
// fight over the mouse. Handing it back lets the bot go on, told to look at the screen again first.
// A bot can also ask you to step in, for a password or a code (bin/step-in.mjs); that waits for you the same way.
import crypto from 'node:crypto';

type Hold = { key: string; since: number; beat: number; waiting: Set<number> };
export type Ask = { status: 'waiting' | 'done' | 'declined' | 'expired'; text: string; at: number; note?: string };
type AskRow = { id: number; run_id: number; body: string };
type Deps = {
  running: (bot: number) => number[]; isRunning: (run: number) => boolean; clock: (run: number, tool: string, waiting: boolean) => void; changed: () => void;
  asks: { waiting: () => (AskRow & { author: string })[]; get: (id: number) => (AskRow & { author: string }) | undefined; add: (run: { id: number; bot_id: number; thread: string }, a: Ask) => number; save: (id: number, a: Ask) => void };
  lost?: number; poll?: number;
};
const MAX = 60 * 60_000;
// The page's heartbeat comes every 20 s, but a browser slows a hidden tab to about once a minute.
const LOST = 150_000, POLL = 4 * 60_000; // Node's fetch gives up on an answer after 5 minutes
const BROWSER = /^mcp__(browser|devtools|playwright|chrome)/, LOOK = /(snapshot|screenshot|tabs?|list_pages|wait_for)$/;
const clean = (s: unknown, n = 500) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function createControl(deps: Deps) {
  const holds = new Map<number, Hold>(), back = new Map<number, { note: string; at: number }>(), wake = new Set<() => void>(), asking = new Set<number>();
  const stir = () => { for (const f of [...wake]) f(); };
  // Resolves when something changed, or after ms.
  const change = (ms: number) => new Promise<void>((ok) => { const f = () => { clearTimeout(t); wake.delete(f); ok(); }, t = setTimeout(f, ms); wake.add(f); });

  function take(bot: number) {
    const old = holds.get(bot), now = Date.now(), key = crypto.randomBytes(12).toString('hex');
    holds.set(bot, { key, since: old?.since ?? now, beat: now, waiting: old?.waiting ?? new Set() });
    if (!old) deps.changed();
    return view(bot, key)!;
  }
  // paused: no step of the bot's is running. Before that, it is finishing the one it was on.
  function view(bot: number, key: string) {
    const h = holds.get(bot); if (!h || h.key !== key) return null;
    const runs = deps.running(bot);
    return { key, since: h.since, working: runs.length > 0, paused: runs.every((r) => h.waiting.has(r) || asking.has(r)) };
  }
  const beat = (bot: number, key: string) => { const h = holds.get(bot); if (h?.key === key) h.beat = Date.now(); return view(bot, key); };
  function end(bot: number, note = '') {
    if (!holds.delete(bot)) return;
    for (const run of deps.running(bot)) back.set(run, { note, at: Date.now() });
    for (const a of deps.asks.waiting()) if (Number(a.author) === bot) settle(a.id, 'done', note);
    deps.changed(); stir();
  }
  function release(bot: number, key: string, note = '') { if (holds.get(bot)?.key !== key) return false; end(bot, clean(note)); return true; }

  // Before a step runs. 'again': still yours after a while; the caller drops the connection and the bot's hook asks again.
  async function before(run: { id: number; bot_id: number }, tool: string, gone: () => boolean): Promise<'go' | 'again' | { deny: string }> {
    const until = Date.now() + (deps.poll ?? POLL); let h = holds.get(run.bot_id);
    if (h) {
      h.waiting.add(run.id); deps.clock(run.id, tool, true);
      try {
        while ((h = holds.get(run.bot_id))) {
          h.waiting.add(run.id);
          if (gone() || !deps.isRunning(run.id) || Date.now() >= until) return 'again';
          await change(Math.min(5000, Math.max(1, until - Date.now())));
        }
      } finally { holds.get(run.bot_id)?.waiting.delete(run.id); deps.clock(run.id, tool, false); }
    }
    const b = back.get(run.id); if (!b || !BROWSER.test(tool)) return 'go';
    back.delete(run.id);
    if (LOOK.test(tool) && !b.note) return 'go'; // it is looking already
    return { deny: `Nothing went wrong. The user took control of your computer for a moment and has handed it back.${b.note ? ` They say: "${b.note}"` : ''} The page may have changed, so take a new snapshot before you go on.` };
  }

  // ---------- the bot asks you to step in ----------
  const read = (r?: AskRow): Ask | null => { try { return r ? JSON.parse(r.body) as Ask : null; } catch { return null; } };
  function settle(id: number, status: Ask['status'], note = '') {
    const r = deps.asks.get(id), a = read(r); if (!r || a?.status !== 'waiting') return false;
    deps.asks.save(id, { ...a, status, ...(clean(note) ? { note: clean(note) } : {}) }); stir(); return true;
  }
  function ask(run: { id: number; bot_id: number; thread: string }, text: string) {
    const have = deps.asks.waiting().find((r) => r.run_id === run.id); // asked twice: the first card still stands
    return have ? have.id : deps.asks.add(run, { status: 'waiting', text: clean(text), at: Date.now() });
  }
  async function answer(id: number, run: number, gone: () => boolean) {
    const until = Date.now() + (deps.poll ?? POLL); deps.clock(run, 'Bash', true); asking.add(run);
    try {
      for (;;) {
        const a = read(deps.asks.get(id)); if (!a) return { status: 'expired' };
        if (a.status === 'done') back.delete(run); // it hears about it here
        if (a.status !== 'waiting' || gone() || Date.now() >= until) return { status: a.status, note: a.note || '' };
        await change(Math.min(5000, Math.max(1, until - Date.now())));
      }
    } finally { asking.delete(run); deps.clock(run, 'Bash', false); }
  }
  // Someone who closed the page, or forgot: the bot goes on by itself. A finished task needs nobody any more.
  function tidy(now = Date.now()) {
    for (const [bot, h] of holds) if (now - h.beat > (deps.lost ?? LOST) || now - h.since > MAX) end(bot);
    for (const r of deps.asks.waiting()) if (!deps.isRunning(r.run_id) || now - (read(r)?.at || 0) > MAX) settle(r.id, 'expired');
    for (const run of back.keys()) if (!deps.isRunning(run)) back.delete(run);
  }
  return { take, beat, release, before, ask, answer, settle, tidy, has: (bot: number) => holds.has(bot) };
}
