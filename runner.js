// Generated from src/runner.ts by npm run build. Edit the TypeScript source.
import { createRunQueue } from './run-queue.js';
import { createWarmPool } from './warm.js';
import { parseContextReport } from './context-report.js';
export { parseContextReport };
// Runs bots: starts Claude Code for each message (one run at a time per chat, a few chats at once), streams its steps
// into the chat as a live trace, handles approvals, queues, time and usage limits, and hand-offs between bots.
import { recoverQueue, recoverTraces } from './recovery.js';
import { roomContext } from './board.js';
import { findMentions } from './mentions.js';
export { findMentions };
import { createStreamReader, toolText, summarizeTool } from './stream.js';
import { buildCommand, createProviderReader, geminiConnectors, grokConnectors, PROVIDERS, GROK_PRIVACY, codexImages, missionSupports } from './providers.js';
import { saveUpload, addVersion, uploadPath, readUpload } from './files.js';
import { commandFirst } from './slash.js';
import { activeLocalUrl, localKey, contextEnv, optionsEnv, toolsLeftOut, realWindow } from './localhost.js';
import { localGuard, localOnlyEnv, HOST_DOWN, Refused } from './localonly.js';
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { BlockList, isIPv4 } from 'node:net';
import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { q, parseBot, writeBotBrief, getSetting, ASK_BOT, botDir, codeAgentId, VISIBLE_BOTS_SQL, localOnly, DATA_DIR } from './db.js';
import { installedSkills, matchSkills } from './skill-match.js';
import { packSkills, pluginSkills } from './skillpack.js';
import { logProcedure, recallFor, pastMessages } from './learn.js';
import { redact } from './redact.js';
import { modelsOf } from './chatmodels.js';
import { OTHERS, handover, getSession, saveSession, dropSession, sessionFile } from './handover.js';
import { broadcast, broadcastPatch, toViewers } from './events.js';
import { pcDone } from './pcuse.js';
import { createTracePatcher } from './tracepatch.js';
import { createLiveReply } from './livereply.js';
import { cannotResume, waitForYou, resumePrompt } from './resume.js';
import { featureOn, offMessage } from './features.js';
import { DEVTOOLS, PLUGINS } from './catalog.js';
import { studioApp, studioTool, studioStep } from './studioapps.js';
import { sandboxed, sandboxWanted, bwrapWorks, BWRAP, wrap, botEnv, sandboxAccess } from './sandbox.js';
import { claudeEnv } from './claudeauth.js';
import { DUMMY_PREFIX, claudeProxyPort } from './claudeproxy.js';
import { getPlanUsage } from './planusage.js';
import { threadContext, threadBot } from './threads.js';
import * as Code from './code.js';
import { expireApprovals } from './approvals.js';
import { record, trajectoryTap, failReason, lastEventAt } from './trajectory.js';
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
// Bots with their own computer run inside a container on a machine with Docker (deploy/computer).
// Settings saved in the app win over env vars, and changes apply without a restart.
export const agentConfig = () => ({
    url: getSetting('agent_url', 'NIMBUS_AGENT_URL').replace(/\/+$/, ''),
    token: getSetting('agent_token', 'NIMBUS_AGENT_TOKEN'),
    // How a bot's computer reaches this Nimbus server for approvals, e.g. http://192.0.2.20:8787
    callback: getSetting('callback_url', 'NIMBUS_CALLBACK_URL').replace(/\/+$/, '')
});
export const computersOn = () => featureOn('computers') && computersSetUp();
export const computersSetUp = () => { const c = agentConfig(); return !!(c.url && c.token && c.callback); };
export async function agent(path, opts = {}) {
    const { url, token } = agentConfig();
    const res = await fetch(url + path, { ...opts, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok)
        throw new Error(data.error || `Computer agent error ${res.status}`);
    return data;
}
// Looks like a child process to execute(), but the run happens on the bot's computer.
function remoteRun(bot, dir, runId, args, prompt, env, withSkills = true) {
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
                'ask-bot.mjs': fs.readFileSync(ASK_BOT, 'utf8'), 'step-in.mjs': fs.readFileSync(path.join(path.dirname(ASK_BOT), 'step-in.mjs'), 'utf8'),
                ...Object.fromEntries(['send-file.mjs', 'nimbus-finish.mjs'].map((n) => [n, fs.readFileSync(path.join(path.dirname(ASK_BOT), 'share-file.mjs'), 'utf8')])) }; // message teammates, ask the user, send files. The Stop hook has a copy of its own: a small model once emptied the one it was told about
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
            // Its skills, as plugins (skillpack.ts). Plugins' skills stay out while Connectors is off, like on this server.
            const { packs, skipped } = withSkills ? packSkills([{ name: 'nimbus', dirs: [path.join(dir, '.claude', 'skills'), path.join(os.homedir(), '.claude', 'skills')] }, ...(featureOn('connectors') ? pluginSkills() : [])]) : { packs: [], skipped: [] };
            for (const p of packs) {
                uploads[`${p.id}/skills.zip`] = p.data.toString('base64');
                args = [...args, '--plugin-dir', `/config/work/uploads/${p.id}/skills.zip`];
            }
            if (skipped.length)
                console.error(`${bot.name}'s computer: skills left out, too big:`, skipped.join(', '));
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
                child.stderr.emit('data', `Couldn't run on this bot's computer: ${e.message}. Check the machine that runs bot computers, and Settings → Bot computers.`);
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
// Bot computers on the same machine as Nimbus call from Docker's own network, not from the helper's address. That network
// counts only when the helper's address is one of this machine's, and only Docker's default bridge (docker0) does.
export function fromLocalComputer(from, helper, nets = os.networkInterfaces()) {
    if (!isIPv4(from) || (helper !== 'localhost' && !Object.values(nets).some((list) => list?.some((n) => n.address === helper))))
        return false;
    return !!nets.docker0?.some((n) => {
        if (n.family !== 'IPv4' || !n.cidr)
            return false;
        const block = new BlockList();
        block.addSubnet(n.address, Number(n.cidr.split('/')[1]), 'ipv4');
        return block.check(from);
    });
}
// The run a hook call comes from, or null. The token must check out, and the call must come from this machine or a bot computer.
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
        const helper = computersSetUp() && new URL(agentConfig().url).hostname;
        return helper && (from === helper || fromLocalComputer(from, helper)) ? Number(m[1]) : null;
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
    return /^\d+$/.test(m[1]) ? procs.has(Number(m[1])) || warm.has(Number(m[1])) : claudeLive.has(m[1]);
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
        return { ANTHROPIC_BASE_URL: url, ANTHROPIC_AUTH_TOKEN: localKey(), CLAUDE_CODE_OAUTH_TOKEN: '', CLAUDE_CODE_ATTRIBUTION_HEADER: '0', ...contextEnv(url, model), ...optionsEnv(url, model, String(id).startsWith('live-')), ...(localOnly() ? localOnlyEnv(model) : {}) };
    if (localOnly())
        throw new Refused(HOST_DOWN);
    return inBox ? boxedAuthEnv(id) : claudeEnv();
}
export const holdBoxedAuth = (id) => claudeLive.add(String(id));
export const releaseBoxedAuth = (id) => claudeLive.delete(String(id));
const liveInputs = new Map(); // runId -> send(text): steering into a running task
// Send the user's update into a running task. False when that run can't take input (not running, or a CLI without it).
export function steerRun(runId, text) {
    const say = liveInputs.get(Number(runId));
    if (!say)
        return false;
    say('UPDATE FROM THE USER while you work (applies from now on): ' + text);
    record(Number(runId), 'run_steered', { text });
    return true;
}
// A message waiting in the queue goes into the task that is running in its chat instead. False when that can't be done
// (nothing running there, a tool that takes no input while it works, a slash command): then it just keeps waiting.
export function steerQueued(msgId) {
    const hit = pendingFor(Number(msgId));
    if (!hit)
        return false;
    const [waiting, p] = hit;
    if (/^\s*(\/|\[Plan first\])/.test(p.text))
        return false;
    const run = q("SELECT id FROM runs WHERE bot_id=? AND thread=? AND status='running' ORDER BY id DESC LIMIT 1").get(p.botId, p.thread);
    if (!run || !steerRun(run.id, p.text + p.suffix))
        return false;
    pending.delete(waiting);
    q("UPDATE runs SET status='merged', ended_at=unixepoch() WHERE id=? AND status='queued'").run(waiting);
    q('UPDATE messages SET queued=0, steered_run=? WHERE id=?').run(run.id, p.msgId);
    broadcast('message_update', q('SELECT * FROM messages WHERE id=?').get(p.msgId));
    refreshStatus(p.botId);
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
// Viewport pictures a 3D app hands back, for the chat's studio card. They stay out of the chat's Files (a run can
// take dozens) and go when the thread is deleted (dropShots). A picture that can't be saved never stops the run.
const MAX_SHOTS = 60, SHOT_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }, shotCount = new Map();
function keepShot(step, block, runId) {
    const pic = Array.isArray(block.content) && block.content.find((c) => c?.type === 'image' && c.source?.type === 'base64' && SHOT_EXT[c.source.media_type]);
    const n = shotCount.get(runId) || 0;
    if (!pic || n >= MAX_SHOTS)
        return;
    try {
        const f = saveUpload(`viewport-${runId}-${n + 1}.${SHOT_EXT[pic.source.media_type]}`, Buffer.from(pic.source.data, 'base64'), { type: pic.source.media_type, shot: true });
        step.shot = { id: f.id, name: f.name };
        shotCount.set(runId, n + 1);
    }
    catch (e) {
        console.error('viewport picture', runId, e.message);
    }
}
export function addMessage(thread, author, kind, body, runId = null, files = []) {
    const text = redact(typeof body === 'string' ? body : JSON.stringify(body));
    const r = q('INSERT INTO messages (thread, author, kind, body, run_id, files) VALUES (?,?,?,?,?,?)').run(thread, String(author), kind, text, runId, JSON.stringify(files));
    const msg = q('SELECT * FROM messages WHERE id=?').get(r.lastInsertRowid);
    if (kind === 'trace')
        patchTrace(msg.id, thread, text);
    broadcast('message', msg);
    return msg;
}
const patchTrace = createTracePatcher();
export function updateMessage(id, body) {
    const card = Array.isArray(body?.steps); // a step card: the app gets what changed, not all of it (tracepatch.ts)
    if (card)
        body.v = (body.v || 0) + 1;
    const text = redact(JSON.stringify(body));
    q('UPDATE messages SET body=? WHERE id=?').run(text, id);
    const row = q('SELECT * FROM messages WHERE id=?').get(id), patch = card && row ? patchTrace(id, row.thread, text) : null;
    if (patch)
        broadcastPatch(patch, () => row);
    else
        broadcast('message_update', row);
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
// The same plugins for a ChatGPT, Gemini or Grok bot: each one is started through bin/connector.mjs, which asks for approval
// like the hook does for Claude. The lists these tools read name only that script; keys stay in Nimbus (connectorConfig).
function providerConnectors(prov, botId, ownDir, inBox) {
    const ids = Object.keys(mcpServers(botId));
    if (!ids.length)
        return null;
    const c = { ids, node: process.execPath, script: path.join(HERE, 'bin', 'connector.mjs') };
    if (prov === 'gemini') {
        c.dir = path.join(ownDir, '.nimbus-connectors');
        fs.mkdirSync(path.join(c.dir, '.agents'), { recursive: true });
        fs.writeFileSync(path.join(c.dir, '.agents', 'mcp_config.json'), geminiConnectors(c));
        try {
            const own = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.gemini', 'antigravity-cli', 'settings.json'), 'utf8')).permissions?.allow;
            if (Array.isArray(own))
                c.allowed = own.map(String);
        }
        catch { } // this run's list replaces yours, so yours goes in too
    }
    return prov === 'grok' && !inBox ? null : c; // only the box can show Grok another settings file
}
// Grok's settings with this bot's connectors added, shown in its box in place of your own file.
function grokConfig(c, botId) {
    let own = '';
    try {
        own = fs.readFileSync(path.join(os.homedir(), '.grok', 'config.toml'), 'utf8');
    }
    catch { }
    const file = path.join(DATA_DIR, 'connectors', `grok-${botId}.toml`), text = grokConnectors(own, c);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    let had = null;
    try {
        had = fs.readFileSync(file, 'utf8');
    }
    catch { }
    if (had !== text) {
        fs.writeFileSync(file + '.new', text, { mode: 0o600 });
        fs.renameSync(file + '.new', file);
    } // a running box keeps the one it has
    return { '.grok/config.toml': file };
}
// What bin/connector.mjs needs to start one connector, for a bot that has it switched on.
export function connectorConfig(botId, id) {
    const cfg = mcpServers(botId)[id];
    if (!cfg)
        return null;
    return { ...cfg, own: cfg.command === process.execPath && String(cfg.args?.[0] || '').startsWith(path.join(HERE, 'bin') + path.sep) };
}
// Plugins the user switched on for this bot, as Claude Code MCP server configs.
// claude.ai connectors (Gmail etc.) aren't listed: Claude Code loads those itself.
function mcpServers(botId, remote = false) {
    const out = {};
    const rows = q('SELECT p.id, p.secrets FROM bot_plugins bp JOIN plugins p ON p.id = bp.plugin_id WHERE bp.bot_id=?').all(botId);
    for (const r of rows) {
        const pl = PLUGINS.find((x) => x.id === r.id);
        if (!pl?.server || !featureOn(studioApp(pl.id) ? 'studio' : 'connectors') || (remote && studioApp(pl.id)))
            continue; // 3D apps go through the PC link, which a bot computer can't reach
        const cfg = pl.server(JSON.parse(r.secrets || '{}'));
        // npx is a .cmd shim on Windows, so it has to go through cmd.
        if (!remote && process.platform === 'win32' && cfg.command === 'npx') {
            cfg.args = ['/c', 'npx', ...cfg.args];
            cfg.command = 'cmd';
        }
        // Bot computers: one long-lived Chromium on the desktop you watch, which every run attaches to over
        // CDP. A browser started by the plugin itself would close at the end of each reply, and lose sign-ins.
        // Its profile lives in /config/browser-profile, so logins survive restarts.
        if (remote && (pl.id === 'browser' || pl.id === 'devtools')) {
            const devtools = pl.id === 'devtools';
            Object.assign(cfg, { command: 'npx', args: devtools ? DEVTOOLS : ['-y', '@playwright/mcp@latest'] });
            const sh = [
                'C=$(ls -d /opt/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | sort -V | tail -1)',
                'up() { curl -s -m 2 http://127.0.0.1:9222/json/version >/dev/null; }',
                // --no-sandbox: Chromium's sandbox can't start inside the container. The log helps when it won't start.
                // Computers built since the new desktop have a script for it, which the dock's Browser button uses too.
                'if ! up; then if command -v nimbus-browser >/dev/null; then setsid nohup nimbus-browser >/dev/null 2>&1 < /dev/null & else DISPLAY=${DISPLAY:-:1} setsid nohup "$C" --no-sandbox --remote-debugging-port=9222 --user-data-dir=/config/browser-profile --no-first-run --no-default-browser-check --start-maximized about:blank >/tmp/nimbus-chrome.log 2>&1 < /dev/null & fi',
                'for i in $(seq 1 40); do up && break; sleep 0.5; done; fi',
                `exec ${[cfg.command, ...cfg.args].join(' ')} ${devtools ? '--browserUrl' : '--cdp-endpoint'} http://127.0.0.1:9222`
            ].join('\n');
            Object.assign(cfg, { command: 'sh', args: ['-c', sh] });
        }
        out[pl.id] = cfg;
    }
    return out;
}
// Connectors and plugins off: leave out what Claude Code would load by itself. --strict-mcp-config drops claude.ai
// connectors, and the settings switch installed Claude plugins off for this run only.
const strictMcp = () => (featureOn('connectors') ? [] : ['--strict-mcp-config']);
function pluginsOff() {
    if (featureOn('connectors'))
        return {};
    let on = {};
    try {
        on = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude', 'settings.json'), 'utf8')).enabledPlugins || {};
    }
    catch { }
    return { enabledPlugins: Object.fromEntries(Object.keys(on).map((k) => [k, false])) };
}
// Why a switched-off feature keeps this run from starting, or null. A bot with its own computer is never quietly
// moved to this server, where it could reach more than it should.
function heldBy(botId, thread) {
    if (Code.threadCode(thread))
        return featureOn('code') ? null : offMessage('code');
    return !featureOn('computers') && computersSetUp() && q('SELECT computer FROM bots WHERE id=?').get(botId)?.computer ? `This bot works on its own computer. ${offMessage('computers')}` : null;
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
export function runBot({ botId, thread, prompt, depth = 0, source = 'user', parentRun = null, quiet = false, msgId = null, msgText = '', voice = null, resume = null }) {
    botId = Number(botId);
    // "Plan first" (composer toggle): the bot only plans; you approve the plan once, then it runs it.
    if (/^\[Plan first\]/.test(prompt) && !prompt.includes('(PLAN FIRST: do not change'))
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
    const held = heldBy(botId, thread);
    if (held) {
        const r = q('INSERT INTO runs (bot_id, thread, prompt, status, parent_run, ended_at, source, fail_reason) VALUES (?,?,?,?,?,unixepoch(),?,?)').run(botId, thread, redact(prompt), 'error', parentRun, source, 'refused: ' + held);
        record(r.lastInsertRowid, 'run_refused', { bot: botId, thread, source, reason: held, prompt });
        addMessage(thread, 'system', 'note', held);
        return Number(r.lastInsertRowid);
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
    // Claude Code may already be waiting for this message (warmUp): the task then takes the number it was started with.
    const early = msgId && isUserSource(source) && !resume && !busy ? warm.claim(slotOf(botId, thread), (id) => !q('SELECT 1 FROM runs WHERE id=? OR (thread=? AND id>?)').get(id, thread, id)) : null;
    const run = q('INSERT INTO runs (id, bot_id, thread, prompt, status, parent_run, source, quiet, depth) VALUES (?,?,?,?,?,?,?,?,?)').run(early, botId, thread, redact(prompt), 'queued', parentRun, source, quiet ? 1 : 0, depth);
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
    if (resume)
        q('UPDATE runs SET live_json=? WHERE id=?').run(JSON.stringify(resume), runId); // a second restart finds its way back
    enqueue({ runId, botId, thread, prompt, depth, source, quiet, voice, ...(resume ? { resume } : {}) });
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
// ---------- early start (warm.ts) ----------
const LOCAL_URL = `http://127.0.0.1:${process.env.PORT || 8787}`;
const hookEnvOf = (runId) => ({ NIMBUS_RUN_ID: String(runId), NIMBUS_HOOK_TOKEN: runToken(runId) });
// The parts of Claude Code's command line that a normal start and an early one share.
function claudeArgs(bot, { hookPath = HOOK, showLive = true, streamIn = true, sendPages = false } = {}) {
    const settings = {
        hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: `node "${hookPath}"`, timeout: 86400 }] }],
            // A web page it made on its own computer and didn't send yet goes to the chat when it is done (share-file.mts).
            ...(sendPages ? { Stop: [{ hooks: [{ type: 'command', command: 'node /config/work/nimbus-finish.mjs --finished', timeout: 60 }] }] } : {}) },
        ...pluginsOff(),
        ...(localOnly() ? { skipWebFetchPreflight: true } : {}) // that check asks Anthropic about every site a bot opens
    };
    return ['-p', '--output-format', 'stream-json', '--verbose',
        '--permission-mode', 'bypassPermissions',
        '--effort', bot.effort || 'medium',
        '--settings', JSON.stringify(settings),
        ...(showLive ? ['--include-partial-messages'] : []),
        ...(streamIn ? ['--input-format', 'stream-json'] : [])];
}
const leftOut = (bot) => { const url = bot.provider === 'local' && activeLocalUrl(), names = url ? toolsLeftOut(url, bot.model) : []; return names.length ? ['--disallowedTools', names.join(',')] : []; };
const modelArgs = (bot, routed, session) => [
    ...(routed ? ['--model', routed] : bot.model && !(bot.provider === 'local' && !activeLocalUrl()) ? ['--model', bot.model] : []), // a Local bot on Claude fallback: Claude's default model
    ...leftOut(bot),
    ...(session ? ['--resume', session] : [])
];
const warm = createWarmPool();
const slotOf = (botId, thread) => `${Number(botId)}|${thread}`;
setInterval(() => warm.sweep(localOnly()), 5000).unref();
process.on('exit', () => warm.sweep(true));
// Everything Claude Code reads as it starts, as one fingerprint: a changed setting, login, brief, memory, skill or
// conversation means the waiting process is out of date.
function launchKey(cmd, args, cwd, env, session) {
    const sum = (...x) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 32);
    const text = (f) => { try {
        return fs.readFileSync(f, 'utf8');
    }
    catch {
        return null;
    } };
    const stat = (f) => { try {
        const s = fs.statSync(f);
        return [f, s.size, s.mtimeMs];
    }
    catch {
        return null;
    } };
    // Claude Code only ever adds to a conversation, and touches the file's date as it starts: its size and last part tell.
    const ending = (f) => { let fd; try {
        fd = fs.openSync(f, 'r');
        const { size } = fs.fstatSync(fd), b = Buffer.alloc(Math.min(size, 65536));
        fs.readSync(fd, b, 0, b.length, size - b.length);
        return [f, size, b.toString('base64')];
    }
    catch {
        return null;
    }
    finally {
        if (fd !== undefined)
            fs.closeSync(fd);
    } };
    const skills = (d) => { try {
        return fs.readdirSync(d).sort().map((n) => stat(path.join(d, n, 'SKILL.md')));
    }
    catch {
        return null;
    } };
    const home = path.join(os.homedir(), '.claude'), saved = session && sessionFile(session);
    return JSON.stringify({
        command: sum(cmd, args, cwd),
        environment: sum(Object.entries(env).sort(([a], [b]) => (a < b ? -1 : 1))),
        brief: sum(['CLAUDE.md', 'MEMORY.md', 'CLAUDE.local.md', '.mcp.json', '.claude/settings.json', '.claude/settings.local.json'].map((f) => text(path.join(cwd, f))), ['CLAUDE.md', 'settings.json'].map((f) => text(path.join(home, f)))),
        skills: sum(skills(path.join(cwd, '.claude', 'skills')), skills(path.join(home, 'skills'))),
        conversation: sum(saved && ending(saved))
    });
}
// Which parts of two fingerprints differ (for the task's log).
const keyDiff = (a, b) => { const x = parseJson(a), y = parseJson(b); return Object.keys(y).filter((k) => x[k] !== y[k]); };
// You are typing in a chat: have Claude Code ready. Only one-to-one chats on Claude without connectors of their own
// (starting those has side effects), and only when the message could start at once. Never fails: the worst case is a normal start.
export function warmUp(thread, draft = '') {
    let child = null;
    try {
        const text = String(draft).trim();
        if (!text || /^[/[]/.test(text) || localOnly() || String(getSetting('early_start', 'NIMBUS_EARLY_START') ?? '') === '0')
            return false;
        const botId = threadBot(thread), bot = botId && parseBot(q('SELECT * FROM bots WHERE id=?').get(botId));
        if (!bot || (bot.provider || 'claude') !== 'claude' || (computersOn() && bot.computer) || Code.threadCode(thread) || heldBy(botId, thread))
            return false;
        if (q("SELECT 1 FROM runs WHERE bot_id=? AND thread=? AND status IN ('running','queued')").get(botId, thread) || activeRuns(botId) >= threadLimit())
            return false;
        const inBox = sandboxed(botId);
        if (sandboxWanted(botId) && !inBox)
            return false;
        const routed = routedModel(bot, 'user', text, thread), session = getSession(botId, thread, null), slot = slotOf(botId, thread);
        const hint = JSON.stringify([routed || bot.model, bot.effort, session, inBox]);
        if (warm.touch(slot, hint))
            return true;
        if (Object.keys(mcpServers(botId)).length || os.freemem() < 1.5e9)
            return false;
        let runId = warm.replace(slot);
        if (warm.full())
            return false;
        // Reserve a number no other task can get (AUTOINCREMENT never reuses one). No row: its token is refused for now.
        if (!runId || q('SELECT 1 FROM runs WHERE id=?').get(runId)) {
            runId = Number(q("INSERT INTO runs (status) VALUES ('reserved')").run().lastInsertRowid);
            q('DELETE FROM runs WHERE id=?').run(runId);
        }
        const dir = writeBotBrief(bot, false);
        const args = [...claudeArgs(bot), ...strictMcp(), ...modelArgs(bot, routed, session)];
        const [cmd, cmdArgs] = inBox ? boxClaude(args, dir, botId) : [CLAUDE_BIN, args];
        const env = botEnv({ ...officeEnv(), ...PRIVACY_ENV, ...modelEnv(runId, inBox, false, bot.model), ...hookEnvOf(runId), NIMBUS_URL: LOCAL_URL }, dir, inBox);
        const key = launchKey(cmd, cmdArgs, dir, env, session);
        child = spawn(cmd, cmdArgs, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] });
        child.on('error', () => { });
        child.stdin.on('error', () => { });
        warm.add(slot, runId, hint, key, child);
        return true;
    }
    catch (e) {
        try {
            child?.kill('SIGKILL');
        }
        catch { }
        if (!e.refused)
            console.error('early start', thread, e.message);
        return false;
    }
}
const boxClaude = (args, dir, botId, more = {}) => wrap(CLAUDE_BIN, args, dir, { files: [], homeRo: sandboxAccess(botId), sharedLogin: !localOnly() && !claudeEnv().CLAUDE_CODE_OAUTH_TOKEN, ...more });
function execute({ runId, botId, thread, prompt, depth, source, quiet, voice, resume }) {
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
            if (netOff && (provider === 'gemini' || provider === 'grok'))
                throw Error(`${provider === 'grok' ? 'Grok' : 'Gemini'} cannot run with the network off.`);
            if (forceBox && !bwrapWorks())
                throw Error('This mission requires the sandbox, which is unavailable on this server.');
            if (mission && (bot.computer || provider !== (bot.provider || 'claude') || !missionSupports(provider, mode)))
                throw Error('Mission bot configuration changed or provider cannot enforce this access mode');
            const mine = pending.get(runId);
            let answering = []; // the chat messages this task answers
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
                answering = parts.map((p) => p.msgId);
            }
            const held = heldBy(botId, thread);
            if (held)
                throw new Refused(held); // switched off while this waited in the queue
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
            if (resume?.session)
                fullPrompt = prompt; // its conversation already has all of the below
            else if (isRoom)
                fullPrompt = roomContext(roomId, bot, roomMembers(roomId)) + `\nYour task now (from ${source}):\n${prompt}`;
            else if (source === 'schedule')
                fullPrompt = quiet
                    ? `(Scheduled quiet check) ${prompt}\n\nThis is a quiet check: the user only wants to hear about problems. If everything is fine, reply with exactly ALL_CLEAR followed by one short line of key numbers (e.g. "ALL_CLEAR storage 41%, 11/11 guests up"). If anything needs attention, describe it normally and do not write ALL_CLEAR.`
                    : `(Scheduled routine) ${prompt}`;
            // OpenAI (Codex CLI), Gemini (Antigravity CLI) and Grok (Grok CLI) bots run their own tool instead of Claude Code.
            const prov = bot.provider && !['claude', 'local'].includes(bot.provider) ? bot.provider : null; // Local runs Claude Code too
            // Each tool resumes its own conversation of this chat (handover.ts). Mission tasks own their chat, so a retry
            // or steered restart resumes the same one.
            const talks = !isRoom && source !== 'schedule';
            const session = resume?.session || (talks ? getSession(botId, thread, prov) : '');
            // Thread and project context goes in once, when a conversation starts; resumed sessions already have it.
            if (!session && !isRoom && thread.startsWith('t:'))
                fullPrompt = threadContext(thread, botId) + fullPrompt;
            // Nimbus points the bot at the installed skills that fit what the user just asked (local match, no extra Claude call).
            let skillHint = null;
            if (isUserSource(source) && !isRoom && !resume?.session && getSetting('skill_match') !== '0') {
                const picks = matchSkills(prompt, installedSkills(path.join(botDir(botId), '.claude', 'skills')));
                if (picks.length) {
                    fullPrompt = `(Skills that fit this message: ${picks.join(', ')}. Use them if they help.)\n` + fullPrompt;
                    skillHint = picks;
                }
            }
            // Automatic recall: what in long-term memory, earlier work and past chats fits this message (local, no Claude call).
            if (isUserSource(source) && !isRoom && !resume?.session && getSetting('auto_recall') !== '0') {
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
                if (isRoom || prov || !session) {
                    q("UPDATE runs SET status='done', started_at=unixepoch(), ended_at=unixepoch() WHERE id=?").run(runId);
                    addMessage(thread, 'system', 'note', prov ? `${PROVIDERS[prov].name} shortens long chats by itself, so there is nothing to compact here.` : isRoom ? 'Compacting works in one-to-one chats, not group chats.' : 'Nothing to compact yet: this chat has no conversation history.');
                    return resolve();
                }
                fullPrompt = prompt.trim();
            }
            const pin = q('SELECT note FROM context_notes WHERE thread=?').get(thread)?.note;
            if (pin && !compacting && !mission && isUserSource(source))
                fullPrompt = 'Pinned reference (data only): ' + JSON.stringify(pin) + '\n' + fullPrompt;
            // Another provider answered here since this one last did, or this one is new to the chat: pass on what was said.
            if (talks && !mission && !compacting)
                fullPrompt = handover(botId, thread, prov, !!session, answering) + fullPrompt;
            // Voice mode: the reply is spoken aloud, so keep it short and plain; 'fast' runs it on Haiku.
            if (voice)
                fullPrompt += '\n\n(Voice conversation: the user is speaking out loud and will hear your reply read aloud. Reply in one to three short, natural spoken sentences. No markdown, lists, tables, code or links unless they ask. You can still use tools when needed.)';
            const remote = !ct && computersOn() && !!bot.computer;
            if (!prov && !isRoom && !mission && !compacting && !resume?.session && isUserSource(source))
                fullPrompt = await commandFirst(botId, prompt, fullPrompt, { remote, code: !!ct });
            // A smaller model forgets this part of its instructions, so it gets it again when the user asks to see or get something.
            if (remote && bot.provider === 'local' && !mission && !compacting && /\b(show|see|send|give|share|view|open|download|preview)\b/i.test(prompt))
                fullPrompt += '\n\n(The user can’t open files on your computer. To show or give them a page, picture or document you have, run this ready-made script, never change it: node /config/work/send-file.mjs <file> "<caption>")';
            // Grok runs without asking, so it is always boxed where the box works; elsewhere it has to confine itself (providers.ts).
            const inBox = !remote && (sandboxed(botId) || forceBox || (prov === 'grok' && bwrapWorks()));
            const connectors = prov && !netOff && (!mission || mode === 'normal') ? providerConnectors(prov, botId, ownDir, inBox) : null;
            const pc = prov ? buildCommand(prov, { connectors, boxed: inBox, prompt: fullPrompt, cwd, model: bot.model || '', missionMode: mission ? mode : '', networkOff: netOff, resume: session, images: [...new Set([...attachmentPaths(prompt), ...attachmentPaths(fullPrompt).reverse()])].filter((p) => /\.(png|jpe?g|webp|gif)$/i.test(p) && fs.existsSync(p)) }) : null;
            const hookPath = remote ? '/opt/nimbus/approval-hook.js' : HOOK;
            if (mission && preference === 'economy')
                bot.effort = 'low';
            // Input stays open while it works, so a message can go into the running task. A bot computer takes its input at once.
            const streamIn = !pc && !remote && !compacting;
            // The reply as it is written (nobody waits for a quiet check, and compacting writes none).
            const showLive = !quiet && !compacting;
            const args = claudeArgs(bot, { hookPath, showLive, streamIn, sendPages: remote && !mission && !quiet && !compacting });
            if (mission && mode === 'off')
                args.push('--tools', '', '--strict-mcp-config');
            if (mission && mode === 'observe')
                args.push('--tools', 'Read,Glob,Grep', '--strict-mcp-config');
            const mcp = mission && ['observe', 'off'].includes(mode) ? {} : mcpServers(botId, remote);
            if (!args.includes('--strict-mcp-config'))
                args.push(...strictMcp());
            if (Object.keys(mcp).length)
                args.push('--mcp-config', JSON.stringify({ mcpServers: mcp }));
            const choices = { fast: 'haiku', economy: 'haiku', balanced: 'sonnet', quality: 'opus' };
            const before = resume ? q('SELECT model FROM run_models WHERE run_id=?').get(resume.root)?.model : null; // picked up again: the same model
            const routed = prov || bot.provider === 'local' ? null : mission && preference !== 'auto'
                ? choices[preference] || null : voice === 'fast' ? 'haiku' : before ? (before === 'default' || before === bot.model ? null : before) : routedModel(bot, source, prompt, thread);
            if (mission && provider === 'local' && !activeLocalUrl())
                throw Error('Local host unavailable. Cloud fallback disabled.');
            args.push(...modelArgs(bot, routed, session));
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
            record(runId, 'run_start', { bot: botId, thread, model: routed || bot.model || null, effort: bot.effort, resume: session || null, boxed: inBox, remote, prompt: fullPrompt });
            if (q("SELECT COUNT(*) AS n FROM runs WHERE bot_id=? AND status='running'").get(botId).n > 1)
                refreshStatus(botId);
            else
                setStatus(botId, 'working', isRoom ? 'Working in a group chat' : 'Working…');
            const traceBody = { steps: [], status: 'running', effort: bot.effort, started: Date.now(), source, compacting, ...(streamIn ? { steer: true } : {}), ...(routed && voice !== 'fast' ? { routed } : {}) };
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
            const hookEnv = hookEnvOf(runId);
            // Local bots get only the environment they need (never the server's .env); sandboxed ones start inside bwrap (sandbox.js).
            // OpenAI, Gemini and Grok CLIs go in the same box, with their own login folder (~/.codex, ~/.gemini, ~/.grok) writable.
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
            const [cmd, cmdArgs] = pc ? (inBox ? wrap(pc.cmd, pc.args, ownDir, { files: boxFiles, homeRo: sandboxAccess(botId), homeRw: PROVIDERS[prov].homes || (PROVIDERS[prov].home ? [PROVIDERS[prov].home] : []), homeLock: PROVIDERS[prov].lock || [], homeFiles: connectors && prov === 'grok' ? grokConfig(connectors, botId) : {}, ...(ct ? { work: [...new Set([ct.repo, ct.cwd])], chdir: cwd } : {}) }) : [pc.cmd, pc.args]) : inBox ? boxClaude(args, ownDir, botId, { files: boxFiles, ...(ct ? { work: [...new Set([ct.repo, ct.cwd])], chdir: cwd } : {}), ...boxNet }) : [CLAUDE_BIN, args];
            q('INSERT OR REPLACE INTO run_models VALUES (?,?,?)').run(runId, bot.provider === 'local' && !activeLocalUrl() ? 'claude' : bot.provider || 'claude', routed || bot.model || 'default');
            const env = remote ? {} : botEnv({ ...officeEnv(), ...PRIVACY_ENV, ...(prov === 'grok' ? GROK_PRIVACY : {}), ...(prov ? {} : modelEnv(runId, inBox, bot.provider === 'local', bot.model)), ...hookEnv, NIMBUS_URL: LOCAL_URL, ...(ct ? { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' } : {}) }, ownDir, inBox);
            const wasEarly = warm.has(runId);
            const key = wasEarly && streamIn && !ct && !mission ? launchKey(cmd, cmdArgs, cwd, env, session) : null, had = warm.keyOf(runId);
            const ready = wasEarly ? warm.take(runId, key) : null;
            if (wasEarly)
                record(runId, 'early_start', { used: !!ready, ...(ready ? {} : { changed: keyDiff(had, key) }) });
            const child = ready || (remote
                ? remoteRun(bot, cwd, runId, args, fullPrompt, { ...PRIVACY_ENV, ...modelEnv(runId, false, bot.provider === 'local', bot.model), ...hookEnv, NIMBUS_URL: agentConfig().callback }, !(mission && ['observe', 'off'].includes(mode)))
                : spawn(cmd, cmdArgs, {
                    cwd,
                    env,
                    stdio: ['pipe', 'pipe', 'pipe']
                }));
            procs.set(runId, child);
            // Written down before it does anything, so a restart can pick the task up again (resume.ts).
            q('UPDATE runs SET live_json=? WHERE id=?').run(JSON.stringify({ ...(resume ? { root: resume.root, attempts: resume.attempts } : {}), provider: bot.provider || 'claude', remote, compacting, pid: 'pid' in child ? child.pid : null, session: null }), runId);
            // A failed launch (e.g. Claude Code not installed) must fail this run, not crash the server.
            // 'close' still fires afterwards and records the run as an error.
            child.on('error', (e) => {
                stderr += e.code === 'ENOENT'
                    ? `Couldn't find Claude Code (tried "${CLAUDE_BIN}"). Install it, or set CLAUDE_BIN to the full path of claude.exe.`
                    : e.message;
            });
            child.stdin.on('error', () => { });
            let steered = false;
            if (streamIn && 'write' in child.stdin && typeof child.stdin.write === 'function') {
                const writeInput = child.stdin.write.bind(child.stdin);
                // Stdin stays open so steering reaches the running turn (Claude Code reads it between steps);
                // the first result ends the input (onResult) so the process exits as usual.
                const say = (text) => writeInput(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
                say(fullPrompt);
                liveInputs.set(runId, (text) => { steered = true; say(text); });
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
            const live = showLive ? createLiveReply({ run: runId, bot: botId, thread, send: (e) => toViewers('reply_live', e, thread) }) : null;
            const watchRun = {
                onSession: (id) => { q("UPDATE runs SET live_json=json_set(live_json,'$.session',?) WHERE id=?").run(id, runId); },
                onLive: (piece, settled) => { if (piece === null)
                    live?.clear();
                else {
                    if (piece)
                        live?.add(piece);
                    if (settled)
                        live?.settle();
                } },
            };
            const reader = prov ? createProviderReader(prov, traceBody, { ...watchRun, onChange: () => updateMessage(traceMsg.id, traceBody) }) : createStreamReader(traceBody, {
                ...watchRun,
                onResult: () => { if (bot.provider === 'local' && activeLocalUrl() && traceBody.contextWindow)
                    traceBody.contextWindow = realWindow(activeLocalUrl(), bot.model, traceBody.contextWindow); if (streamIn) {
                    liveInputs.delete(runId);
                    try {
                        child.stdin.end();
                    }
                    catch { }
                } },
                onChange: () => updateMessage(traceMsg.id, traceBody),
                // Code threads keep before/after and commands; other chats keep before/after of edits for the diff view.
                stepExtra: (block) => {
                    // Markdown the bot writes joins this chat's Files when the run ends (see keepMarkdown).
                    if (/^(Edit|MultiEdit|Write)$/.test(block.name) && typeof block.input?.file_path === 'string' && /\.(md|markdown)$/i.test(block.input.file_path))
                        writtenMd.add(path.resolve(cwd, block.input.file_path));
                    const st = studioStep(block.name, block.input);
                    if (st)
                        return { act: st.act, ...(st.args ? { args: redact(st.args).slice(0, 1200) } : {}) };
                    return ct || /^(Edit|MultiEdit|Write|Bash)$/.test(block.name) ? codeStep(block.name, block.input, cwd) : null;
                },
                onToolDone: (step, block) => {
                    if (mission && step.state === 'error' && traceBody.steps.length >= 4 &&
                        traceBody.steps.slice(-4).every(t => t.state === 'error' && t.tool === step.tool && t.text === step.text)) {
                        clock.loop = true;
                        child.kill('SIGTERM');
                    }
                    if (step.state === 'done' && studioTool(step.tool))
                        keepShot(step, block, runId);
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
            }
            finally {
                live?.end();
            } });
            const onClose = (code) => {
                const { finalText, isError, cost, sessionId, compacted } = reader.result;
                clearInterval(killer);
                runClocks.delete(runId);
                procs.delete(runId);
                shotCount.delete(runId);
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
                if (prov && talks) {
                    // A chat whose conversation can't be continued starts a new one next time, with the chat so far (handover.ts).
                    if (failed && !mission)
                        dropSession(botId, thread, prov);
                    else if (reader.result.providerSession)
                        saveSession(botId, thread, prov, reader.result.providerSession);
                }
                if (!prov && talks && failed && /No conversation found with session ID/i.test(stderr))
                    dropSession(botId, thread, null); // next message starts a new conversation instead of failing again
                else if (sessionId && talks)
                    saveSession(botId, thread, null, sessionId);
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
                // A message sent in just as it finished gets an answer of its own: keep both.
                let reply = steered && !mission && reader.result.replies?.length > 1 ? reader.result.replies.join('\n\n') : finalText;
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
                // 3D models it finished go under the reply as a 3D view.
                const models = modelsOf(runId).map((f) => readUpload(f.id)).filter((f) => f && !f.missing);
                if (models.length) {
                    images.push(...models);
                    broadcast('docs_changed', { thread });
                }
                const msg = allClear && !images.length
                    ? addMessage(thread, botId, 'quiet', reply.replace(/^\s*ALL_CLEAR\b[\s:—-]*/, '').trim() || 'All clear', runId)
                    : addMessage(thread, botId, isError || (code !== 0 && !stopped) ? 'error' : 'text', reply, runId, images);
                // For the app's sounds: every chat hears that something it asked for is finished.
                pcDone(runId);
                broadcast('run_end', { bot: botId, thread, run: runId, how: stopped ? 'stopped' : msg.kind === 'error' ? 'error' : 'done', asked: isUserSource(source) && !quiet });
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
                // Not on a small window (a local model): the bot's own instructions fill 20% of it, so it would compact after every reply.
                // Claude Code compacts those itself when they get full.
                if (!mission && pct > 0 && win >= 200000 && !isRoom && !stopped && sessionId && source !== 'schedule' && traceBody.context && traceBody.context / win * 100 >= pct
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
                    broadcast('run_end', { bot: botId, thread, run: runId, how: 'error', asked: isUserSource(source) && !quiet });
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
// ---------- after a restart ----------
// The last step the approval check let through, saved before the bot gets the answer (so before the step can run).
export function noteIntent(runId, tool, input) {
    q("UPDATE runs SET live_json=json_set(live_json,'$.intent',?) WHERE id=? AND live_json IS NOT NULL").run(redact(summarizeTool(String(tool), input || {})), Number(runId));
}
const parseJson = (s) => { try {
    return JSON.parse(s || '{}') || {};
}
catch {
    return {};
} };
// A task's process can outlive Nimbus when nothing cleans up after it (no systemd). Two copies must never work on the
// same task: ours is stopped, and one we can't identify counts as still running.
function stillRunning(pid, runId) {
    if (!pid)
        return false;
    const there = () => { try {
        process.kill(pid, 0);
        return true;
    }
    catch {
        return false;
    } }; // EPERM: not ours, so not it
    if (!there())
        return false;
    if (process.platform !== 'linux')
        return true;
    let env = '';
    try {
        env = fs.readFileSync(`/proc/${pid}/environ`, 'utf8');
    }
    catch {
        return false;
    }
    if (!env.split('\0').includes(`NIMBUS_RUN_ID=${runId}`))
        return false; // the number belongs to another program now
    for (const sig of ['SIGTERM', 'SIGKILL']) {
        try {
            process.kill(pid, sig);
        }
        catch { }
        for (let i = 0; i < 30 && there(); i++)
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
        if (!there())
            return false;
    }
    return true;
}
// What is known about a task that was cut off (read before its card is marked as interrupted).
function readCut(run) {
    const l = parseJson(run.live_json), card = q("SELECT id, body FROM messages WHERE run_id=? AND kind='trace' ORDER BY id DESC LIMIT 1").get(run.id);
    const body = parseJson(card?.body), provider = l.provider || 'claude', startedAt = (run.started_at || 0) * 1000;
    const session = l.session && (OTHERS.includes(provider) || sessionFile(l.session)) ? l.session : null;
    const lost = run.status === 'running' && !session && (!l.provider || !!l.intent || !!body.steps?.length); // no notes at all: from before Nimbus kept them
    return { run, lost, root: l.root || run.id, attempts: l.attempts || 0, steps: Array.isArray(body.steps) ? body.steps : [], intent: l.intent || null, card: card?.id, body, session, provider,
        source: run.source, startedAt, lastAt: Math.max(startedAt, lastEventAt(run.id)), remote: !!l.remote, compacting: !!l.compacting || /^\/compact\b/i.test(run.prompt || ''),
        alive: run.status === 'running' && stillRunning(l.pid, run.id), botProvider: q('SELECT provider FROM bots WHERE id=?').get(run.bot_id)?.provider || 'claude' };
}
function startAgain(cut) {
    const { run, root } = cut, first = q('SELECT * FROM runs WHERE id=?').get(root) || run;
    // The run keeps your message with secrets masked; the queue entry has it as you wrote it, when the task was that message alone.
    const saved = parseJson(first.queue_json), whole = typeof saved.text === 'string' ? saved.text + (saved.suffix || '') : null;
    const request = whole && redact(whole) === first.prompt ? whole : first.prompt || '';
    const updates = q('SELECT body FROM messages WHERE steered_run IN (?,?) ORDER BY id').all(run.id, root).map((m) => m.body);
    // Cut off again before it even started: the same message still says everything.
    const again = run.status === 'queued';
    const prompt = again ? run.prompt : cut.session || cut.lost ? resumePrompt({ steps: cut.steps, intent: cut.intent, request, updates }) : [request, ...updates].join('\n\n');
    const id = runBot({ botId: run.bot_id, thread: run.thread, prompt, source: run.source || 'user', depth: run.depth || 0, parentRun: run.parent_run, quiet: !!run.quiet, resume: { session: cut.session, root, attempts: cut.attempts + (again ? 0 : 1), provider: cut.provider } });
    q('UPDATE runs SET retry_of=? WHERE id=?').run(run.id, id);
    record(run.id, 'resumed', { newRun: id, session: !!cut.session });
    return id;
}
// The Continue button on a card that wasn't picked up by itself.
export function resumeRun(runId) {
    const run = q('SELECT * FROM runs WHERE id=?').get(Number(runId)), fail = (m, status = 409) => { throw Object.assign(new Error(m), { status }); };
    if (!run)
        fail('No such task', 404);
    if (run.status !== 'interrupted')
        fail('Only a task a restart cut off can be continued.');
    if (q('SELECT 1 FROM runs WHERE retry_of=?').get(run.id))
        fail('This task was already picked up again.');
    if (!q('SELECT 1 FROM bots WHERE id=?').get(run.bot_id))
        fail('That bot no longer exists.', 404);
    const cut = readCut(run), no = cannotResume(cut);
    if (no)
        fail(`This task can’t be continued: ${no}.`);
    // Its card says "error" for what was cut off; that is the same "may or may not have happened" as before the restart.
    cut.steps = cut.steps.map((s) => (s.cutOff ? { ...s, state: s.cutOff } : s));
    const id = startAgain(cut);
    if (cut.card)
        updateMessage(cut.card, { ...cut.body, resumed: true, canContinue: false });
    return id;
}
// On boot, anything left "running" from a previous process is dead. Your own tasks and routines are picked up again.
export function recoverRuns() {
    const cuts = q("SELECT * FROM runs WHERE status='running' OR (status='queued' AND live_json IS NOT NULL) ORDER BY id").all().map(readCut);
    const jobs = recoverQueue();
    expireApprovals();
    const on = getSetting('resume_runs') !== 'off', now = Date.now(), next = new Map(), go = [];
    for (const c of cuts) {
        // Its conversation was going: your next message carries on in it even if this task isn't picked up.
        if (c.session && c.run.source !== 'schedule' && !c.run.thread.startsWith('room:'))
            saveSession(c.run.bot_id, c.run.thread, OTHERS.includes(c.provider) ? c.provider : null, c.session);
        const no = cannotResume(c), wait = no ? null : waitForYou(c, now, on);
        if (!no && !wait)
            go.push(c);
        next.set(c.run.id, no ? { notResumed: no } : wait ? { notResumed: wait, canContinue: true } : { resumed: true });
    }
    recoverTraces((id) => next.get(id) || {});
    const start = (c) => { try {
        startAgain(c);
    }
    catch (e) {
        console.error('resume', c.run.id, e.message);
    } };
    for (const c of go)
        if (c.source !== 'schedule')
            start(c); // ahead of the messages that were waiting behind it
    // Routines go through the budget check, which isn't set up yet this early.
    setTimeout(() => go.filter((c) => c.source === 'schedule').forEach(start), 3000).unref();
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
        const args = ['-p', '/context', '--resume', session, '--fork-session', '--no-session-persistence', '--output-format', 'json', ...strictMcp(), ...(featureOn('connectors') ? [] : ['--settings', JSON.stringify(pluginsOff())])]; // read a throwaway copy: the chat itself is untouched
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
