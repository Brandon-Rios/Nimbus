// Generated from src/warm.ts by npm run build. Edit the TypeScript source.
export function createWarmPool({ max = 2, idleMs = 90_000, maxAgeMs = 240_000, now = Date.now } = {}) {
    const all = new Map(); // by run number
    const at = (slot) => [...all.values()].find((e) => e.slot === slot && !e.claimed);
    const forget = (e) => { all.delete(e.runId); e.child.off('exit', e.gone); };
    // SIGKILL: asked nicely, Claude Code would first add lines to the chat's saved conversation.
    const drop = (e) => { forget(e); try {
        e.child.kill('SIGKILL');
    }
    catch { } };
    return {
        has: (runId) => all.has(runId),
        size: () => all.size,
        keyOf: (runId) => all.get(runId)?.key ?? null,
        // The one waiting for this chat still fits what is being typed: keep it a little longer.
        touch(slot, hint) {
            const e = at(slot);
            if (!e || e.hint !== hint || now() - e.born > maxAgeMs)
                return false;
            e.used = now();
            return true;
        },
        // Make room for a new one; returns the number the old one of this chat had, to use again.
        replace(slot) {
            const old = at(slot);
            if (old)
                drop(old);
            const idle = [...all.values()].filter((e) => !e.claimed).sort((a, b) => a.used - b.used);
            while (all.size >= max && idle.length)
                drop(idle.shift());
            return old ? old.runId : null;
        },
        full: () => all.size >= max,
        add(slot, runId, hint, key, child) {
            const e = { slot, runId, hint, key, child, born: now(), used: now(), claimed: false, gone: () => { all.delete(runId); } };
            all.set(runId, e);
            child.on('exit', e.gone);
            child.on('error', e.gone);
        },
        // A message was sent in this chat: its task takes the number. Whether the process fits is checked in take().
        claim(slot, ok = () => true) {
            const e = at(slot);
            if (!e)
                return null;
            if (!ok(e.runId)) {
                drop(e);
                return null;
            }
            e.claimed = true;
            e.used = now();
            return e.runId;
        },
        // The task starts now. Null: start normally.
        take(runId, key) {
            const e = all.get(runId);
            if (!e)
                return null;
            if (key === null || e.key !== key || e.child.exitCode !== null || e.child.signalCode !== null || now() - e.born > maxAgeMs + idleMs) {
                drop(e);
                return null;
            }
            forget(e);
            return e.child;
        },
        sweep(stop = false) { for (const e of [...all.values()])
            if (stop || now() - e.used > idleMs)
                drop(e); },
    };
}
