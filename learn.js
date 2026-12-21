// Generated from src/learn.ts by npm run build. Edit the TypeScript source.
// Local learning for bots: a log of successful multi-step work (procedures), and automatic recall of what fits a new
// message (long-term memory, procedures, past chats). Only word matching on this server, no Claude calls.
import fs from 'node:fs';
import path from 'node:path';
import { q } from './db.js';
import { words } from './skill-match.js';
export const MIN_STEPS = 4, MAX_STEPS = 12, MAX_LOG_BYTES = 300000;
const PROC = 'PROCEDURES.jsonl';
// After a run that went well and took several steps: remember the request and the steps, for the weekly review.
export function logProcedure(dir, { thread, prompt, steps, ts = Date.now() }) {
    const used = (steps || []).slice(0, MAX_STEPS).map((s) => ({ tool: s.tool, text: String(s.text || '').slice(0, 160) }));
    if (used.length < MIN_STEPS)
        return false;
    const file = path.join(dir, PROC);
    fs.appendFileSync(file, JSON.stringify({ ts, thread, request: String(prompt || '').slice(0, 300), steps: used }) + '\n');
    // Keep the log bounded: the newest half stays when it gets big.
    if (fs.statSync(file).size > MAX_LOG_BYTES) {
        const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
        fs.writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n') + '\n');
    }
    return true;
}
function procedureLines(dir) {
    try {
        return fs.readFileSync(path.join(dir, PROC), 'utf8').trim().split('\n').filter(Boolean).map((l) => {
            const p = JSON.parse(l);
            const day = new Date(p.ts).toISOString().slice(0, 10);
            return `Did before (${day}): ${p.request} (${p.steps.map((s) => s.tool).join(', ')})`;
        });
    }
    catch {
        return [];
    }
}
function longTermLines(dir) {
    try {
        return fs.readFileSync(path.join(dir, 'LONG_MEMORY.md'), 'utf8').split('\n').filter((l) => /^\s*- /.test(l)).map((l) => l.replace(/^\s*-\s*/, '').trim());
    }
    catch {
        return [];
    }
}
// The lines already loaded every run (MEMORY.md): no need to repeat them as hints.
function loaded(dir) {
    try {
        return fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8');
    }
    catch {
        return '';
    }
}
// Hints that fit the message: the most word overlap wins, at least two shared words (one when the message has one).
export function recallFor(dir, message, { extra = [], max = 3, context = '' } = {}) {
    const want = new Set(words(message));
    if (!want.size)
        return [];
    const minHits = Math.min(2, want.size);
    const mem = loaded(dir);
    const related = new Set(words(context).filter(w => !want.has(w)));
    const pool = [...new Set([...longTermLines(dir), ...procedureLines(dir), ...extra])]
        .filter(c => c !== message && !mem.includes(c));
    const scored = pool.map((text) => {
        const tokens = words(text);
        const hits = tokens.filter((w) => want.has(w)).length;
        return { text, hits, overlap: tokens.filter(w => related.has(w)).length };
    }).filter((x) => x.hits >= minHits);
    scored.sort((a, b) => b.hits - a.hits || b.overlap - a.overlap);
    return scored.slice(0, max).map((x) => x.text.slice(0, 200));
}
// Past chats of this bot that match the message (full-text search, newest and best matches first).
export function pastMessages(botId, message, limit = 6, thread = '') {
    const ws = [...new Set(words(message))].slice(0, 8);
    if (!ws.length)
        return [];
    const match = ws.map((w) => `"${w.replace(/"/g, '')}"`).join(' OR ');
    try {
        return q(`SELECT m.body FROM messages_fts JOIN messages m ON m.id = messages_fts.rowid
      WHERE messages_fts MATCH ? AND m.kind='text' AND m.body<>? AND m.thread IN (SELECT DISTINCT thread FROM runs WHERE bot_id=?)
      ORDER BY (m.thread=?) DESC, rank, m.id DESC LIMIT ?`).all(match, message, botId, thread, limit).map((r) => String(r.body).replace(/\s+/g, ' ').trim());
    }
    catch {
        return [];
    }
}
// Weekly drafting: logged work that repeated this week (same tools, and requests that share two or more words).
// Returns the first group that has not been drafted yet. Local only; the Claude call happens in aitools.js.
const DRAFTED = 'DRAFTED.json';
const readJson = (file, fallback) => { try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}
catch {
    return fallback;
} };
export function draftCandidate(dir, { now = Date.now(), days = 7, minRepeats = 2 } = {}) {
    const since = now - days * 86400000;
    const rows = (() => { try {
        return fs.readFileSync(path.join(dir, PROC), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    }
    catch {
        return [];
    } })()
        .filter((p) => p.ts >= since);
    const drafted = readJson(path.join(dir, DRAFTED), {});
    const groups = [];
    for (const p of rows) {
        const tools = [...new Set(p.steps.map((s) => s.tool))].sort().join('+');
        const mine = new Set(words(p.request));
        const g = groups.find((x) => x.tools === tools && [...mine].filter((w) => x.words.has(w)).length >= 2);
        if (g) {
            g.items.push(p);
            for (const w of mine)
                g.words.add(w);
        }
        else
            groups.push({ tools, words: mine, items: [p] });
    }
    for (const g of groups) {
        if (g.items.length < minRepeats)
            continue;
        const key = [...g.words].sort().slice(0, 6).join(' ');
        if (drafted[key])
            continue;
        const last = g.items[g.items.length - 1];
        return { key, requests: g.items.map((p) => p.request).slice(-5), steps: last.steps };
    }
    return null;
}
export function markDrafted(dir, key, now = Date.now()) {
    const file = path.join(dir, DRAFTED), d = readJson(file, {});
    d[key] = now;
    fs.writeFileSync(file, JSON.stringify(d));
}
