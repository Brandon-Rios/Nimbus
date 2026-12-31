// Tells the open apps when a bot starts looking at or using your PC, and when it has stopped, so you can hear and see it.
// One command follows another, so it counts as stopped only after a quiet moment.
import { broadcast } from './events.js';

type Kind = 'look' | 'use';
interface Use { run: number; bot: number; thread: string; kind: Kind; busy: number; timer: ReturnType<typeof setTimeout> | null }
const QUIET_MS = Number(process.env.NIMBUS_PC_QUIET_MS) || 8000;
const uses = new Map<number, Use>(); // run -> what it does on the PC
const LOOKS = new Set(['screenshot']), USES = new Set(['click', 'move', 'type', 'key', 'scroll', 'open', 'run']);
export const kindOf = (cmd: string): Kind | null => (LOOKS.has(cmd) ? 'look' : USES.has(cmd) ? 'use' : null); // reading or saving a file is neither

const tell = (u: Use, on: boolean) => broadcast('pc_use', { bot: u.bot, thread: u.thread, run: u.run, kind: u.kind, on });
// Call at the start of a command; call what it returns when the command is over.
export function usingPc(run: { id: number; bot_id: number; thread: string }, kind: Kind | null): () => void {
  if (!kind) return () => {};
  let u = uses.get(run.id);
  if (!u) { uses.set(run.id, u = { run: run.id, bot: run.bot_id, thread: run.thread, kind, busy: 0, timer: null }); tell(u, true); }
  else if (kind === 'use' && u.kind === 'look') { u.kind = 'use'; tell(u, true); } // looked first, now takes the mouse
  if (u.timer) clearTimeout(u.timer); u.timer = null; u.busy++;
  const mine = u; let over = false;
  return () => {
    if (over) return; over = true;
    if (--mine.busy > 0 || uses.get(mine.run) !== mine) return;
    mine.timer = setTimeout(() => pcDone(mine.run), QUIET_MS); mine.timer.unref?.();
  };
}
export function pcDone(run: number) { const u = uses.get(run); if (!u) return; uses.delete(run); if (u.timer) clearTimeout(u.timer); tell(u, false); }
