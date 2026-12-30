// Early start: Claude Code is started while you type, so it is ready when you press Send (runner.ts warmUp).
// A process here has been given no message, so it does nothing but wait. It already has the number of the task it is
// for, but that task doesn't exist until you send, so its token opens nothing until then. It is used only when the
// command, environment and files it read are exactly what a normal start would use now; otherwise it is killed.
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

type Child = Pick<ChildProcessWithoutNullStreams, 'kill' | 'exitCode' | 'signalCode' | 'on' | 'off'>;
interface Entry<C> { slot: string; runId: number; hint: string; key: string; child: C; born: number; used: number; claimed: boolean; gone: () => void }

export function createWarmPool<C extends Child>({ max = 2, idleMs = 90_000, maxAgeMs = 240_000, now = Date.now }: { max?: number; idleMs?: number; maxAgeMs?: number; now?: () => number } = {}) {
  const all = new Map<number, Entry<C>>(); // by run number
  const at = (slot: string) => [...all.values()].find((e) => e.slot === slot && !e.claimed);
  const forget = (e: Entry<C>) => { all.delete(e.runId); e.child.off('exit', e.gone); };
  // SIGKILL: asked nicely, Claude Code would first add lines to the chat's saved conversation.
  const drop = (e: Entry<C>) => { forget(e); try { e.child.kill('SIGKILL'); } catch {} };
  return {
    has: (runId: number) => all.has(runId),
    size: () => all.size,
    keyOf: (runId: number) => all.get(runId)?.key ?? null,
    // The one waiting for this chat still fits what is being typed: keep it a little longer.
    touch(slot: string, hint: string) {
      const e = at(slot); if (!e || e.hint !== hint || now() - e.born > maxAgeMs) return false;
      e.used = now(); return true;
    },
    // Make room for a new one; returns the number the old one of this chat had, to use again.
    replace(slot: string): number | null {
      const old = at(slot); if (old) drop(old);
      const idle = [...all.values()].filter((e) => !e.claimed).sort((a, b) => a.used - b.used);
      while (all.size >= max && idle.length) drop(idle.shift()!);
      return old ? old.runId : null;
    },
    full: () => all.size >= max,
    add(slot: string, runId: number, hint: string, key: string, child: C) {
      const e: Entry<C> = { slot, runId, hint, key, child, born: now(), used: now(), claimed: false, gone: () => { all.delete(runId); } };
      all.set(runId, e); child.on('exit', e.gone); child.on('error', e.gone);
    },
    // A message was sent in this chat: its task takes the number. Whether the process fits is checked in take().
    claim(slot: string, ok: (runId: number) => boolean = () => true): number | null {
      const e = at(slot); if (!e) return null;
      if (!ok(e.runId)) { drop(e); return null; }
      e.claimed = true; e.used = now(); return e.runId;
    },
    // The task starts now. Null: start normally.
    take(runId: number, key: string | null): C | null {
      const e = all.get(runId); if (!e) return null;
      if (key === null || e.key !== key || e.child.exitCode !== null || e.child.signalCode !== null || now() - e.born > maxAgeMs + idleMs) { drop(e); return null; }
      forget(e); return e.child;
    },
    sweep(stop = false) { for (const e of [...all.values()]) if (stop || now() - e.used > idleMs) drop(e); },
  };
}
