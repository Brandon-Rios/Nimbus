// A bot's step card is one JSON message that changes with every step. Sending all of it each time made a 100-step
// task send its first step 100 times, so the app gets what changed instead (applied by public/livesync.ts).
// `v` in the card counts its versions: a patch fits a card at `base`, and an app that missed one asks for the whole card.
export interface TracePatch { id: number; thread: string; base: number; v: number; set?: Record<string, unknown>; del?: string[]; steps?: [number, unknown][]; n: number }

export function createTracePatcher() {
  const sent = new Map<number, { v: number; top: Map<string, string>; steps: string[] }>();
  // body: the card's saved JSON text. Returns null when there is nothing to compare with yet (send the whole card).
  return (id: number, thread: string, body: string): TracePatch | null => {
    let b: any; try { b = JSON.parse(body); } catch { sent.delete(id); return null; }
    const steps = (Array.isArray(b.steps) ? b.steps : []).map((s: unknown) => JSON.stringify(s));
    const top = new Map<string, string>(Object.entries(b).filter(([k]) => k !== 'steps' && k !== 'v').map(([k, x]) => [k, JSON.stringify(x)]));
    const was = sent.get(id), v = Number(b.v) || 0;
    if (b.status === 'running' || b.status === 'stopping') sent.set(id, { v, top, steps }); else sent.delete(id);
    if (!was || steps.length < was.steps.length) return null;
    const set: Record<string, unknown> = {}; for (const [k, s] of top) if (was.top.get(k) !== s) set[k] = b[k];
    const del = [...was.top.keys()].filter((k) => !top.has(k));
    const changed: [number, unknown][] = []; steps.forEach((s: string, i: number) => { if (was.steps[i] !== s) changed.push([i, b.steps[i]]); });
    return { id, thread, base: was.v, v, n: steps.length, ...(Object.keys(set).length ? { set } : {}), ...(del.length ? { del } : {}), ...(changed.length ? { steps: changed } : {}) };
  };
}
