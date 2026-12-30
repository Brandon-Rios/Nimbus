// Generated from src/statesync.ts by npm run build. Edit the TypeScript source.
// Sends an app only what changed in a big JSON answer (the app state, a chat's messages) since the copy it has.
//   const sync = createSync(); sync(since, data) -> { tag, full } | { tag, patch }
// `since` is the tag of the app's copy. The server keeps a fingerprint per part, not the data. The app puts a patch
// on its copy with applySync (public/livesync.ts). Lists whose rows have an id, and plain maps, change row by row.
import { createHash } from 'node:crypto';
const hash = (s) => createHash('sha1').update(s).digest('base64url').slice(0, 12);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => plain(x) && (typeof x.id === 'number' || typeof x.id === 'string'))
    && new Set(v.map((x) => x.id)).size === v.length;
function part(v) {
    const list = isList(v), rows = new Map();
    if (list)
        for (const x of v)
            rows.set(JSON.stringify(x.id), hash(JSON.stringify(x)));
    else if (plain(v))
        for (const [k, x] of Object.entries(v))
            if (x !== undefined)
                rows.set(k, hash(JSON.stringify(x)));
    const kind = list ? 'list' : plain(v) ? 'map' : 'value';
    return { kind, rows, ids: list ? [...rows.keys()].join() : '', hash: hash(kind === 'value' ? JSON.stringify(v) : [...rows].join('|')) };
}
export function createSync(keep = 60) {
    const copies = new Map(); // tag -> fingerprints of that copy
    return (since, data) => {
        const now = new Map();
        for (const [k, v] of Object.entries(data))
            if (v !== undefined)
                now.set(k, part(v));
        const tag = hash([...now].map(([k, p]) => `${k}:${p.kind}:${p.hash}`).sort().join('|'));
        const was = copies.get(since);
        copies.delete(tag);
        copies.set(tag, now);
        if (was) {
            copies.delete(since);
            copies.set(since, was);
        } // still in use: keep it longest
        while (copies.size > keep)
            copies.delete(copies.keys().next().value);
        if (!was)
            return { tag, full: data };
        const patch = {};
        if (since === tag)
            return { tag, patch };
        for (const [k, p] of now) {
            const o = was.get(k);
            if (o?.kind === p.kind && o.hash === p.hash)
                continue;
            if (o?.kind === 'list' && p.kind === 'list') {
                (patch.lists ||= {})[k] = { set: data[k].filter((x) => o.rows.get(JSON.stringify(x.id)) !== p.rows.get(JSON.stringify(x.id))),
                    ...(o.ids === p.ids ? {} : { ids: data[k].map((x) => x.id) }) };
            }
            else if (o?.kind === 'map' && p.kind === 'map') {
                (patch.maps ||= {})[k] = { set: Object.fromEntries([...p.rows].filter(([r, h]) => o.rows.get(r) !== h).map(([r]) => [r, data[k][r]])), del: [...o.rows.keys()].filter((r) => !p.rows.has(r)) };
            }
            else
                (patch.set ||= {})[k] = data[k];
        }
        const gone = [...was.keys()].filter((k) => !now.has(k));
        if (gone.length)
            patch.del = gone;
        return { tag, patch };
    };
}
