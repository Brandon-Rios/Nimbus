// Runs one shell command in its own process group, so stopping it (or its time limit) also stops everything it started.
import { spawn } from 'node:child_process';
import { redact } from './redact.js';

export interface CommandResult { code: number; out: string; secs: number; timedOut: boolean }
export interface Command { done: Promise<CommandResult>; stop: () => void; output: () => string }

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
export function runCommand(cmd: string, { cwd, env, timeout, max = 200_000 }: { cwd: string; env: NodeJS.ProcessEnv; timeout: number; max?: number }): Command {
  const started = Date.now();
  let buf = '', timedOut = false, over = false;
  const output = () => redact(buf.replace(ANSI, ''));
  const p = spawn('bash', ['-lc', cmd], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  // Once the group is gone its id could belong to someone else, so it is never signalled after the end.
  const stop = () => { if (!over && p.pid) try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } };
  p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
  const add = (d: string) => { buf += d; if (buf.length > max * 1.5) buf = buf.slice(-max); };
  p.stdout.on('data', add); p.stderr.on('data', add);
  const done = new Promise<CommandResult>((resolve) => {
    let grace: NodeJS.Timeout | undefined;
    const limit = setTimeout(() => { timedOut = true; stop(); }, timeout);
    const end = (code: number, note = '') => {
      if (over) return;
      over = true; clearTimeout(limit); clearTimeout(grace);
      if (timedOut) note = `Stopped after ${Math.round(timeout / 1000)} seconds, its time limit.`;
      if (note) buf += (buf && !buf.endsWith('\n') ? '\n' : '') + note;
      resolve({ code, out: output().slice(-max), secs: Math.round((Date.now() - started) / 1000), timedOut });
    };
    p.on('close', (code) => end(timedOut ? -1 : code ?? -1));
    p.on('error', (e) => end(-1, e.message));
    // Something the command left in the background can hold its output open forever: give it a moment, then end it.
    p.on('exit', (code) => { grace = setTimeout(() => { stop(); p.stdout.destroy(); p.stderr.destroy(); end(timedOut ? -1 : code ?? -1); }, 2000); });
  });
  return { done, stop, output };
}
