// Generated from src/events.ts by npm run build. Edit the TypeScript source.
import { randomBytes } from 'node:crypto';
const clients = new Set();
const watching = new Map(); // app id -> the chat it shows
const epoch = randomBytes(4).toString('hex'); // numbers from before a restart mean nothing now
let seq = 0, keptSize = 0;
const kept = [];
export const LIMITS = { events: 3000, chars: 4_000_000, age: 10 * 60_000, replay: 1_000_000, stuck: 16_000_000 };
const frame = (type, data) => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
function write(c, text) {
    // A tab that stopped reading would pile up in memory: drop it, and it catches up when it reconnects.
    if (c.res.writableLength > LIMITS.stuck) {
        clients.delete(c);
        c.res.destroy();
        return;
    }
    c.res.write(text);
}
const sees = (id, thread) => !thread || watching.get(id)?.thread === thread;
function toApps(type, data, thread) {
    const e = { seq: ++seq, at: Date.now(), thread, line: `id: ${epoch}-${seq}\n` + frame(type, data) };
    kept.push(e);
    keptSize += e.line.length;
    while (kept.length && (kept.length > LIMITS.events || keptSize > LIMITS.chars || e.at - kept[0].at > LIMITS.age))
        keptSize -= kept.shift().line.length;
    for (const c of clients)
        if (c.id && sees(c.id, thread))
            write(c, e.line);
}
function toOthers(type, data) {
    let line = '';
    for (const c of clients)
        if (!c.id)
            write(c, line ||= frame(type, data()));
}
export function broadcast(type, data) {
    // A changed message matters only where its chat is open.
    toApps(type, data, type === 'message_update' ? data?.thread ?? null : null);
    toOthers(type, () => data);
}
// A bot's step card changed: a patch for the app, the whole message for everything else.
export function broadcastPatch(patch, whole) {
    toApps('trace_patch', patch, patch.thread);
    toOthers('message_update', whole);
}
// Passing text (a reply being written): only for those looking at the chat now, and never replayed.
export function toViewers(type, data, thread) {
    let line = '';
    for (const c of clients)
        if (c.id && sees(c.id, thread))
            write(c, line ||= frame(type, data));
}
export const appId = (v) => (/^[\w-]{6,40}$/.test(String(v || '')) ? String(v) : null);
// The chat an app shows. Called before that chat's messages are read, so nothing falls in between.
export function watch(id, thread) {
    watching.delete(id);
    watching.set(id, { thread, at: Date.now() });
    if (watching.size > 500)
        watching.delete(watching.keys().next().value);
}
export function addClient(res, { id = null, thread = '', last = '' } = {}) {
    const c = { res, id };
    if (id) {
        if (thread && !watching.has(id))
            watch(id, thread);
        const [ep, n] = last.split('-'), from = Number(n);
        let missed = null;
        // Everything after `from` must still be here.
        if (ep === epoch && from <= seq && (from === seq || (kept.length > 0 && kept[0].seq <= from + 1))) {
            missed = kept.filter((e) => e.seq > from && sees(id, e.thread));
            if (missed.reduce((s, e) => s + e.line.length, 0) > LIMITS.replay)
                missed = null;
        }
        // A second drop in the middle of this carries on from the last event that did arrive.
        res.write(`id: ${missed ? last : `${epoch}-${seq}`}\n` + frame('sync', { resumed: !!missed, missed: missed?.length || 0 }));
        for (const e of missed || [])
            res.write(e.line);
        res.write(`id: ${epoch}-${seq}\n\n`);
    }
    clients.add(c);
    res.on('close', () => clients.delete(c));
    return id ? { thread: watching.get(id)?.thread || '', send: (type, data) => write(c, frame(type, data)) } : null;
}
// The ping also moves an app's number on past events for chats it isn't showing.
setInterval(() => { for (const c of clients)
    write(c, c.id ? `id: ${epoch}-${seq}\n\n` : ': ping\n\n'); }, 25000).unref();
