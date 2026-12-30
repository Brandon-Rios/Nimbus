// Generated from src/public/livesync.ts by npm run build. Edit the TypeScript source.
export function applySync(old, p) {
    const out = { ...old, ...(p.set || {}) };
    for (const k of p.del || [])
        delete out[k];
    for (const [k, m] of Object.entries(p.maps || {})) {
        out[k] = { ...old[k], ...m.set };
        for (const r of m.del)
            delete out[k][r];
    }
    for (const [k, l] of Object.entries(p.lists || {})) {
        const rows = new Map(old[k].map((x) => [x.id, x]));
        for (const x of l.set)
            rows.set(x.id, x);
        out[k] = (l.ids || old[k].map((x) => x.id)).map((id) => rows.get(id)).filter(Boolean);
    }
    return out;
}
// The step card after a patch; 'old' when it is already newer, null when a patch in between was missed.
export function applyTrace(body, p) {
    let b;
    try {
        b = JSON.parse(body);
    }
    catch {
        return null;
    }
    const v = Number(b.v) || 0;
    if (v >= p.v)
        return 'old';
    if (v !== p.base)
        return null;
    Object.assign(b, p.set || {});
    for (const k of p.del || [])
        delete b[k];
    const steps = Array.isArray(b.steps) ? b.steps : [];
    for (const [i, s] of p.steps || [])
        steps[i] = s;
    if (steps.length !== p.n)
        return null;
    b.steps = steps;
    b.v = p.v;
    return JSON.stringify(b);
}
// Replies being written in the open chat, by run. False when a piece doesn't fit what is here (the start was missed).
export function applyLive(all, e) {
    if (e.end || (!e.at && !e.text)) {
        all.delete(e.run);
        return true;
    }
    const had = all.get(e.run)?.text || '';
    if (e.at > had.length)
        return false;
    all.set(e.run, { run: e.run, bot: e.bot, thread: e.thread, text: had.slice(0, e.at) + e.text });
    return true;
}
// Unfinished Markdown: an open code block is closed so the rest of the chat doesn't turn into code.
export function closeOpen(text) {
    return ((text.match(/^\s*```/gm) || []).length % 2 ? text + '\n```' : text);
}
