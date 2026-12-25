// Files at an exact moment: git and process helpers, one-at-a-time access to a work folder, snapshots of it, and
// disposable copies of a saved revision. A revision is the tree of a snapshot, so the same files always give the same one.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

export interface Snapshot { commit: string; tree: string }
const err = (msg: string, status = 400) => Object.assign(new Error(msg), { status });

// ---------- processes ----------
export function run(cmd: string, args: string[], { cwd, env, input, timeout = 120_000, max = 16 << 20 }: { cwd: string; env?: NodeJS.ProcessEnv; input?: string | Buffer; timeout?: number; max?: number }) {
  return new Promise<{ code: number; out: string; errText: string }>((resolve) => {
    const p = spawn(cmd, args, { cwd, env: env || process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', errText = '';
    p.stdout.on('data', (d) => { if (out.length < max) out += d; });
    p.stderr.on('data', (d) => { if (errText.length < 200_000) errText += d; });
    const t = setTimeout(() => p.kill('SIGKILL'), timeout);
    p.on('close', (code) => { clearTimeout(t); resolve({ code: code ?? -1, out, errText }); });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out, errText: e.message }); });
    p.stdin.on('error', () => {});
    p.stdin.end(input ?? '');
  });
}
export async function git(cwd: string, args: string[], o: { env?: NodeJS.ProcessEnv; input?: string | Buffer; timeout?: number } = {}) {
  const r = await run('git', ['-c', 'core.quotepath=off', ...args], { cwd, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...o.env }, input: o.input, timeout: o.timeout });
  if (r.code !== 0) throw err(`git ${args[0]}: ${(r.errText || r.out).trim().split('\n').slice(-3).join(' ')}`, 500);
  return r.out;
}
export const tryGit = (cwd: string, args: string[], o = {}) => git(cwd, args, o).catch(() => '');

// One change at a time per work folder: undo, restore and checks never interleave.
const locks = new Map<string, Promise<unknown>>();
export function serial<T>(cwd: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(cwd);
  const next = (locks.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  locks.set(key, next);
  next.finally(() => { if (locks.get(key) === next) locks.delete(key); }).catch(() => {});
  return next;
}

// ---------- revisions ----------
// A commit of every file (tracked and new, minus ignored) built with a throwaway index, so the user's own index,
// staged edits and branch are untouched.
export async function snapshot(cwd: string): Promise<Snapshot> {
  const idx = path.join(os.tmpdir(), `nimbus-idx-${process.pid}-${crypto.randomBytes(6).toString('hex')}`);
  try {
    const env = { GIT_INDEX_FILE: idx };
    const head = (await tryGit(cwd, ['rev-parse', '--verify', '-q', 'HEAD'])).trim();
    if (head) await git(cwd, ['read-tree', 'HEAD'], { env });
    await git(cwd, ['add', '-A'], { env, timeout: 180_000 });
    const tree = (await git(cwd, ['write-tree'], { env })).trim();
    const commit = (await git(cwd, ['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', 'nimbus snapshot'], { env: identity })).trim();
    return { commit, tree };
  } finally { fs.rmSync(idx, { force: true }); }
}
export const identity = { GIT_AUTHOR_NAME: 'Nimbus', GIT_AUTHOR_EMAIL: 'nimbus@localhost', GIT_COMMITTER_NAME: 'Nimbus', GIT_COMMITTER_EMAIL: 'nimbus@localhost' };
export const treeOf = async (cwd: string, commit: string) => (await git(cwd, ['rev-parse', commit + '^{tree}'])).trim();

// A disposable worktree at a commit, removed afterwards whatever happens. Dependency folders the project ignores
// (node_modules, .venv…) are linked in read-only use so tests can run there.
export async function withWorktree<T>(cwd: string, commit: string, fn: (dir: string) => Promise<T>, { linkDeps = false } = {}): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-wt-'));
  fs.rmdirSync(dir);
  await git(cwd, ['worktree', 'add', '--detach', '-f', dir, commit], { timeout: 180_000 });
  try {
    if (linkDeps) for (const d of ['node_modules', '.venv', 'venv', 'vendor']) {
      const src = path.join(cwd, d);
      if (fs.existsSync(src) && !fs.existsSync(path.join(dir, d))) try { fs.symlinkSync(src, path.join(dir, d)); } catch { /* best effort */ }
    }
    return await fn(dir);
  } finally {
    await tryGit(cwd, ['worktree', 'remove', '--force', dir]);
    fs.rmSync(dir, { recursive: true, force: true });
    await tryGit(cwd, ['worktree', 'prune']);
  }
}
