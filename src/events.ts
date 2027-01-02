// Pushes live updates to every open Nimbus (server-sent events).
//
// Two kinds of listener:
//  - The app connects as /api/events?c=<its id>. It gets only the open chat's step and reply updates, as small
//    patches, and every event is numbered. After a dropped connection the browser sends the last number it saw and
//    gets what it missed (`sync {resumed:true}`), or is told to load again when that is too long ago (`resumed:false`).
//    Its floating windows share that connection (browsers allow about six per server): each asks as <its id>.<window>,
//    and the connection carries every chat any of them shows.
//  - Anything else (the phone app's notifier, the terminal client) gets whole messages for every chat, as before.
import type { ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';

interface Client { res: ServerResponse; id: string | null }
interface Kept { seq: number; at: number; thread: string | null; line: string }

const clients = new Set<Client>();
const watching = new Map<string, Map<string, string>>(); // app id -> window ('' for the page itself) -> the chat it shows
const WINDOWS = 24; // per page
const epoch = randomBytes(4).toString('hex'); // numbers from before a restart mean nothing now
let seq = 0, keptSize = 0;
const kept: Kept[] = [];
export const LIMITS = { events: 3000, chars: 4_000_000, age: 10 * 60_000, replay: 1_000_000, stuck: 16_000_000 };

const frame = (type: string, data: unknown) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
function write(c: Client, text: string) {
  // A tab that stopped reading would pile up in memory: drop it, and it catches up when it reconnects.
  if (c.res.writableLength > LIMITS.stuck) { clients.delete(c); c.res.destroy(); return; }
  c.res.write(text);
}
const split = (id: string) => { const i = id.indexOf('.'); return i < 0 ? [id, ''] : [id.slice(0, i), id.slice(i + 1)]; };
const chats = (id: string) => [...new Set(watching.get(id)?.values() || [])];
const sees = (id: string, thread: string | null) => !thread || chats(id).includes(thread);

function toApps(type: string, data: unknown, thread: string | null) {
  const e: Kept = { seq: ++seq, at: Date.now(), thread, line: `id: ${epoch}-${seq}\n` + frame(type, data) };
  kept.push(e); keptSize += e.line.length;
  while (kept.length && (kept.length > LIMITS.events || keptSize > LIMITS.chars || e.at - kept[0].at > LIMITS.age)) keptSize -= kept.shift()!.line.length;
  for (const c of clients) if (c.id && sees(c.id, thread)) write(c, e.line);
}
function toOthers(type: string, data: () => unknown) {
  let line = '';
  for (const c of clients) if (!c.id) write(c, line ||= frame(type, data()));
}

export function broadcast(type: string, data: any) {
  // A changed message matters only where its chat is open.
  toApps(type, data, type === 'message_update' ? data?.thread ?? null : null);
  toOthers(type, () => data);
}
// A bot's step card changed: a patch for the app, the whole message for everything else.
export function broadcastPatch(patch: { thread: string }, whole: () => unknown) {
  toApps('trace_patch', patch, patch.thread);
  toOthers('message_update', whole);
}
// Passing text (a reply being written): only for those looking at the chat now, and never replayed.
export function toViewers(type: string, data: unknown, thread: string) {
  let line = '';
  for (const c of clients) if (c.id && sees(c.id, thread)) write(c, line ||= frame(type, data));
}

export const appId = (v: unknown) => (/^[\w-]{6,40}(\.[\w-]{1,24})?$/.test(String(v || '')) ? String(v) : null);
// The chat an app shows. Called before that chat's messages are read, so nothing falls in between.
export function watch(id: string, thread: string) {
  const [app, win] = split(id), mine = watching.get(app) || new Map<string, string>();
  watching.delete(app); watching.set(app, mine);
  mine.delete(win); mine.set(win, thread);
  if (mine.size > WINDOWS) mine.delete([...mine.keys()].find((k) => k)!);
  if (watching.size > 500) watching.delete(watching.keys().next().value!);
}

// A window closed: its chat no longer comes along.
export function unwatch(id: string) { const [app, win] = split(id); if (win) watching.get(app)?.delete(win); }

export function addClient(res: ServerResponse, { id = null, thread = '', last = '' }: { id?: string | null; thread?: string; last?: string } = {}) {
  if (id) id = split(id)[0];
  const c: Client = { res, id };
  if (id) {
    if (thread && !watching.get(id)?.has('')) watch(id, thread);
    const [ep, n] = last.split('-'), from = Number(n);
    let missed: Kept[] | null = null;
    // Everything after `from` must still be here.
    if (ep === epoch && from <= seq && (from === seq || (kept.length > 0 && kept[0].seq <= from + 1))) {
      missed = kept.filter((e) => e.seq > from && sees(id, e.thread));
      if (missed.reduce((s, e) => s + e.line.length, 0) > LIMITS.replay) missed = null;
    }
    // A second drop in the middle of this carries on from the last event that did arrive.
    res.write(`id: ${missed ? last : `${epoch}-${seq}`}\n` + frame('sync', { resumed: !!missed, missed: missed?.length || 0 }));
    for (const e of missed || []) res.write(e.line);
    res.write(`id: ${epoch}-${seq}\n\n`);
  }
  clients.add(c);
  res.on('close', () => clients.delete(c));
  return id ? { threads: chats(id), send: (type: string, data: unknown) => write(c, frame(type, data)) } : null;
}

// The ping also moves an app's number on past events for chats it isn't showing.
setInterval(() => { for (const c of clients) write(c, c.id ? `id: ${epoch}-${seq}\n\n` : ': ping\n\n'); }, 25000).unref();
