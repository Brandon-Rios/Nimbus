// Generated from src/handover.ts by npm run build. Edit the TypeScript source.
// Switching a bot to another AI account in the middle of a chat. Each command-line tool keeps its own conversation:
// Claude Code (Claude and Local) under the chat's key, Codex, Antigravity and Grok under "<chat>#<provider>". So whichever
// one answers next is told what was said while another one was answering, or the chat so far when it has no conversation yet.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { q } from './db.js';
import { uploadPath } from './files.js';
// Claude Code's own record of a conversation, or null when it kept none.
export function sessionFile(sid) {
    const root = path.join(os.homedir(), '.claude', 'projects');
    try {
        for (const d of fs.readdirSync(root)) {
            const f = path.join(root, d, sid + '.jsonl');
            if (fs.existsSync(f))
                return f;
        }
    }
    catch { }
    return null;
}
export const OTHERS = ['openai', 'gemini', 'grok'];
export const FRESH = 'Started a fresh conversation in this thread. Memory is kept.';
const MAX_ALL = 24000, MAX_ONE = 4000; // characters: Gemini and Grok take the whole message as one argument, which has a size limit
export const sessionKey = (thread, prov) => prov ? `${thread}#${prov}` : thread;
export const getSession = (botId, thread, prov) => q('SELECT session_id FROM sessions WHERE bot_id=? AND thread=?').get(botId, sessionKey(thread, prov))?.session_id || '';
export function saveSession(botId, thread, prov, id) {
    q('INSERT INTO sessions (bot_id, thread, session_id) VALUES (?,?,?) ON CONFLICT(bot_id, thread) DO UPDATE SET session_id=excluded.session_id').run(botId, sessionKey(thread, prov), id);
}
export const dropSession = (botId, thread, prov) => q('DELETE FROM sessions WHERE bot_id=? AND thread=?').run(botId, sessionKey(thread, prov));
// Codex's, Antigravity's and Grok's conversations of a chat; returns how many there were.
export const dropOtherSessions = (thread) => Number(q(`DELETE FROM sessions WHERE thread IN (${OTHERS.map(() => '?').join(',')})`).run(...OTHERS.map((p) => sessionKey(thread, p))).changes);
// This bot's messages in a chat with the run that wrote them, and which tool that run used ('' = Claude Code).
const ANSWERS = 'SELECT t.id, t.run_id FROM messages t JOIN runs r ON r.id=t.run_id LEFT JOIN run_models m ON m.run_id=r.id WHERE t.thread=? AND r.bot_id=?';
const TOOL = "CASE WHEN m.provider IN ('openai','gemini','grok') THEN m.provider ELSE '' END";
const clip = (s) => s.length > MAX_ONE ? s.slice(0, MAX_ONE) + ' […]' : s;
// What the tool about to answer hasn't seen of this chat, as text to put before the message ('' when it is up to date).
// skip: the messages being answered now.
export function handover(botId, thread, prov, hasSession, skip = []) {
    const fresh = q("SELECT MAX(id) AS id FROM messages WHERE thread=? AND author='system' AND kind='note' AND body=?").get(thread, FRESH)?.id || 0;
    let from = fresh, own = 0;
    if (hasSession) {
        // Its last answer here. A run's trace is written as it starts, so messages sent while it worked come after it.
        const last = q(`${ANSWERS} AND ${TOOL}=? AND t.kind='trace' AND COALESCE(r.source,'')<>'schedule' AND r.status IN ('done','stopped') ORDER BY t.id DESC LIMIT 1`).get(thread, botId, prov || '');
        if (!last)
            return '';
        from = Math.max(fresh, last.id);
        own = last.run_id;
        if (!q(`${ANSWERS} AND ${TOOL}<>? AND t.kind='text' AND t.id>? LIMIT 1`).get(thread, botId, prov || '', from))
            return '';
    }
    const rows = q("SELECT id, author, body, files, run_id FROM messages WHERE thread=? AND kind='text' AND id>? AND COALESCE(queued,0)=0 ORDER BY id DESC LIMIT 80").all(thread, from)
        .filter((m) => !skip.includes(m.id) && !(own && m.run_id === own));
    const names = new Map();
    const who = (a) => {
        if (a === 'user')
            return 'User';
        if (a === String(botId))
            return 'You';
        if (!names.has(a))
            names.set(a, q('SELECT name FROM bots WHERE id=?').get(Number(a))?.name || 'Nimbus');
        return names.get(a);
    };
    const out = [];
    let size = 0, cut = false;
    for (const m of rows) {
        let files = [];
        try {
            files = JSON.parse(m.files || '[]');
        }
        catch { }
        const line = `${who(m.author)}: ${clip(String(m.body || ''))}` + files.map((f) => { try {
            return `\n- ${uploadPath(f)} (${f.type || 'file'})`;
        }
        catch {
            return '';
        } }).join('');
        if (size + line.length > MAX_ALL) {
            cut = true;
            break;
        }
        out.unshift(line);
        size += line.length;
    }
    if (!out.length)
        return '';
    return `(${hasSession ? 'While another AI model was answering as you, this was said in this chat' : 'This chat so far. Another AI model may have written your earlier replies'}. Carry on from it as the same conversation${cut || rows.length >= 80 ? '; older messages are left out' : ''}.)\n<chat_so_far>\n${out.join('\n\n')}\n</chat_so_far>\n\n`;
}
