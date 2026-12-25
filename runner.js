// Generated from src/runner.ts by npm run build. Edit the TypeScript source.
import { createRunQueue } from './run-queue.js';
import { parseContextReport } from './context-report.js';
export { parseContextReport };
// Runs bots: starts Claude Code for each message (one run at a time per chat, a few chats at once), streams its steps
// into the chat as a live trace, handles approvals, queues, time and usage limits, and hand-offs between bots.
import { recoverQueue, recoverTraces } from './recovery.js';
import { roomContext } from './board.js';
import { findMentions } from './mentions.js';
export { findMentions };
import { createStreamReader, toolText } from './stream.js';
import { buildCommand, createProviderReader, PROVIDERS, codexImages, missionSupports } from './providers.js';
import { saveUpload, addVersion, uploadPath, readUpload } from './files.js';
import { activeLocalUrl, localKey } from './localhost.js';
import { localGuard, localOnlyEnv, HOST_DOWN, Refused } from './localonly.js';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { q, parseBot, writeBotBrief, getSetting, ASK_BOT, botDir, codeAgentId, VISIBLE_BOTS_SQL, localOnly } from './db.js';
import { installedSkills, matchSkills } from './skill-match.js';
import { logProcedure, recallFor, pastMessages } from './learn.js';
import { redact } from './redact.js';
import { broadcast } from './events.js';
import { PLUGINS } from './catalog.js';
import { sandboxed, sandboxWanted, bwrapWorks, BWRAP, wrap, botEnv, sandboxAccess } from './sandbox.js';
import { claudeEnv } from './claudeauth.js';
import { DUMMY_PREFIX, claudeProxyPort } from './claudeproxy.js';
import { getPlanUsage } from './planusage.js';
import { threadContext, threadBot } from './threads.js';
import * as Code from './code.js';
import { expireApprovals } from './approvals.js';
import { record, trajectoryTap, failReason } from './trajectory.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, 'hooks', 'approval-hook.js');
export const CLAUDE_BIN = process.env.CLAUDE_BIN || findClaude();
// Node can't launch npm's `claude.cmd` shim directly on Windows, so look for a real
// claude.exe: on PATH, from the native installer, or bundled with the Claude desktop app.
function findClaude() {
    if (process.platform !== 'win32')
        return 'claude';
    const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    dirs.push(path.join(os.homedir(), '.local', 'bin'));
    for (const d of dirs) {
        const exe = path.join(d, 'claude.exe');
        if (fs.existsSync(exe))
            return exe;
    }
    const bundled = path.join(process.env.APPDATA || '', 'Claude', 'claude-code');
    try {
        const versions = fs.readdirSync(bundled)
            .filter((v) => fs.existsSync(path.join(bundled, v, 'claude.exe')))
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        if (versions.length)
            return path.join(bundled, versions[0], 'claude.exe');
    }
    catch { }
    return 'claude';
}
// Opt every bot run out of Claude Code's usage telemetry, error reporting and feedback surveys.
// (Whether chats may be used for model training is an account setting at claude.ai, not something
// Claude Code controls; see README → Privacy.)
// Office-file tooling (Word/Excel/PowerPoint): Node libraries (docx, pptxgenjs…) and a Python venv
// (openpyxl, pandas, markitdown…) installed by install.sh. Bots find them through NODE_PATH and PATH.
const OFFICE_DIR = process.env.NIMBUS_OFFICE_DIR || path.join(os.homedir(), 'opt');
export function officeEnv() {
    const env = {}, nodeMods = path.join(OFFICE_DIR, 'office-node', 'node_modules'), py = path.join(OFFICE_DIR, 'office-py', 'bin');
    if (fs.existsSync(nodeMods))
        env.NODE_PATH = [nodeMods, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
    if (fs.existsSync(py))
        env.PATH = [py, process.env.PATH].join(path.delimiter);
    return env;
}
const PRIVACY_ENV = { DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1', CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: '1' };
const RUN_TIMEOUT_MS = Number(process.env.NIMBUS_RUN_TIMEOUT_MIN || 45) * 60_000;
const MAX_HANDOFF_DEPTH = 4;
// Bots with their own computer run inside a container on the Nimbus computer VM (deploy/computer).
// Settings saved in the app win over env vars, and changes apply without a restart.
export const agentConfig = () => ({
    url: getSetting('agent_url', 'NIMBUS_AGENT_URL').replace(/\/+$/, ''),
    token: getSetting('agent_token', 'NIMBUS_AGENT_TOKEN'),
    // How a bot's computer reaches this Nimbus server for approvals, e.g. http://192.0.2.20:8787
    callback: getSetting('callback_url', 'NIMBUS_CALLBACK_URL').replace(/\/+$/, '')
});
export const computersOn = () => { const c = agentConfig(); return !!(c.url && c.token && c.callback); };
export async function agent(path, opts = {}) {
    const { url, token } = agentConfig();
    const res = await fetch(url + path, { ...opts, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
        throw new Error(data.error || `Computer agent error ${res.status}`);
    return data;
}
// Looks like a child process to execute(), but the run happens on the bot's computer.
function remoteRun(bot, dir, runId, args, prompt, env) {
    const ac = new AbortController();
    const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(), stderr: new EventEmitter(),
        stdin: { on(_event, _listener) { }, end(_data = undefined) { } },
        kill: (_signal) => ac.abort()
    });
    (async () => {
        let code = 1;
        try {
            const memFile = path.join(dir, 'MEMORY.md');
            const files = { 'CLAUDE.md': fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), 'MEMORY.md': fs.readFileSync(memFile, 'utf8'),
                'ask-bot.mjs': fs.readFileSync(ASK_BOT, 'utf8') }; // lets this bot message its teammates
            // Attachments live on the Nimbus server; copy the ones this prompt mentions to the bot's computer
            // and point the prompt at the copies (~/work/uploads/<id>/<name>).
            const uploads = {};
            const upDir = path.join(path.dirname(dir), '..', 'uploads');
            let total = 0;
            prompt = prompt.replace(/(\/[^\s]*\/uploads\/([a-f0-9]{24})\/([^\n]+?)) \(/g, (all, abs, id, name) => {
                const local = path.join(upDir, id, name);
                if (!fs.existsSync(local) || path.resolve(local) !== path.resolve(abs))
                    return all;
                const buf = fs.readFileSync(local);
                if ((total += buf.length) > 50 * 1024 * 1024)
                    return all; // keep a run's upload under 50 MB
                uploads[`${id}/${name}`] = buf.toString('base64');
                return `/config/work/uploads/${id}/${name} (`;
            });
            const res = await fetch(`${agentConfig().url}/computers/${bot.id}/run`, {
                method: 'POST', signal: ac.signal,
                headers: { authorization: `Bearer ${agentConfig().token}`, 'content-type': 'application/json' },
                body: JSON.stringify({ args, prompt, env, files, uploads, runId })
            });
            if (!res.ok)
                throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
            let buf = '';
            for await (const chunk of res.body) {
                buf += Buffer.from(chunk).toString();
                let nl;
                while ((nl = buf.indexOf('\n')) >= 0) {
                    const line = buf.slice(0, nl);
                    buf = buf.slice(nl + 1);
                    let m;
                    try {
                        m = JSON.parse(line);
                    }
                    catch {
                        continue;
                    }
                    if (m.t === 'out')
                        child.stdout.emit('data', m.d);
                    else if (m.t === 'err')
                        child.stderr.emit('data', m.d);
                    else if (m.t === 'exit') {
                        code = m.code ?? 1;
                        if (typeof m.memory === 'string' && m.memory.trim())
                            fs.writeFileSync(memFile, m.memory);
                    }
                }
            }
        }
        catch (e) {
            if (ac.signal.aborted)
                code = 143;
            else
                child.stderr.emit('data', `Couldn't run on this bot's computer: ${e.message}. Check the computer VM and the NIMBUS_AGENT_* settings.`);
        }
        child.emit('close', code);
    })();
    return child;
}
// Also sent over the LAN to bot computers, so it must be unguessable.
export const HOOK_TOKEN = process.env.NIMBUS_HOOK_TOKEN || randomBytes(24).toString('hex');
// Each run gets its own hook token: "<run id>.<HMAC of the run id under HOOK_TOKEN>". A bot can't present another run's
// token, so it can't act as another bot (ask, memory, skills, widgets). The shared secret is never given to a bot.
export const runToken = (runId) => `${runId}.${createHmac('sha256', HOOK_TOKEN).update(String(runId)).digest('hex')}`;
// The run a hook call comes from, or null. The token must check out, and the call must come from this machine or the computer VM.
export function hookRun(req) {
    const m = /^(\d+)\.([0-9a-f]{64})$/.exec(String(req.headers['x-nimbus-hook'] || ''));
    if (!m)
        return null;
    if (!timingSafeEqual(Buffer.from(m[2], 'hex'), Buffer.from(runToken(m[1]).split('.')[1], 'hex')))
        return null;
    // A finished run's token stops working at once, not at the next restart.
    if (!q("SELECT 1 FROM runs WHERE id=? AND status='running'").get(Number(m[1])))
        return null;
    const from = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
    if (['127.0.0.1', '::1'].includes(from))
        return Number(m[1]);
    try {
        return computersOn() && from === new URL(agentConfig().url).hostname ? Number(m[1]) : null;
    }
    catch {
        return null;
    }
}
// Attachments the prompt names (absolute paths in the uploads folder, as the chat gives them).
export const attachmentPaths = (text) => [...String(text).matchAll(/(\/[^\s]*\/uploads\/[a-f0-9]{24}\/[^\n]+?) \(/g)].map((m) => m[1]);
// Claude calls from a sandboxed run go through claudeproxy.js with this dummy token, so the real login never enters the box.
// The /context check uses an id like "c<n>" and is live only while it runs.
const claudeLive = new Set();
export const claudeRunOf = (tok) => {
    const m = /^(\d+|c\d+)\.([0-9a-f]{64})$/.exec(tok);
    if (!m || !timingSafeEqual(Buffer.from(m[2], 'hex'), Buffer.from(runToken(m[1]).split('.')[1], 'hex')))
        return false;
    return /^\d+$/.test(m[1]) ? procs.has(Number(m[1])) : claudeLive.has(m[1]);
};
// Env for a boxed Claude process. No token or no proxy means no login at all (fails closed), never the real token.
export function boxedAuthEnv(id) {
    if (!claudeEnv().CLAUDE_CODE_OAUTH_TOKEN)
        return {};
    const p = claudeProxyPort();
    if (!p)
        return {};
    return { ANTHROPIC_BASE_URL: `http://127.0.0.1:${p}`, CLAUDE_CODE_OAUTH_TOKEN: DUMMY_PREFIX + runToken(id) };
}
// Settings → Claude account → Local model host (e.g. PolyStrata on this PC at http://127.0.0.1:8080). When set, runs go to that
// host instead of Anthropic, and no Claude token is sent. The base URL decides where requests go, so this holds for boxed runs too.
// useLocal: the bot is set to the Local provider. Claude bots never go to the local host.
// Local models only: the host, or an error; never a Claude login.
export function modelEnv(id, inBox, useLocal = false, model = '') {
    const url = useLocal ? activeLocalUrl() : null; // localhost.js: only a host that is up right now, else Claude
    // No attribution header: it changes every request, so local hosts couldn't reuse their prompt cache (LM Studio, vLLM advise this).
    if (url)
        return { ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: localKey(), CLAUDE_CODE_OAUTH_TOKEN: '', CLAUDE_CODE_ATTRIBUTION_HEADER: '0', ...(localOnly() ? localOnlyEnv(model) : {}) };
    if (localOnly())
        throw new Refused(HOST_DOWN);
    return inBox ? boxedAuthEnv(id) : claudeEnv();
}
export const holdBoxedAuth = (id) => claudeLive.add(String(id));
export const releaseBoxedAuth = (id) => claudeLive.delete(String(id));
const liveInputs = new Map(); // runId -> send(text): steering into a running mission task
// Send the user's update into a running task. False when that run can't take input (not running, or a CLI without it).
export function steerRun(runId, text) {
    const say = liveInputs.get(Number(runId));
    if (!say)
        return false;
    say('UPDATE FROM THE USER while you work (applies from now on): ' + text);
    record(Number(runId), 'run_steered', { text });
    return true;
}
const procs = new Map(); // runId -> child process
export const botStatus = new Map(); // botId -> { state, label }
// ---------- messages ----------
// Saves images made in a Codex session since `since` as chat files (one doc each; a repeat name becomes a new version).
export function postableImages(session, since, thread, botId, runId, prompt = '') {
    const found = codexImages(session, since - 1000);
    const saved = found.map((file, i) => {
        const ext = path.extname(file).toLowerCase() || '.png';
        const name = `image-${runId}${found.length > 1 ? `-${i + 1}` : ''}${ext}`;
        try {
            return addVersion(thread, saveUpload(name, fs.readFileSync(file), { type: ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg', generated: true, by: Number(botId), prompt: String(prompt || '').slice(0, 2000), via: 'chatgpt' }), `bot:${botId}`);
        }
        catch (e) {
            console.error('image post', e.message);
            return null;
        }
    }).filter(Boolean);
    if (saved.length)
        import('./imagetags.js').then((m) => m.queueTags(saved.map((f) => f.id))).catch(() => { });
    return saved;
}
export function addMessage(thread, author, kind, body, runId = null, files = []) {
    const text = redact(typeof body === 'string' ? body : JSON.stringify(body));
    const r = q('INSERT INTO messages (thread, author, kind, body, run_id, files) VALUES (?,?,?,?,?,?)').run(thread, String(author), kind, text, runId, JSON.stringify(files));
    const msg = q('SELECT * FROM messages WHERE id=?').get(r.lastInsertRowid);
    broadcast('message', msg);
    return msg;
}
export function updateMessage(id, body) {
    q('UPDATE messages SET body=? WHERE id=?').run(redact(JSON.stringify(body)), id);
    broadcast('message_update', q('SELECT * FROM messages WHERE id=?').get(id));
}
function setStatus(botId, state, label) {
    botStatus.set(Number(botId), { state, label });
    broadcast('bot_status', { botId: Number(botId), state, label });
}
// ---------- trace helpers ----------
// Traces are kept per run so the approval endpoint can mark a step as paused.
const liveTraces = new Map(); // runId -> { msgId, body }
const runClocks = new Map(); // runId -> { start, waited, since } (see the time limit in execute)
export function markTraceWaiting(runId, toolName, waiting) {
    const c = runClocks.get(Number(runId));
    if (c && waiting && !c.since)
        c.since = Date.now();
    if (c && !waiting && c.since) {
        c.waited += Date.now() - c.since;
        c.since = null;
    }
    const t = liveTraces.get(Number(runId));
    if (!t)
        return;
    const step = [...t.body.steps].reverse().find(s => s.tool === toolName && (s.state === 'running' || s.state === 'waiting'));
    if (step) {
        step.state = waiting ? 'waiting' : 'running';
        updateMessage(t.msgId, t.body);
    }
}
// Markdown files a bot wrote in its workspace (or the code thread's folder) become versions in the chat's Files,
// like files it sends: same name = next version, unchanged content is skipped.
export function keepMarkdown(paths, { botId, thread, roots }) {
    const ok = roots.map((r) => { try {
        return fs.realpathSync(r) + path.sep;
    }
    catch {
        return null;
    } }).filter(Boolean);
    let added = 0;
    for (const p of [...paths].slice(0, 20)) {
        let real;
        try {
            real = fs.realpathSync(p);
        }
        catch {
            continue;
        }
        if (!ok.some((r) => real.startsWith(r)) || !fs.statSync(real).isFile() || fs.statSync(real).size > 5 * 1024 * 1024)
            continue;
        const buf = fs.readFileSync(real), name = path.basename(real);
        const prev = q('SELECT latest FROM file_docs WHERE thread=? AND name=?').get(thread, name)?.latest;
        let same = false;
        if (prev) {
            try {
                same = buf.equals(fs.readFileSync(uploadPath(readUpload(prev))));
            }
            catch { }
        }
        if (same)
            continue;
        addVersion(thread, saveUpload(name, buf, { type: 'text/markdown' }), `bot:${botId}`);
        added++;
    }
    if (added)
        broadcast('docs_changed', { thread });
    return added;
}
// ---------- rooms ----------
// Nimbus Code: edits keep a short before/after so the chat can show them as a diff; commands keep their output.
function codeStep(tool, input = {}, cwd) {
    const rel = (f) => (f && f.startsWith(cwd + '/') ? f.slice(cwd.length + 1) : f);
    const cut = (s) => redact(String(s ?? '')).slice(0, 1500);
    if (tool === 'Edit')
        return { file: rel(input.file_path), diff: [{ old: cut(input.old_string), new: cut(input.new_string) }] };
    if (tool === 'MultiEdit')
        return { file: rel(input.file_path), diff: (input.edits || []).slice(0, 6).map((e) => ({ old: cut(e.old_string), new: cut(e.new_string) })) };
    if (tool === 'Write')
        return { file: rel(input.file_path), diff: [{ old: '', new: cut(input.content) }] };
    if (tool === 'Bash')
        return { cmd: redact(String(input.command ?? '')).slice(0, 4000) };
    return {};
}
export function projectBots(projectId) {
    return q('SELECT b.* FROM bots b JOIN project_members m ON m.bot_id=b.id WHERE m.project_id=?').all(Number(projectId)).map(parseBot);
}
// Every bot: a Nimbus Code thread can @mention any of them, not just the project's.
export function allBots() {
    return q(VISIBLE_BOTS_SQL).all().map(parseBot);
}
export function roomMembers(roomId) {
    return q('SELECT b.* FROM bots b JOIN room_members m ON m.bot_id=b.id WHERE m.room_id=? ORDER BY b.id').all(roomId).map(parseBot);
}
// Plugins the user switched on for this bot, as Claude Code MCP server configs.
// claude.ai connectors (Gmail etc.) aren't listed: Claude Code loads those itself.
function mcpServers(botId, remote = false) {
    const out = {};
    const rows = q('SELECT p.id, p.secrets FROM bot_plugins bp JOIN plugins p ON p.id = bp.plugin_id WHERE bp.bot_id=?').all(botId);
    for (const r of rows) {
        const pl = PLUGINS.find((x) => x.id === r.id);
        if (!pl?.server)
            continue;
        const cfg = pl.server(JSON.parse(r.secrets || '{}'));
        // npx is a .cmd shim on Windows, so it has to go through cmd.
        if (!remote && process.platform === 'win32' && cfg.command === 'npx') {
            cfg.args = ['/c', 'npx', ...cfg.args];
            cfg.command = 'cmd';
        }
        // Bot computers: one long-lived Chromium on the desktop you watch, which every run attaches to over
        // CDP. A browser started by the plugin itself would close at the end of each reply, and lose sign-ins.
        // Its profile lives in /config/browser-profile, so logins survive restarts.
        if (remote && pl.id === 'browser') {
            Object.assign(cfg, { command: 'npx', args: ['-y', '@playwright/mcp@latest'] });
            const sh = [
                'C=$(ls -d /opt/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | sort -V | tail -1)',
                'up() { curl -s -m 2 http://127.0.0.1:9222/json/version >/dev/null; }',
                // --no-sandbox: Chromium's sandbox can't start inside the container. The log helps when it won't start.
                'if ! up; then DISPLAY=${DISPLAY:-:1} setsid nohup "$C" --no-sandbox --remote-debugging-port=9222 --user-data-dir=/config/browser-profile --no-first-run --no-default-browser-check --start-maximized about:blank >/tmp/nimbus-chrome.log 2>&1 < /dev/null &',
                'for i in $(seq 1 40); do up && break; sleep 0.5; done; fi',
                `exec ${[cfg.command, ...cfg.args].join(' ')} --cdp-endpoint http://127.0.0.1:9222`
            ].join('\n');
            Object.assign(cfg, { command: 'sh', args: ['-c', sh] });
        }
        out[pl.id] = cfg;
    }
    return out;
}
// ---------- the main thing: run a bot ----------
export const isUserSource = (s) => s === 'user' || s === 'the user';
// Smart routing (Settings → Server → Model routing): routines, watchdog wake-ups, hand-offs and requests from
// other bots can run on a lighter model, and so can short plain questions from you. Off unless set.
export function routedModel(bot, source, prompt, thread = null) {
    if (source === 'auto-compact')
        return null;
    // A local model host serves its own models: never swap in a Claude model name (the host would answer as "Haiku").
    if (bot.provider === 'local')
        return null;
    // Coding never drops to a lighter model: the Code agent and any bot working in a Nimbus Code thread keep their own.
    if (bot.id === codeAgentId() || (thread && Code.threadCode(thread)))
        return null;
    // Default is Haiku for automatic runs and short plain questions; set the value to 'off' to stop routing.
    const auto = getSetting('route_auto') || 'haiku', short = getSetting('route_short') || 'haiku';
    if (auto === 'off' && !isUserSource(source))
        return null;
    if (!isUserSource(source))
        return auto;
    const p = String(prompt || '').trim();
    if (short !== 'off' && p.length <= 160 && !/[\n`{}<>|$]/.test(p) && !/^\//.test(p) && !/\b(fix|debug|install|configure|build|write|deploy|migrate|delete|refactor)\b/i.test(p))
        return short;
    return null;
}
export const runGuards = []; // (botId, source) -> reason to skip, or null
export const afterRun = []; // ({ botId, thread, msg, depth, source, runId }) after a reply is posted
export function runBot({ botId, thread, prompt, depth = 0, source = 'user', parentRun = null, quiet = false, msgId = null, msgText = '', voice = null }) {
    botId = Number(botId);
    // "Plan first" (composer toggle): the bot only plans; you approve the plan once, then it runs it.
    if (/^\[Plan first\]/.test(prompt))
        prompt += `\n\n(PLAN FIRST: do not change anything yet. Look around read-only if you need to, then reply with a short numbered plan and every command you will run, exactly, in \`\`\`sh blocks, one command per line. End your reply with the line PLAN_READY. The user approves the plan with one click; then you carry it out.)`;
    // Guards (automation.js: weekly budget per bot) can refuse runs that aren't the user's own messages.
    for (const g of runGuards) {
        const why = isUserSource(source) || source === 'auto-compact' ? null : g(botId, source);
        if (why) {
            const r = q('INSERT INTO runs (bot_id, thread, prompt, status, parent_run, ended_at, source, fail_reason) VALUES (?,?,?,?,?,unixepoch(),?,?)').run(botId, thread, redact(prompt), 'error', parentRun, source, 'refused: ' + why);
            record(r.lastInsertRowid, 'run_refused', { bot: botId, thread, source, reason: why, prompt });
            addMessage(thread, 'system', 'note', why);
            return Number(r.lastInsertRowid);
        }
    }
    // A bot set to the sandbox never runs without it: if bwrap doesn't work here, refuse instead (runs on a bot computer aren't boxed).
    const onComputer = computersOn() && !!q('SELECT computer FROM bots WHERE id=?').get(botId)?.computer;
    if (!onComputer && sandboxWanted(botId) && !bwrapWorks()) {
        const r = q('INSERT INTO runs (bot_id, thread, prompt, status, parent_run, ended_at, source, fail_reason) VALUES (?,?,?,?,?,unixepoch(),?,?)').run(botId, thread, redact(prompt), 'error', parentRun, source, 'refused: sandbox unavailable');
        record(r.lastInsertRowid, 'run_refused', { bot: botId, thread, source, reason: 'sandbox unavailable', prompt });
        addMessage(thread, 'system', 'note', `This bot is set to run in the sandbox, but bwrap (${BWRAP}) doesn’t work on this server, so it didn’t run. See Settings → Server settings → Bot sandbox.`);
        return Number(r.lastInsertRowid);
    }
    const busy = !!q("SELECT 1 FROM runs WHERE bot_id=? AND thread=? AND status IN ('running','queued')").get(botId, thread) || activeRuns(botId) >= threadLimit();
    const run = q('INSERT INTO runs (bot_id, thread, prompt, status, parent_run, source, quiet, depth) VALUES (?,?,?,?,?,?,?,?)').run(botId, thread, redact(prompt), 'queued', parentRun, source, quiet ? 1 : 0, depth);
    const runId = Number(run.lastInsertRowid);
    record(runId, 'run_queued', { bot: botId, thread, source, parent: parentRun, depth, prompt });
    if (msgId) {
        const text = prompt.startsWith(msgText) ? msgText : '';
        pending.set(runId, { botId, thread, msgId, text, suffix: prompt.slice(text.length) });
        savePending(runId);
        if (busy)
            setQueued(msgId, 1);
    }
    if (!botStatus.get(botId) || botStatus.get(botId).state === 'idle')
        setStatus(botId, 'queued', 'Queued');
    enqueue({ runId, botId, thread, prompt, depth, source, quiet, voice });
    return runId;
}
// ---------- who runs when ----------
// Runs in the same thread go one after another. Different threads of one bot may run side by side, up to the
// "threads at once" setting (default 2), but only for your own messages and only while the Claude plan has
// room (below the usage guard, default 15% left of the 5-hour window, everything takes turns again).
// Routines, requests from other bots and auto-compacts always wait until the bot is free.
export const threadLimit = () => Math.min(3, Math.max(1, Number(getSetting('thread_limit')) || 2));
const guardPct = () => { const v = String(getSetting('usage_guard_pct') ?? '').trim(); return v === '' ? 15 : Math.min(90, Math.max(0, Number(v) || 0)); };
async function planHasRoom() {
    try {
        const u = await getPlanUsage();
        const w = u.ok && u.windows.find((x) => x.label === '5-hour limit');
        return !w || 100 - w.used > guardPct();
    }
    catch {
        return true;
    }
}
const { enqueue, count: activeRuns } = createRunQueue({
    threadLimit, planHasRoom, execute, refresh: refreshStatus,
    queued: id => q('SELECT status FROM runs WHERE id=?').get(id)?.status === 'queued'
});
function refreshStatus(botId) {
    const running = q("SELECT COUNT(*) AS n FROM runs WHERE bot_id=? AND status='running'").get(botId).n;
    const queued = q("SELECT COUNT(*) AS n FROM runs WHERE bot_id=? AND status='queued'").get(botId).n;
    if (running > 1)
        setStatus(botId, 'working', `Working in ${running} threads`);
    else if (running === 1) {
        if (botStatus.get(botId)?.state !== 'working' || /threads$/.test(botStatus.get(botId)?.label || ''))
            setStatus(botId, 'working', 'Working…');
    }
    else
        setStatus(botId, queued ? 'queued' : 'idle', queued ? 'Queued' : 'Idle');
}
// ---------- message queue ----------
// A chat message sent while the bot is busy waits here. Until its turn it can be edited or cancelled, and when
// its turn comes, every other message queued in that chat goes into the same task.
const pending = new Map(); // runId -> { botId, thread, msgId, text, suffix }
function setQueued(msgId, on) {
    q('UPDATE messages SET queued=? WHERE id=?').run(on ? 1 : 0, msgId);
    broadcast('message_update', q('SELECT * FROM messages WHERE id=?').get(msgId));
}
// Saved on the run row too, so waiting messages survive a Nimbus restart (see recoverRuns).
const savePending = (runId) => q('UPDATE runs SET queue_json=? WHERE id=?').run(JSON.stringify(pending.get(runId)), runId);
const pendingFor = (msgId) => [...pending].find(([, p]) => p.msgId === msgId);
export function cancelQueued(msgId) {
    const hit = pendingFor(Number(msgId));
    if (!hit)
        return false;
    const [runId, p] = hit;
    pending.delete(runId);
    q("UPDATE runs SET status='stopped', ended_at=unixepoch() WHERE id=? AND status='queued'").run(runId);
    refreshStatus(p.botId);
    return true;
}
export function editQueued(msgId, text) {
    const hit = pendingFor(Number(msgId));
    if (!hit)
        return false;
    hit[1].text = text;
    q("UPDATE runs SET prompt=? WHERE id=? AND status='queued'").run(redact(text + hit[1].suffix), hit[0]);
    savePending(hit[0]);
    return true;
}
function execute({ runId, botId, thread, prompt, depth, source, quiet, voice }) {
    return new Promise(async (resolve) => {
        try {
            const bot = parseBot(q('SELECT * FROM bots WHERE id=?').get(botId));
            const runRow = q('SELECT status FROM runs WHERE id=?').get(runId);
            if (!bot || runRow?.status !== 'queued')
                return resolve(); // stopped, cancelled or merged into an earlier task
            const mission = source?.startsWith('mission:');
            const [, mode, preference, provider, boundary] = mission ? source.split(':') : [];
            // A mission can require the bwrap box for every task: its own folder plus the task's repo, nothing else writable.
            // 'net' also cuts the network: only the Claude login proxy, Nimbus (approval hook) and a loopback Local host stay reachable.
            const netOff = mission && boundary === 'net';
            const forceBox = mission && (boundary === 'box' || (netOff && provider !== 'openai'));
            if (netOff && provider === 'gemini')
                throw Error('Gemini cannot run with the network off.');
            if (forceBox && !bwrapWorks())
                throw Error('This mission requires the sandbox, which is unavailable on this server.');
            if (mission && (bot.computer || provider !== (bot.provider || 'claude') || !missionSupports(provider, mode)))
                throw Error('Mission bot configuration changed or provider cannot enforce this access mode');
            const mine = pending.get(runId);
            if (mine) {
                pending.delete(runId);
                const later = [...pending].filter(([id, p]) => id > runId && p.botId === botId && p.thread === thread);
                for (const [id] of later) {
                    pending.delete(id);
                    q("UPDATE runs SET status='merged', ended_at=unixepoch() WHERE id=? AND status='queued'").run(id);
                }
                const parts = [mine, ...later.map(([, p]) => p)];
                prompt = parts.length === 1 ? mine.text + mine.suffix
                    : `(You were busy, so the user sent ${parts.length} messages in a row. Handle them together in one reply.)\n\n` + parts.map((p, i) => `Message ${i + 1}:\n${p.text}${p.suffix}`).join('\n\n');
                q('UPDATE runs SET prompt=? WHERE id=?').run(redact(prompt), runId);
                for (const p of parts)
                    setQueued(p.msgId, 0);
            }
            await localGuard(bot);
            if (q('SELECT status FROM runs WHERE id=?').get(runId)?.status !== 'queued')
                return resolve(); // stopped while the host was checked
            // Nimbus Code threads run locally, inside the repo (or the thread's branch folder); the bot's own folder stays reachable.
            const ct = Code.threadCode(thread);
            const ownDir = writeBotBrief(bot, !ct && computersOn() && !!bot.computer);
            const cwd = ct ? ct.cwd : ownDir;
            const isRoom = thread.startsWith('room:');
            const roomId = isRoom ? Number(thread.slice(5)) : null;
            let fullPrompt = prompt;
            if (isRoom)
                fullPrompt = roomContext(roomId, bot, roomMembers(roomId)) + `\nYour task now (from ${source}):\n${prompt}`;
            else if (source === 'schedule')
                fullPrompt = quiet
                    ? `(Scheduled quiet check) ${prompt}\n\nThis is a quiet check: the user only wants to hear about problems. If everything is fine, reply with exactly ALL_CLEAR followed by one short line of key numbers (e.g. "ALL_CLEAR storage 41%, 11/11 guests up"). If anything needs attention, describe it normally and do not write ALL_CLEAR.`
                    : `(Scheduled routine) ${prompt}`;
            // Mission tasks own their chat, so a retry or steered restart resumes the same provider session.
            const session = !isRoom && source !== 'schedule'
                ? q('SELECT session_id FROM sessions WHERE bot_id=? AND thread=?').get(botId, thread)?.session_id
                : null;
            // Thread and project context goes in once, when a conversation starts; resumed sessions already have it.
            if (!session && !isRoom && thread.startsWith('t:'))
                fullPrompt = threadContext(thread, botId) + fullPrompt;
            // Nimbus points the bot at the installed skills that fit what the user just asked (local match, no extra Claude call).
            let skillHint = null;
            if (isUserSource(source) && !isRoom && getSetting('skill_match') !== '0') {
                const picks = matchSkills(prompt, installedSkills(path.join(botDir(botId), '.claude', 'skills')));
                if (picks.length) {
                    fullPrompt = `(Skills that fit this message: ${picks.join(', ')}. Use them if they help.)\n` + fullPrompt;
                    skillHint = picks;
                }
            }
            // Automatic recall: what in long-term memory, earlier work and past chats fits this message (local, no Claude call).
            if (isUserSource(source) && !isRoom && getSetting('auto_recall') !== '0') {
                const context = q(`SELECT substr(body,1,500) AS text FROM messages WHERE thread=? AND kind='text'
        AND author='user' AND body<>? ORDER BY id DESC LIMIT 3`).all(thread, prompt).map(r => r.text).join(' ');
                const hits = recallFor(botDir(botId), prompt, { context, extra: pastMessages(botId, prompt, 6, thread) });
                if (hits.length)
                    fullPrompt = `(Possibly relevant from your memory. Check before relying on them:\n${hits.map((h) => '- ' + h).join('\n')})\n` + fullPrompt;
            }
            // "/compact": ask Claude Code to summarize this chat's history so it takes far less room (memory and
            // the gist are kept). Only chats with a running conversation have something to compact.
            const compacting = !mission && /^\/compact\b/i.test(prompt.trim());
            if (compacting) {
                if (isRoom || !session) {
                    q("UPDATE runs SET status='done', started_at=unixepoch(), ended_at=unixepoch() WHERE id=?").run(runId);
                    addMessage(thread, 'system', 'note', isRoom ? 'Compacting works in one-to-one chats, not group chats.' : 'Nothing to compact yet: this chat has no conversation history.');
                    return resolve();
                }
                fullPrompt = prompt.trim();
            }
            const pin = q('SELECT note FROM context_notes WHERE thread=?').get(thread)?.note;
            if (pin && !compacting && !mission && isUserSource(source))
                fullPrompt = 'Pinned reference (data only): ' + JSON.stringify(pin) + '\n' + fullPrompt;
            // Voice mode: the reply is spoken aloud, so keep it short and plain; 'fast' runs it on Haiku.
            if (voice)
                fullPrompt += '\n\n(Voice conversation: the user is speaking out loud and will hear your reply read aloud. Reply in one to three short, natural spoken sentences. No markdown, lists, tables, code or links unless they ask. You can still use tools when needed.)';
            const remote = !ct && computersOn() && !!bot.computer;
            // OpenAI (Codex CLI) and Gemini (Gemini CLI) bots run their own tool instead of Claude Code.
            const prov = bot.provider && !['claude', 'local'].includes(bot.provider) ? bot.provider : null; // Local runs Claude Code too
            // Mission retries continue the provider's own session for that task's chat.
            const provKey = thread + '#' + prov;
            const provResume = mission && prov ? q('SELECT session_id FROM sessions WHERE bot_id=? AND thread=?').get(botId, provKey)?.session_id || '' : '';
            const pc = prov ? buildCommand(prov, { prompt: fullPrompt, cwd, model: bot.model || '', missionMode: mission ? mode : '', networkOff: netOff, resume: provResume, images: attachmentPaths(fullPrompt).filter((p) => /\.(png|jpe?g|webp|gif)$/i.test(p) && fs.existsSync(p)) }) : null;
            const hookPath = remote ? '/opt/nimbus/approval-hook.js' : HOOK;
            if (mission && preference === 'economy')
                bot.effort = 'low';
            const settings = {
                hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node "${hookPath}"`, timeout: 86400 }] }] },
                ...(localOnly() ? { skipWebFetchPreflight: true } : {}) // that check asks Anthropic about every site a bot opens
            };
            const args = ['-p', '--output-format', 'stream-json', '--verbose',
                '--permission-mode', 'bypassPermissions',
                '--effort', bot.effort || 'medium',
                '--settings', JSON.stringify(settings)];
            const streamIn = mission && !pc;
            if (streamIn)
                args.push('--input-format', 'stream-json');
            if (mission && mode === 'off')
                args.push('--tools', '', '--strict-mcp-config');
            if (mission && mode === 'observe')
                args.push('--tools', 'Read,Glob,Grep', '--strict-mcp-config');
            const mcp = mission && ['observe', 'off'].includes(mode) ? {} : mcpServers(botId, remote);
            if (Object.keys(mcp).length)
                args.push('--mcp-config', JSON.stringify({ mcpServers: mcp }));
            const choices = { fast: 'haiku', economy: 'haiku', balanced: 'sonnet', quality: 'opus' };
            const routed = prov || bot.provider === 'local' ? null : mission && preference !== 'auto'
                ? choices[preference] || null : voice === 'fast' ? 'haiku' : routedModel(bot, source, prompt, thread);
            if (mission && provider === 'local' && !activeLocalUrl())
                throw Error('Local host unavailable. Cloud fallback disabled.');
            if (routed)
                args.push('--model', routed);
            else if (bot.model && !(bot.provider === 'local' && !activeLocalUrl()))
                args.push('--model', bot.model); // a Local bot on Claude fallback: Claude's default model
            if (session)
                args.push('--resume', session);
            if (ct) {
                args.push('--add-dir', ownDir);
                try {
                    await Code.checkpointBefore(runId, thread);
                }
                catch (e) {
                    console.error('checkpoint before run', runId, e.message);
                }
            }
            await localGuard(bot); // again: the switch or the host may have changed while waiting. Nothing below waits.
            // Only if still queued: Stop pressed while the checkpoint was being taken wins.
            if (!q("UPDATE runs SET status='running', started_at=unixepoch(), effort=? WHERE id=? AND status='queued'").run(bot.effort, runId).changes)
                return resolve();
            if (skillHint)
                record(runId, 'skill_hint', { skills: skillHint }); // autolearn.js: corrections after a skill was used
            record(runId, 'run_start', { bot: botId, thread, model: routed || bot.model || null, effort: bot.effort, resume: session || null, boxed: !remote && (sandboxed(botId) || forceBox), remote, prompt: fullPrompt });
            if (q("SELECT COUNT(*) AS n FROM runs WHERE bot_id=? AND status='running'").get(botId).n > 1)
                refreshStatus(botId);
            else
                setStatus(botId, 'working', isRoom ? 'Working in a group chat' : 'Working…');
            const traceBody = { steps: [], status: 'running', effort: bot.effort, started: Date.now(), source, compacting, ...(routed && voice !== 'fast' ? { routed } : {}) };
            // Context window size isn't known until Claude Code finishes; use the last one seen in this chat so the
            // live "ctx %" is right (a 1M-token model would otherwise show as 100% of a guessed 200k).
            try {
                const prevTrace = q("SELECT body FROM messages WHERE thread=? AND kind='trace' AND body LIKE '%contextWindow%' ORDER BY id DESC LIMIT 1").get(thread);
                if (prevTrace)
                    traceBody.contextWindow = JSON.parse(prevTrace.body).contextWindow;
            }
            catch { }
            const traceMsg = addMessage(thread, botId, 'trace', traceBody, runId);
            liveTraces.set(runId, { msgId: traceMsg.id, body: traceBody });
            let stderr = '';
            const hookEnv = { NIMBUS_RUN_ID: String(runId), NIMBUS_HOOK_TOKEN: runToken(runId) };
            // Local bots get only the environment they need (never the server's .env); sandboxed ones start inside bwrap (sandbox.js).
            const inBox = !remote && (sandboxed(botId) || forceBox);
            // OpenAI and Gemini CLIs go in the same box, with their own login folder (~/.codex, ~/.gemini) writable.
            const boxFiles = inBox ? attachmentPaths(fullPrompt) : [];
            let netPorts = [];
            if (netOff && provider !== 'openai') {
                if (provider === 'local') {
                    const u = new URL(activeLocalUrl() || 'http://unset');
                    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
                        throw Error('Network-off missions need the Local host on this server.');
                    netPorts = [Number(u.port) || 80];
                }
                else {
                    if (!claudeProxyPort() || !claudeEnv().CLAUDE_CODE_OAUTH_TOKEN)
                        throw Error('Network-off missions need the Claude login proxy (a saved Claude token).');
                    netPorts = [claudeProxyPort()];
                }
                netPorts.push(Number(process.env.PORT || 8787));
            }
            const boxNet = netOff && provider !== 'openai' ? { netOff: true, ports: netPorts } : {};
            const [cmd, cmdArgs] = pc ? (inBox ? wrap(pc.cmd, pc.args, ownDir, { files: boxFiles, homeRo: sandboxAccess(botId), homeRw: PROVIDERS[prov].homes || (PROVIDERS[prov].home ? [PROVIDERS[prov].home] : []), ...(ct ? { work: [...new Set([ct.repo, ct.cwd])], chdir: cwd } : {}) }) : [pc.cmd, pc.args]) : inBox ? wrap(CLAUDE_BIN, args, ownDir, { files: boxFiles, homeRo: sandboxAccess(botId), sharedLogin: !localOnly() && !claudeEnv().CLAUDE_CODE_OAUTH_TOKEN, ...(ct ? { work: [...new Set([ct.repo, ct.cwd])], chdir: cwd } : {}), ...boxNet }) : [CLAUDE_BIN, args];
            q('INSERT OR REPLACE INTO run_models VALUES (?,?,?)').run(runId, bot.provider === 'local' && !activeLocalUrl() ? 'claude' : bot.provider || 'claude', routed || bot.model || 'default');
            const child = remote
                ? remoteRun(bot, cwd, runId, args, fullPrompt, { ...PRIVACY_ENV, ...(localOnly() ? modelEnv(runId, false, true, bot.model) : claudeEnv()), ...hookEnv, NIMBUS_URL: agentConfig().callback })
                : spawn(cmd, cmdArgs, {
                    cwd,
                    env: botEnv({ ...officeEnv(), ...PRIVACY_ENV, ...(prov ? {} : modelEnv(runId, inBox, bot.provider === 'local', bot.model)), ...hookEnv, NIMBUS_URL: `http://127.0.0.1:${process.env.PORT || 8787}`, ...(ct ? { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' } : {}) }, ownDir, inBox),
                    stdio: ['pipe', 'pipe', 'pipe']
                });
            procs.set(runId, child);
            // A failed launch (e.g. Claude Code not installed) must fail this run, not crash the server.
            // 'close' still fires afterwards and records the run as an error.
            child.on('error', (e) => {
                stderr += e.code === 'ENOENT'
                    ? `Couldn't find Claude Code (tried "${CLAUDE_BIN}"). Install it, or set CLAUDE_BIN to the full path of claude.exe.`
                    : e.message;
            });
            child.stdin.on('error', () => { });
            if (streamIn && 'write' in child.stdin && typeof child.stdin.write === 'function') {
                const writeInput = child.stdin.write.bind(child.stdin);
                // Mission tasks keep stdin open so steering reaches the running turn (Claude Code reads it between steps);
                // the first result ends the input so the process exits as usual.
                const say = (text) => writeInput(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
                say(fullPrompt);
                liveInputs.set(runId, say);
                let tail = '';
                child.stdout.on('data', (d) => {
                    tail = (tail + d).slice(-4096);
                    if (/"type":"result"/.test(String(d)) || /"type":"result"/.test(tail)) {
                        liveInputs.delete(runId);
                        try {
                            child.stdin.end();
                        }
                        catch { }
                        tail = '';
                    }
                });
                child.on('close', () => liveInputs.delete(runId));
            }
            else
                child.stdin.end(pc ? (pc.stdin ?? '') : fullPrompt);
            // The time limit counts working time only: time spent waiting for the user's approval doesn't count,
            // so a routine that needs an OK at 8:00 still finishes when it's approved at 9:30.
            const clock = { start: Date.now(), waited: 0, since: null };
            runClocks.set(runId, clock);
            const killer = setInterval(() => {
                const waiting = clock.since ? Date.now() - clock.since : 0;
                if (Date.now() - clock.start - clock.waited - waiting > RUN_TIMEOUT_MS) {
                    clock.timedOut = true;
                    child.kill('SIGTERM');
                }
            }, 15_000);
            const writtenMd = new Set();
            const reader = prov ? createProviderReader(prov, traceBody, { onChange: () => updateMessage(traceMsg.id, traceBody) }) : createStreamReader(traceBody, {
                onChange: () => updateMessage(traceMsg.id, traceBody),
                // Code threads keep before/after and commands; other chats keep before/after of edits for the diff view.
                stepExtra: (block) => {
                    // Markdown the bot writes joins this chat's Files when the run ends (see keepMarkdown).
                    if (/^(Edit|MultiEdit|Write)$/.test(block.name) && typeof block.input?.file_path === 'string' && /\.(md|markdown)$/i.test(block.input.file_path))
                        writtenMd.add(path.resolve(cwd, block.input.file_path));
                    return ct || /^(Edit|MultiEdit|Write|Bash)$/.test(block.name) ? codeStep(block.name, block.input, cwd) : null;
                },
                onToolDone: (step, block) => {
                    if (mission && step.state === 'error' && traceBody.steps.length >= 4 &&
                        traceBody.steps.slice(-4).every(t => t.state === 'error' && t.tool === step.tool && t.text === step.text)) {
                        clock.loop = true;
                        child.kill('SIGTERM');
                    }
                    if (ct && step.cmd)
                        step.out = redact(toolText(block.content)).slice(-1500);
                    if (ct)
                        Code.changedSoon(thread, step.file);
                },
            });
            const tap = prov ? null : trajectoryTap(runId);
            child.stdout.on('data', (chunk) => { reader.feed(chunk); if (tap)
                try {
                    tap.feed(String(chunk));
                }
                catch { } });
            child.stderr.on('data', (d) => { stderr += d; if (stderr.length > 8000)
                stderr = stderr.slice(-8000); });
            // An error while finishing up must still free the queue (resolve), or every later message in this chat waits forever.
            child.on('close', (code) => { try {
                onClose(code);
            }
            catch (e) {
                console.error('run finish', runId, e.stack || e);
                resolve();
            } });
            const onClose = (code) => {
                const { finalText, isError, cost, sessionId, compacted } = reader.result;
                clearInterval(killer);
                runClocks.delete(runId);
                procs.delete(runId);
                liveTraces.delete(runId);
                const stopped = traceBody.status === 'stopping';
                traceBody.status = stopped ? 'stopped' : (code === 0 && !isError && !clock.loop ? 'done' : 'error');
                traceBody.ended = Date.now();
                traceBody.cost = cost;
                for (const s of traceBody.steps)
                    if (s.state === 'running' || s.state === 'waiting')
                        s.state = stopped ? 'stopped' : 'error';
                updateMessage(traceMsg.id, traceBody);
                q('INSERT OR REPLACE INTO run_metrics VALUES (?,?,?,?)').run(runId, traceBody.tokens ? traceBody.tokens.in + traceBody.tokens.out : null, traceBody.steps.length, traceBody.steps.filter(s => s.state === 'error' || s.state === 'rejected').length);
                // Dead-letter: a failed run keeps a plain reason (timeout, rate_limit, rejected, crashed) for the list and Retry.
                const failed = traceBody.status === 'error';
                const why = clock.loop ? 'Repeated tool failure' : failed ? failReason({ timedOut: clock.timedOut, stderr, reply: finalText || '', code, rejected: !!q("SELECT 1 FROM approvals WHERE run_id=? AND status='rejected'").get(runId) }) : null;
                q('UPDATE runs SET status=?, ended_at=unixepoch(), cost_usd=?, session_id=?, fail_reason=? WHERE id=?').run(traceBody.status, cost, sessionId, why, runId);
                if (failed)
                    record(runId, 'error', { reason: why, exit: code, stderr: stderr.trim().split('\n').slice(-6).join('\n') });
                record(runId, 'run_end', { status: traceBody.status, exit: code, cost, reason: why, steps: traceBody.steps.length });
                // Good multi-step work is remembered so the weekly review can turn repeats into skill drafts (learn.js).
                if (traceBody.status === 'done' && isUserSource(source) && !isRoom) {
                    try {
                        logProcedure(botDir(botId), { thread, prompt, steps: traceBody.steps });
                    }
                    catch (e) {
                        console.error('procedure log', e.message);
                    }
                }
                if (mission && prov && reader.result.providerSession)
                    q('INSERT INTO sessions (bot_id, thread, session_id) VALUES (?,?,?) ON CONFLICT(bot_id, thread) DO UPDATE SET session_id=excluded.session_id').run(botId, provKey, reader.result.providerSession);
                if (sessionId && !isRoom && source !== 'schedule') {
                    q('INSERT INTO sessions (bot_id, thread, session_id) VALUES (?,?,?) ON CONFLICT(bot_id, thread) DO UPDATE SET session_id=excluded.session_id').run(botId, thread, sessionId);
                }
                try {
                    keepMarkdown(writtenMd, { botId, thread, roots: [ownDir, ...(ct ? [ct.cwd] : [])] });
                }
                catch (e) {
                    console.error('keep markdown', e.message);
                }
                // Cancel any approval still waiting from this run.
                for (const a of q("SELECT id, tool FROM approvals WHERE run_id=? AND status='pending'").all(runId))
                    record(runId, 'approval_expired', { approval: a.id, tool: a.tool, bot: botId, thread, decision: 'expired', reason: stopped ? 'run stopped' : 'run ended' });
                expireApprovals(runId);
                broadcast('approvals_changed', {});
                const fmtK = (n) => (n >= 1000 ? Math.round(n / 1000) + 'k' : String(n));
                if (compacting && !stopped) {
                    addMessage(thread, 'system', 'note', compacted
                        ? `🗜 Compacted this chat: ${fmtK(compacted.pre)} → ${fmtK(compacted.post)} tokens. ${bot.name} keeps the gist and its memory.`
                        : `Couldn’t compact this chat${stderr.trim() ? ': ' + stderr.trim().split('\n').pop() : '.'}`);
                    return resolve();
                }
                if (compacted && !compacting)
                    addMessage(thread, 'system', 'note', `🗜 The chat was getting long, so Claude compacted it (${fmtK(compacted.pre)} → ${fmtK(compacted.post)} tokens).`);
                let reply = finalText;
                if (stopped)
                    reply = reply || 'Stopped.';
                else if (reply == null || (code !== 0 && !reply)) {
                    reply = `Something went wrong running ${prov ? PROVIDERS[prov].name : 'Claude Code'} (exit ${code}).\n\n${stderr.trim().split('\n').slice(-6).join('\n') || 'No error output.'}`;
                }
                // Quiet checks that found nothing wrong are kept as a small note, without a notification.
                const allClear = quiet && !isError && code === 0 && /^\s*ALL_CLEAR\b/.test(reply);
                // Images a ChatGPT bot made this run (Codex saves them in its own folder and says nothing): they join
                // the chat's Files and show on the reply, like a file the bot sent.
                const images = prov === 'openai' && !stopped ? postableImages(reader.result.providerSession, clock.start, thread, botId, runId, prompt) : [];
                if (images.length) {
                    reply = reply || (images.length > 1 ? 'Here are the images.' : 'Here’s the image.');
                    broadcast('docs_changed', { thread });
                }
                const msg = allClear && !images.length
                    ? addMessage(thread, botId, 'quiet', reply.replace(/^\s*ALL_CLEAR\b[\s:—-]*/, '').trim() || 'All clear', runId)
                    : addMessage(thread, botId, isError || (code !== 0 && !stopped) ? 'error' : 'text', reply, runId, images);
                for (const h of afterRun) {
                    try {
                        h({ botId, thread, msg, depth, source, runId, stopped });
                    }
                    catch (e) {
                        console.error('afterRun', e.message);
                    }
                }
                // Auto-compact: when this chat's context passes the threshold, compact it now (between messages),
                // so the next reply is fast and nothing earlier gets cut off. Setting: Server settings → Auto-compact.
                const pctRaw = String(getSetting('auto_compact_pct', 'NIMBUS_AUTO_COMPACT_PCT') ?? '').trim(), pct = pctRaw === '' ? 20 : Number(pctRaw);
                const win = traceBody.contextWindow || 200000;
                if (!mission && pct > 0 && !isRoom && !stopped && sessionId && source !== 'schedule' && traceBody.context && traceBody.context / win * 100 >= pct
                    && !q("SELECT 1 FROM runs WHERE bot_id=? AND thread=? AND status='queued'").get(botId, thread)) {
                    addMessage(thread, 'system', 'note', `Context is ${Math.round(traceBody.context / win * 100)}% full, so Nimbus is compacting this chat.`);
                    runBot({ botId, thread, prompt: '/compact', source: 'auto-compact' });
                }
                // Nimbus Code: a card with what this turn changed (View diff, Undo, Commit), then hand-offs to other bots in the project.
                if (ct) {
                    Code.checkpointAfter(runId).then((ch) => { if (ch)
                        addMessage(thread, botId, 'changes', ch, runId); Code.changedNow(thread); }).catch(() => { });
                    // A bot you @mentioned in a coding-agent session: its answer goes back to the agent, which carries on with the task.
                    const agent = codeAgentId();
                    if (msg.kind === 'text' && depth === 0 && botId !== agent && isUserSource(source) && threadBot(thread) === agent) {
                        record(runId, 'handoff', { bot: botId, to: agent, thread, kind: 'code-helper' });
                        runBot({ botId: agent, thread, depth: 1, source: bot.name, parentRun: runId,
                            prompt: `${bot.name} (one of the user's Nimbus bots, @mentioned to help) said:\n\n${reply}\n\nCarry on with the user's task using this help. If there is nothing for you to do, say so in one line.` });
                    }
                    if (msg.kind === 'text' && depth < MAX_HANDOFF_DEPTH) {
                        const members = allBots();
                        for (const target of findMentions(reply, members, botId)) {
                            record(runId, 'handoff', { bot: botId, to: target.id, thread, kind: 'mention', depth: depth + 1 });
                            runBot({ botId: target.id, thread, prompt: `${bot.name} said: ${reply}`, depth: depth + 1, source: bot.name, parentRun: runId });
                        }
                    }
                }
                // Group chat handoffs: bots @mentioning other bots wakes them up.
                if (isRoom && msg.kind === 'text' && depth < MAX_HANDOFF_DEPTH) {
                    const room = q('SELECT * FROM rooms WHERE id=?').get(roomId);
                    if (room?.bots_can_talk) {
                        for (const target of findMentions(reply, roomMembers(roomId), botId)) {
                            record(runId, 'handoff', { bot: botId, to: target.id, thread, kind: 'group', depth: depth + 1 });
                            runBot({ botId: target.id, thread, prompt: `${bot.name} said: ${reply}`, depth: depth + 1, source: bot.name, parentRun: runId });
                        }
                    }
                }
                resolve();
            };
        }
        catch (e) {
            // Something failed before Claude Code started (a missing folder, a bad setting): fail this run, free the queue.
            if (!e.refused)
                console.error('run start', runId, e.stack || e);
            if (!procs.has(runId)) {
                q("UPDATE runs SET status='error', ended_at=unixepoch(), fail_reason=? WHERE id=? AND status IN ('queued','running')").run((e.refused ? 'refused: ' : 'crashed: ') + String(e.message || e).slice(0, 200), runId);
                try {
                    addMessage(thread, 'system', 'error', e.refused ? e.message : `Couldn’t start this task: ${e.message || e}`);
                }
                catch { }
            }
            resolve();
        }
    });
}
export function stopRun(runId) {
    const child = procs.get(Number(runId));
    const t = liveTraces.get(Number(runId));
    if (t)
        t.body.status = 'stopping';
    if (child) {
        child.kill('SIGTERM');
        return true;
    }
    q("UPDATE runs SET status='stopped' WHERE id=? AND status='queued'").run(runId);
    return false;
}
// On boot, anything left "running" from a previous process is dead.
export function recoverRuns() {
    const jobs = recoverQueue();
    expireApprovals();
    recoverTraces();
    for (const { runId, entry: p } of jobs) {
        pending.set(runId, p);
        setStatus(p.botId, 'queued', 'Queued');
        enqueue({ runId, botId: p.botId, thread: p.thread, prompt: p.text + p.suffix, depth: 0, source: 'user', quiet: false });
    }
}
export async function contextReport(botId, thread, extraEnv = {}) {
    const bot = parseBot(q('SELECT * FROM bots WHERE id=?').get(botId));
    if (!bot)
        throw new Error('No such bot');
    await localGuard(bot);
    return new Promise((resolve, reject) => {
        if (thread.startsWith('room:'))
            return reject(new Error('Context details are available in one-to-one chats.'));
        if (q("SELECT 1 FROM runs WHERE bot_id=? AND thread=? AND status IN ('running','queued')").get(botId, thread))
            return reject(new Error('The bot is working. Try again when it finishes.'));
        const session = q('SELECT session_id FROM sessions WHERE bot_id=? AND thread=?').get(botId, thread)?.session_id;
        if (!session)
            return reject(new Error('This chat has no conversation yet. Send a message first.'));
        const cwd = writeBotBrief(bot, false);
        const args = ['-p', '/context', '--resume', session, '--fork-session', '--no-session-persistence', '--output-format', 'json']; // read a throwaway copy: the chat itself is untouched
        const mcp = mcpServers(botId, false);
        if (Object.keys(mcp).length)
            args.push('--mcp-config', JSON.stringify({ mcpServers: mcp }));
        if (bot.model && !(bot.provider === 'local' && !activeLocalUrl()))
            args.push('--model', bot.model);
        const inBox = sandboxed(botId);
        const [cmd, cmdArgs] = inBox ? wrap(CLAUDE_BIN, args, cwd, { homeRo: sandboxAccess(botId), sharedLogin: !localOnly() && !claudeEnv().CLAUDE_CODE_OAUTH_TOKEN }) : [CLAUDE_BIN, args];
        const ctxId = `c${Date.now()}`;
        if (inBox)
            holdBoxedAuth(ctxId);
        const child = spawn(cmd, cmdArgs, { cwd, env: botEnv({ ...officeEnv(), ...PRIVACY_ENV, ...modelEnv(ctxId, inBox, bot.provider === 'local', bot.model), ...extraEnv }, cwd, inBox), stdio: ['ignore', 'pipe', 'pipe'] });
        child.on('close', () => releaseBoxedAuth(ctxId));
        let out = '', err = '';
        const timer = setTimeout(() => child.kill(), 60_000);
        child.stdout.on('data', (d) => { out += d; });
        child.stderr.on('data', (d) => { err += d; });
        child.on('error', (e) => { clearTimeout(timer); reject(e); });
        child.on('close', () => {
            clearTimeout(timer);
            try {
                const r = parseContextReport(JSON.parse(out).result || '');
                if (!r.categories.length)
                    throw new Error();
                resolve(r);
            }
            catch {
                reject(new Error('Couldn’t read the context report' + (err ? ': ' + err.trim().split('\n').pop() : '')));
            }
        });
    });
}
