// Nimbus Code, phases 3–5: compare and combine solutions, several agents as a team, decisions and editions.
// Everything here works on git objects in disposable worktrees: the user's working folder is never touched, and
// a result (a pass, a merge, an edition) always comes from commands run on exactly the files it describes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import type { DatabaseSync } from 'node:sqlite';
import { initChecks, lookup, request, settled, withdraw, type CheckRequest, type CheckResult } from './checks.js';
import { migrate } from './codetask.js';
import { git, run, withWorktree, treeOf } from './revisions.js';

type Row = Record<string, unknown>;
const err = (msg: string, status = 400) => Object.assign(new Error(msg), { status });
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
let D: DatabaseSync | null = null;
const q = (sql: string) => { if (!D) throw new Error('codeteam: database not set'); return D.prepare(sql); };

export function initTeam(db: DatabaseSync) {
  D = db;
  initChecks(db);
  migrate(db, 'codeteam', [
    `CREATE TABLE IF NOT EXISTS code_compares (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, data TEXT NOT NULL, at INTEGER DEFAULT (unixepoch()));
     CREATE TABLE IF NOT EXISTS code_team (task INTEGER PRIMARY KEY, mission INTEGER, depends TEXT DEFAULT '[]', paths TEXT DEFAULT '[]', cmds TEXT DEFAULT '[]', budget REAL, local_only INTEGER DEFAULT 0);
     CREATE TABLE IF NOT EXISTS code_decisions (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER, text TEXT NOT NULL, why TEXT DEFAULT '', files TEXT DEFAULT '[]', rev TEXT, checks TEXT DEFAULT '[]', at INTEGER DEFAULT (unixepoch()));
     CREATE TABLE IF NOT EXISTS code_corrections (id INTEGER PRIMARY KEY AUTOINCREMENT, task INTEGER, note TEXT NOT NULL, at INTEGER DEFAULT (unixepoch()));
     CREATE TABLE IF NOT EXISTS code_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'suggested', at INTEGER DEFAULT (unixepoch()));
     CREATE TABLE IF NOT EXISTS code_editions (name TEXT PRIMARY KEY, config TEXT NOT NULL, last TEXT);`,
  ]);
  // Compares and combines don't resume: say they were cut off instead of showing them as running forever.
  q("UPDATE code_compares SET state='interrupted' WHERE state='running'").run();
}

// ---------- checks for a compare or combine ----------
// Cancelling one withdraws its checks (see checks.js); whatever finished stays as evidence.
const active = new Map<number, { ids: number[]; cancelled: boolean }>();
export function cancel(id: number) {
  const a = active.get(id); if (!a) return false;
  a.cancelled = true; for (const c of a.ids) withdraw(c);
  return true;
}
async function check(r: CheckRequest, a?: { ids: number[]; cancelled: boolean }): Promise<CheckResult[]> {
  const ids = request(r);
  a?.ids.push(...ids); if (a?.cancelled) for (const id of ids) withdraw(id);
  return Promise.all(ids.map(settled));
}
const passed = (c: CheckResult) => c.state === 'passed';
// Compares keep the ids of their checks. Ones saved before that hold the results themselves.
const shown = (checks: unknown, n: number) => (Array.isArray(checks) ? checks : []).map((x) => {
  if (typeof x !== 'number') return x as Row;
  const c = lookup(x);
  return { cmd: c?.cmd || '', state: c?.state || 'interrupted', ok: c?.state === 'passed' ? true : c?.state === 'failed' ? false : null, code: c?.code ?? null, secs: c?.secs || 0, cancelled: c?.state === 'cancelled', out: (c?.out || '').slice(-n) };
});
const commitOf = async (cwd: string, rev: string) => (await git(cwd, ['rev-parse', '--verify', rev + '^{commit}'])).trim();

// ---------- Phase 3: compare candidates ----------
export interface Candidate { name: string; commit: string; cost?: number | null; runs?: number }
export async function diffStat(cwd: string, base: string, commit: string) {
  const lines = (await git(cwd, ['diff', '--numstat', '--no-renames', base, commit])).trim().split('\n').filter(Boolean);
  let added = 0, removed = 0; const files: string[] = [];
  for (const l of lines) { const [a, r, f] = l.split('\t'); files.push(f); added += Number(a) || 0; removed += Number(r) || 0; }
  return { files, added, removed };
}
// Every candidate starts from the same checkpoint and runs the same commands in its own worktree.
// Cost the server could not price stays unknown (null), never zero. With blind, names become A, B, C… until revealed.
export async function compare(task: number, cwd: string, base: string, cands: Candidate[], cmds: string[], o: { env?: NodeJS.ProcessEnv; blind?: boolean } = {}) {
  if (cands.length < 2) throw err('Compare needs at least two candidates');
  const baseCommit = await commitOf(cwd, base);
  for (const c of cands) { c.commit = await commitOf(cwd, c.commit); if ((await git(cwd, ['merge-base', baseCommit, c.commit]).catch(() => '')).trim() !== baseCommit) throw err(`${c.name} does not start from the same checkpoint`); }
  const id = Number(q("INSERT INTO code_compares (task, kind, state, data) VALUES (?, 'compare', 'running', ?)").run(task, JSON.stringify({ base: baseCommit, cmds, rows: [] })).lastInsertRowid);
  const j = { ids: [] as number[], cancelled: false }; active.set(id, j); const rows: Row[] = [];
  const save = (state: string) => q('UPDATE code_compares SET state=?, data=? WHERE id=?').run(state, JSON.stringify({ base: baseCommit, cmds, blind: !!o.blind, rows }), id);
  try {
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      const st = await diffStat(cwd, baseCommit, c.commit);
      const checks = j.cancelled ? [] : await check({ folder: cwd, commit: c.commit, cmds, env: o.env }, j);
      rows.push({ label: o.blind ? String.fromCharCode(65 + i) : c.name, name: c.name, commit: c.commit, tree: await treeOf(cwd, c.commit), ...st,
        checks: checks.map((r) => r.id),
        passed: checks.filter(passed).length, total: cmds.length, cost: typeof c.cost === 'number' ? c.cost : null, runs: c.runs ?? null });
      save(j.cancelled ? 'cancelled' : 'running');
    }
    save(j.cancelled ? 'cancelled' : 'done');
  } finally { active.delete(id); }
  return comparison(id, false);
}
export function comparison(id: number, reveal = true) {
  const r = q('SELECT * FROM code_compares WHERE id=?').get(id) as Row | undefined; if (!r) return null;
  const d = JSON.parse(String(r.data)) as { blind?: boolean; rows: Row[]; checks?: unknown } & Row;
  if (d.rows) d.rows = d.rows.map((x) => ({ ...x, checks: shown(x.checks, 4000) }));
  if (d.checks) d.checks = shown(d.checks, 4000);
  if (d.blind && !reveal) d.rows = d.rows.map((x) => ({ ...x, name: x.label, commit: undefined }));
  return { id, task: Number(r.task), kind: String(r.kind), state: String(r.state), ...d };
}
export const comparisonsOf = (task: number) => (q('SELECT id FROM code_compares WHERE task=? ORDER BY id DESC LIMIT 10').all(task) as Row[]).map((r) => comparison(Number(r.id), false));

// ---------- Phase 3: combine hunks ----------
export interface Hunk { id: string; file: string; header: string; text: string; from: string }
export async function hunksOf(cwd: string, base: string, commit: string, from = commit) {
  const diff = await git(cwd, ['diff', '-U3', '--no-renames', '--no-color', base, commit]);
  const out: Hunk[] = []; let header = '', file = '', cur: string[] | null = null;
  const flush = () => { if (cur) { const text = cur.join('\n') + '\n'; out.push({ id: sha(from + file + text), file, header, text, from }); cur = null; } };
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) { flush(); header = line + '\n'; file = line.replace(/^diff --git a\/(.*) b\/.*$/, '$1'); continue; }
    if (cur === null && !line.startsWith('@@')) { if (header) header += line + '\n'; continue; }
    if (line.startsWith('@@')) { flush(); cur = [line]; continue; }
    if (cur) cur.push(line);
  }
  flush();
  // The header lines are everything up to the first hunk: keep them per file.
  for (const h of out) h.header = h.header.split('\n').filter((l) => l && !l.startsWith('@@')).join('\n') + '\n';
  return out.map((h) => ({ ...h, text: h.text.replace(/\n+$/, '\n') }));
}
// A fresh integration worktree from the checkpoint, the chosen hunks applied candidate by candidate, then the
// checks run again on the result. A pass by either parent is never carried over.
export async function combine(task: number, cwd: string, base: string, picks: { commit: string; name: string; hunks: string[] }[], cmds: string[], o: { env?: NodeJS.ProcessEnv } = {}) {
  const baseCommit = await commitOf(cwd, base);
  const provenance: { file: string; hunk: string; from: string }[] = []; const conflicts: string[] = [];
  const id = Number(q("INSERT INTO code_compares (task, kind, state, data) VALUES (?, 'combine', 'running', '{}')").run(task).lastInsertRowid);
  const j = { ids: [] as number[], cancelled: false }; active.set(id, j);
  try {
    const result = await withWorktree(cwd, baseCommit, async (wt) => {
      for (const p of picks) {
        const all = await hunksOf(cwd, baseCommit, p.commit, p.name);
        const chosen = all.filter((h) => p.hunks.includes(h.id));
        const byFile = new Map<string, Hunk[]>(); for (const h of chosen) byFile.set(h.file, [...(byFile.get(h.file) || []), h]);
        for (const [file, hs] of byFile) {
          const patch = hs[0].header + hs.map((h) => h.text).join('');
          const r = await run('git', ['apply', '--3way', '--recount', '--whitespace=nowarn', '-'], { cwd: wt, input: patch });
          if (r.code !== 0) { conflicts.push(`${file} (from ${p.name})`); continue; }
          for (const h of hs) provenance.push({ file, hunk: h.id, from: p.name });
        }
      }
      if (conflicts.length) return null;
      await run('git', ['add', '-A'], { cwd: wt });
      const checks = await check({ folder: wt, cmds, env: o.env }, j);
      const tree = (await git(wt, ['write-tree'])).trim();
      const msg = 'Combined by Nimbus Code\n\n' + provenance.map((p) => `Nimbus-From: ${p.file} ${p.hunk} ${p.from}`).join('\n') + '\n';
      const commit = (await git(wt, ['commit-tree', tree, '-p', baseCommit, '-m', msg], { env: { ...process.env, GIT_AUTHOR_NAME: 'Nimbus', GIT_AUTHOR_EMAIL: 'nimbus@localhost', GIT_COMMITTER_NAME: 'Nimbus', GIT_COMMITTER_EMAIL: 'nimbus@localhost' } })).trim();
      await git(cwd, ['update-ref', `refs/nimbus/combine/${id}`, commit]);
      return { commit, tree, checks };
    });
    const data = { base: baseCommit, picks: picks.map((p) => ({ name: p.name, hunks: p.hunks.length })), provenance, conflicts, ...(result ? { commit: result.commit, tree: result.tree, checks: result.checks.map((c) => c.id) } : {}) };
    const ok = !!result && result.checks.every(passed);
    q('UPDATE code_compares SET state=?, data=? WHERE id=?').run(conflicts.length ? 'conflict' : j.cancelled ? 'cancelled' : ok ? 'passed' : 'failed', JSON.stringify(data), id);
  } finally { active.delete(id); }
  return comparison(id);
}

// ---------- Phase 4: a team of agents ----------
export interface TeamLink { task: number; mission: number | null; depends: string[]; paths: string[]; cmds: string[]; budget: number | null; localOnly: boolean }
export function linkTask(l: TeamLink) {
  q('INSERT INTO code_team (task, mission, depends, paths, cmds, budget, local_only) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(task) DO UPDATE SET mission=excluded.mission, depends=excluded.depends, paths=excluded.paths, cmds=excluded.cmds, budget=excluded.budget, local_only=excluded.local_only')
    .run(l.task, l.mission, JSON.stringify(l.depends.slice(0, 20)), JSON.stringify(l.paths.slice(0, 50)), JSON.stringify(l.cmds.slice(0, 10)), l.budget, l.localOnly ? 1 : 0);
  return teamOf(l.task);
}
export function teamOf(task: number): TeamLink | null {
  const r = q('SELECT * FROM code_team WHERE task=?').get(task) as Row | undefined; if (!r) return null;
  return { task, mission: r.mission == null ? null : Number(r.mission), depends: JSON.parse(String(r.depends)), paths: JSON.parse(String(r.paths)), cmds: JSON.parse(String(r.cmds)), budget: r.budget == null ? null : Number(r.budget), localOnly: !!r.local_only };
}
export function globRe(g: string) {
  if (g.endsWith('/')) g += '**';
  const body = g.split('**').map((part) => part.split('*').map((s) => s.split('?').map((x) => x.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join('[^/]')).join('[^/]*')).join('.*');
  return new RegExp('^' + (g.includes('/') ? '' : '(?:.*/)?') + body + '$');
}
export const matchAny = (file: string, globs: string[]) => globs.some((g) => globRe(g).test(file));
export async function outOfBounds(cwd: string, base: string, commit: string, paths: string[]) {
  if (!paths.length) return [];
  return (await diffStat(cwd, base, commit)).files.filter((f) => !matchAny(f, paths));
}
const SCHEMA = /(^|\/)(migrations?|schema|db)\/|\.sql$|schema\.(prisma|graphql|ts|js|py)$|models?\.py$/i;
const DECL = /\b(?:function|class|interface|type|enum|def|const|let|var)\s+([A-Za-z_$][\w$]{2,})|^\s*export\s+(?:default\s+)?(?:async\s+)?\w+\s+([A-Za-z_$][\w$]{2,})/;
async function changedLines(cwd: string, base: string, commit: string) {
  const d = await git(cwd, ['diff', '-U0', '--no-renames', '--no-color', base, commit]);
  const out: { file: string; line: string; sign: string }[] = []; let file = '';
  for (const l of d.split('\n')) {
    if (l.startsWith('+++ ')) { file = l.replace(/^\+\+\+ (b\/)?/, ''); continue; }
    if (l.startsWith('--- ') || l.startsWith('@@')) continue;
    if ((l.startsWith('+') || l.startsWith('-')) && file) out.push({ file, line: l.slice(1), sign: l[0] });
  }
  return out;
}
// For each pair of branches: shared files, a symbol one side changes and the other uses, both touching the schema,
// and a trial merge (git merge-tree) with, when it merges cleanly, the checks run on the merged files.
export async function predictCollisions(cwd: string, base: string, branches: { name: string; commit: string }[], cmds: string[] = [], o: { env?: NodeJS.ProcessEnv } = {}) {
  const baseCommit = await commitOf(cwd, base);
  const info = await Promise.all(branches.map(async (b) => {
    const commit = await commitOf(cwd, b.commit); const lines = await changedLines(cwd, baseCommit, commit);
    const files = [...new Set(lines.map((l) => l.file))];
    const declared = new Set<string>(); for (const l of lines) { const m = DECL.exec(l.line); const n = m?.[1] || m?.[2]; if (n) declared.add(n); }
    const words = new Set(lines.filter((l) => l.sign === '+').flatMap((l) => l.line.match(/[A-Za-z_$][\w$]{2,}/g) || []));
    return { ...b, commit, files, declared, words };
  }));
  const pairs: Row[] = [];
  for (let i = 0; i < info.length; i++) for (let k = i + 1; k < info.length; k++) {
    const a = info[i], b = info[k];
    const files = a.files.filter((f) => b.files.includes(f));
    const symbols = [...new Set([...[...a.declared].filter((s) => b.words.has(s)), ...[...b.declared].filter((s) => a.words.has(s))])];
    const schema = a.files.some((f) => SCHEMA.test(f)) && b.files.some((f) => SCHEMA.test(f));
    const mt = await run('git', ['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${baseCommit}`, a.commit, b.commit], { cwd });
    const outLines = mt.out.trim().split('\n');
    const merged = mt.code === 0 ? outLines[0] : null; const conflicts = mt.code === 1 ? outLines.slice(1).filter(Boolean) : [];
    let checks: Row[] = [];
    if (merged && cmds.length) {
      const c = (await git(cwd, ['commit-tree', merged, '-p', a.commit, '-p', b.commit, '-m', 'trial merge'], { env: { ...process.env, GIT_AUTHOR_NAME: 'Nimbus', GIT_AUTHOR_EMAIL: 'nimbus@localhost', GIT_COMMITTER_NAME: 'Nimbus', GIT_COMMITTER_EMAIL: 'nimbus@localhost' } })).trim();
      checks = (await check({ folder: cwd, commit: c, cmds, env: o.env })).map((r) => ({ cmd: r.cmd, ok: passed(r), out: r.out.slice(-2000) }));
    }
    const risk = conflicts.length || checks.some((c) => !c.ok) ? 'high' : files.length || symbols.length || schema ? 'medium' : 'low';
    pairs.push({ a: a.name, b: b.name, risk, files, symbols, schema, mergesCleanly: !!merged, conflicts, checks });
  }
  return pairs.sort((x, y) => ['high', 'medium', 'low'].indexOf(String(x.risk)) - ['high', 'medium', 'low'].indexOf(String(y.risk)));
}
// A handoff brief another agent can start from, and the exact list of what leaves this machine if it is sent.
const SECRETS = /(?:sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----|(?:password|passwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi;
export const scrub = (s: string) => s.replace(SECRETS, '[removed]');
export function handoff(b: { title: string; request: string; reqs: { text: string; state: string }[]; files: string[]; decisions: { text: string; why: string }[]; failing: { cmd: string; out: string }[]; to: { provider: string; local: boolean }; link?: TeamLink | null }) {
  const lines = [`# Handoff: ${b.title}`, '', '## What was asked', scrub(b.request).slice(0, 2000), '', '## Requirements',
    ...b.reqs.map((r) => `- [${r.state}] ${scrub(r.text)}`), '', '## Files changed so far', ...b.files.slice(0, 60).map((f) => `- ${f}`)];
  if (b.decisions.length) lines.push('', '## Decisions already made', ...b.decisions.map((d) => `- ${scrub(d.text)}${d.why ? ` (why: ${scrub(d.why)})` : ''}`));
  if (b.failing.length) lines.push('', '## Still failing', ...b.failing.map((f) => `- \`${f.cmd}\`\n\n\`\`\`\n${scrub(f.out).slice(-1500)}\n\`\`\``));
  if (b.link?.paths.length) lines.push('', '## Stay within', ...b.link.paths.map((p) => `- ${p}`));
  if (b.link?.budget != null) lines.push('', `Budget: $${b.link.budget.toFixed(2)}`);
  const text = lines.join('\n');
  const blocked = !!b.link?.localOnly && !b.to.local;
  return { text, blocked, leaves: b.to.local ? [] : ['the request', `${b.reqs.length} requirements`, `${b.files.length} file names`, `${b.decisions.length} decisions`, `${b.failing.length} failing check outputs (secrets removed)`],
    note: b.to.local ? 'Nothing leaves this machine: the receiver runs locally.' : blocked ? 'This task is local-only: the brief is not sent to a cloud provider.' : `Sent to ${b.to.provider}. File contents are not included; the receiver reads them from the project.` };
}

// ---------- Phase 5: decision log ----------
export function addDecision(task: number | null, d: { text: string; why?: string; files?: string[]; rev?: string | null; checks?: number[] }) {
  const text = String(d.text || '').trim().slice(0, 1000); if (!text) throw err('A decision needs some text');
  const id = Number(q('INSERT INTO code_decisions (task, text, why, files, rev, checks) VALUES (?, ?, ?, ?, ?, ?)').run(task, text, String(d.why || '').slice(0, 2000), JSON.stringify((d.files || []).slice(0, 50)), d.rev || null, JSON.stringify(d.checks || [])).lastInsertRowid);
  return id;
}
const decRow = (r: Row) => ({ id: Number(r.id), task: r.task == null ? null : Number(r.task), text: String(r.text), why: String(r.why), files: JSON.parse(String(r.files)) as string[], rev: r.rev ? String(r.rev) : null, checks: JSON.parse(String(r.checks)) as number[], at: Number(r.at) });
export const decisions = (task?: number) => (task == null ? q('SELECT * FROM code_decisions ORDER BY id DESC LIMIT 200').all() : q('SELECT * FROM code_decisions WHERE task=? ORDER BY id DESC').all(task)).map((r) => decRow(r as Row));
// Decisions that mention a file (or a folder it is in), for anyone about to change it.
export const decisionsFor = (file: string) => decisions().filter((d) => d.files.some((f) => f === file || (f.endsWith('/') && file.startsWith(f)) || matchAny(file, [f])));

// ---------- Phase 5: rules from repeated corrections ----------
const STOP = new Set('the a an and or to of in on for with is are be it this that please dont don not do use when you your again always never should'.split(' '));
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)));
const jac = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / Math.max(1, a.size + b.size - n); };
export function recordCorrection(task: number, note: string) { const n = String(note || '').trim(); if (n) q('INSERT INTO code_corrections (task, note) VALUES (?, ?)').run(task, n.slice(0, 1000)); }
// The same correction in two or more tasks becomes a suggested rule. It applies only once a person confirms it.
export function suggestRules() {
  const rows = q('SELECT task, note FROM code_corrections ORDER BY id').all() as Row[];
  const groups: { note: string; w: Set<string>; tasks: Set<number> }[] = [];
  for (const r of rows) {
    const w = words(String(r.note)); if (w.size < 2) continue;
    const g = groups.find((x) => jac(x.w, w) >= 0.5);
    if (g) g.tasks.add(Number(r.task)); else groups.push({ note: String(r.note), w, tasks: new Set([Number(r.task)]) });
  }
  for (const g of groups.filter((x) => x.tasks.size >= 2)) q("INSERT OR IGNORE INTO code_rules (text, state) VALUES (?, 'suggested')").run(g.note);
  return rules();
}
export const rules = () => (q('SELECT id, text, state FROM code_rules ORDER BY id').all() as Row[]).map((r) => ({ id: Number(r.id), text: String(r.text), state: String(r.state) }));
export function setRule(id: number, state: 'confirmed' | 'dismissed') { q('UPDATE code_rules SET state=? WHERE id=?').run(state, id); return rules(); }
export const confirmedRules = () => rules().filter((r) => r.state === 'confirmed').map((r) => r.text);

// ---------- Phase 5: editions ----------
export interface Edition { name: string; dest: string; branch: string; remote?: string; include: string[]; exclude: string[]; replacements: { from: string; to: string }[]; privateMarkers: string[]; checks: string[] }
export function cleanEdition(e: Row): Edition {
  const list = (v: unknown, n = 100) => (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean).slice(0, n);
  const name = String(e.name || '').trim(); if (!/^[\w.-]{1,40}$/.test(name)) throw err('An edition needs a short name (letters, digits, . _ -)');
  const dest = String(e.dest || '').trim(); if (!path.isAbsolute(dest)) throw err('The destination must be a full path to a git checkout');
  return { name, dest, branch: String(e.branch || 'main').trim(), remote: e.remote ? String(e.remote).trim() : undefined, include: list(e.include).length ? list(e.include) : ['**'], exclude: list(e.exclude),
    replacements: (Array.isArray(e.replacements) ? e.replacements as Row[] : []).filter((r) => r?.from).slice(0, 50).map((r) => ({ from: String(r.from), to: String(r.to ?? '') })), privateMarkers: list(e.privateMarkers, 50), checks: list(e.checks, 10) };
}
export function saveEdition(e: Edition) { q('INSERT INTO code_editions (name, config) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET config=excluded.config').run(e.name, JSON.stringify(e)); return e; }
export const editions = () => (q('SELECT name, config, last FROM code_editions ORDER BY name').all() as Row[]).map((r) => ({ ...(JSON.parse(String(r.config)) as Edition), last: r.last ? JSON.parse(String(r.last)) : null }));
const FIXTURE = /(^|\/)(private|secrets?|\.env(\..*)?$)|(^|\/)fixtures\/private\//i;
// Builds the edition as one new commit on top of the destination's own history: files chosen by include/exclude,
// replacements applied, checks run on exactly those files. It refuses if anything private would go out.
// Nothing from the source history is reachable from the result, and building twice from the same files is a no-op.
export async function buildEdition(src: string, srcRev: string, e: Edition, o: { env?: NodeJS.ProcessEnv; message?: string } = {}) {
  const srcCommit = await commitOf(src, srcRev);
  const all = (await git(src, ['ls-tree', '-r', '-z', '--name-only', srcCommit])).split('\0').filter(Boolean);
  const files = all.filter((f) => matchAny(f, e.include) && !matchAny(f, e.exclude));
  const blocked: string[] = []; const contents = new Map<string, Buffer>();
  for (const f of files) {
    if (FIXTURE.test(f)) { blocked.push(`${f}: private file`); continue; }
    let buf = execFileSync('git', ['cat-file', 'blob', `${srcCommit}:${f}`], { cwd: src, maxBuffer: 256 << 20 });
    const binary = buf.subarray(0, 8000).includes(0);
    if (!binary) {
      let t = buf.toString('utf8');
      for (const r of e.replacements) t = t.split(r.from).join(r.to);
      const hit = e.privateMarkers.find((m) => t.includes(m)); if (hit) blocked.push(`${f}: contains “${hit.slice(0, 40)}”`);
      buf = Buffer.from(t, 'utf8');
    }
    contents.set(f, buf);
  }
  if (blocked.length) return { ok: false, blocked, files: files.length };
  if (!fs.existsSync(path.join(e.dest, '.git'))) throw err(`${e.dest} is not a git checkout`);
  const head = (await git(e.dest, ['rev-parse', '--verify', `refs/heads/${e.branch}`]).catch(() => '')).trim() || null;
  const ident = { ...process.env, GIT_AUTHOR_NAME: 'Nimbus', GIT_AUTHOR_EMAIL: 'nimbus@localhost', GIT_COMMITTER_NAME: 'Nimbus', GIT_COMMITTER_EMAIL: 'nimbus@localhost' };
  // Build the tree in a scratch index from blobs written into the destination's object store only.
  const idx = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-ed-')), 'index');
  try {
    const env = { ...ident, GIT_INDEX_FILE: idx };
    const entries: string[] = [];
    for (const [f, buf] of contents) {
      const blob = (await git(e.dest, ['hash-object', '-w', '--stdin'], { input: buf })).trim();
      const mode = (await git(src, ['ls-tree', srcCommit, '--', f])).split(' ')[0] || '100644';
      entries.push(`${mode} ${blob}\t${f}`);
    }
    await git(e.dest, ['update-index', '--index-info'], { env, input: entries.join('\n') + '\n' });
    const tree = (await git(e.dest, ['write-tree'], { env })).trim();
    if (head && (await treeOf(e.dest, head)) === tree) return { ok: true, unchanged: true, commit: head, tree, files: contents.size, checks: [] };
    const tmp = (await git(e.dest, ['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', 'checks'], { env: ident })).trim();
    const checks = await check({ folder: e.dest, commit: tmp, cmds: e.checks, env: o.env });
    if (checks.some((c) => !passed(c))) return { ok: false, failed: checks.filter((c) => !passed(c)).map((c) => ({ cmd: c.cmd, out: c.out.slice(-3000) })), tree, files: contents.size };
    const commit = (await git(e.dest, ['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', o.message || `Edition ${e.name}`], { env: ident })).trim();
    if ((await git(e.dest, ['cat-file', '-t', srcCommit]).catch(() => '')).trim()) throw err('The destination already has source history in it; refusing to build there', 409);
    // When the edition branch is checked out, its files move with it; uncommitted work there stops the build.
    const cur = (await git(e.dest, ['symbolic-ref', '-q', 'HEAD']).catch(() => '')).trim();
    if (cur === `refs/heads/${e.branch}`) {
      if ((await git(e.dest, ['status', '--porcelain'])).trim()) throw err(`${e.dest} has uncommitted changes; commit or stash them first`, 409);
      await git(e.dest, head ? ['read-tree', '-m', '-u', head, commit] : ['read-tree', '-u', '--reset', commit]);
    }
    await git(e.dest, ['update-ref', `refs/heads/${e.branch}`, commit, head || '0'.repeat(40)]);
    const res = { ok: true, commit, tree, files: contents.size, checks: checks.map((c) => ({ cmd: c.cmd, ok: passed(c) })), at: Date.now() };
    q('UPDATE code_editions SET last=? WHERE name=?').run(JSON.stringify(res), e.name);
    return res;
  } finally { fs.rmSync(path.dirname(idx), { recursive: true, force: true }); }
}
// Pushes the edition branch. Already there is success; a failure is retried with a short pause.
export async function pushEdition(e: Edition, tries = 3) {
  if (!e.remote) throw err('This edition has no remote to push to');
  const local = (await git(e.dest, ['rev-parse', `refs/heads/${e.branch}`])).trim();
  let last = '';
  for (let i = 0; i < tries; i++) {
    const remote = (await run('git', ['ls-remote', e.remote, `refs/heads/${e.branch}`], { cwd: e.dest })).out.split(/\s/)[0];
    if (remote === local) return { ok: true, commit: local, already: i === 0, tries: i };
    const r = await run('git', ['push', e.remote, `${local}:refs/heads/${e.branch}`], { cwd: e.dest, timeout: 120_000 });
    if (r.code === 0) return { ok: true, commit: local, tries: i + 1 };
    last = (r.errText || r.out).slice(-1000);
    await new Promise((res) => setTimeout(res, 500 * (i + 1)));
  }
  return { ok: false, error: last };
}

// What a bot is told at the start of a code turn: rules the person confirmed, and this task's team limits.
// Nothing here until the tables exist; suggested rules are never included.
export function guidanceFor(thread: string) {
  if (!D) return '';
  try {
    const out: string[] = [];
    const r = confirmedRules(); if (r.length) out.push('Rules the user confirmed for code work:\n' + r.map((x) => `- ${x}`).join('\n'));
    const t = q('SELECT id FROM code_tasks WHERE thread=?').get(thread) as Row | undefined;
    const link = t ? teamOf(Number(t.id)) : null;
    if (link?.paths.length) out.push(`Only change files matching: ${link.paths.join(', ')}. Ask before touching anything else.`);
    const dec = t ? decisions(Number(t.id)).slice(0, 10) : [];
    if (dec.length) out.push('Decisions already made in this task:\n' + dec.map((d) => `- ${d.text}${d.why ? ` (${d.why})` : ''}`).join('\n'));
    return out.length ? `(${out.join('\n\n')})\n` : '';
  } catch { return ''; }
}
