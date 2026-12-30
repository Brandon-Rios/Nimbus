// Generated from src/tracepatch.ts by npm run build. Edit the TypeScript source.
export function createTracePatcher() {
    const sent = new Map();
    // body: the card's saved JSON text. Returns null when there is nothing to compare with yet (send the whole card).
    return (id, thread, body) => {
        let b;
        try {
            b = JSON.parse(body);
        }
        catch {
            sent.delete(id);
            return null;
        }
        const steps = (Array.isArray(b.steps) ? b.steps : []).map((s) => JSON.stringify(s));
        const top = new Map(Object.entries(b).filter(([k]) => k !== 'steps' && k !== 'v').map(([k, x]) => [k, JSON.stringify(x)]));
        const was = sent.get(id), v = Number(b.v) || 0;
        if (b.status === 'running' || b.status === 'stopping')
            sent.set(id, { v, top, steps });
        else
            sent.delete(id);
        if (!was || steps.length < was.steps.length)
            return null;
        const set = {};
        for (const [k, s] of top)
            if (was.top.get(k) !== s)
                set[k] = b[k];
        const del = [...was.top.keys()].filter((k) => !top.has(k));
        const changed = [];
        steps.forEach((s, i) => { if (was.steps[i] !== s)
            changed.push([i, b.steps[i]]); });
        return { id, thread, base: was.v, v, n: steps.length, ...(Object.keys(set).length ? { set } : {}), ...(del.length ? { del } : {}), ...(changed.length ? { steps: changed } : {}) };
    };
}
