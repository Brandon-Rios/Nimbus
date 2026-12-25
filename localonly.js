// Generated from src/localonly.ts by npm run build. Edit the TypeScript source.
// Local models only (Settings → Local model host): no bot and no helper ever uses a cloud model.
//   - localOnly() (database.js) is the one switch: setting local_only, or NIMBUS_LOCAL_ONLY=1.
//   - Runs: runner.js calls localGuard() before every run. A cloud bot is refused, and a Local bot whose host is down
//     is refused too, instead of falling back to Claude.
//   - Backstops: claudeauth.js gives out no Claude login and claudeproxy.js forwards nothing while it is on.
//   - Helpers (auto-learning, image tags, smart auto-approve) call the host directly with localCall(), without Claude Code.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { q, getSetting, setSetting, localOnly } from './db.js';
import { activeLocalUrl, check, hostModel, isCloudModel, localKey } from './localhost.js';
export const HOST_DOWN = 'Local models only is on, and no local model host is answering. Nothing was sent to a cloud model. Start your host, or check Settings → Local model host, then try again.';
export class Refused extends Error {
    refused = true;
}
// Nothing listens there any more. A host that is only slow (busy with another answer) is not gone.
const gone = (url) => fetch(url + '/v1/models', { headers: { 'x-api-key': localKey(), authorization: `Bearer ${localKey()}` }, signal: AbortSignal.timeout(2500) })
    .then((r) => { r.body?.cancel(); return false; }, (e) => /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EHOSTDOWN/.test(e.cause?.code || ''));
// Before a run: throws Refused when it may not run, else sets the model the host should use on the bot.
export async function localGuard(bot) {
    if (!localOnly())
        return;
    if ((bot.provider || 'claude') !== 'local')
        throw new Refused(`Local models only is on, and ${bot.name} is set to a cloud model. Set its Provider to Local model host in the bot’s settings.`);
    if (isCloudModel(bot.model))
        throw new Refused(`Local models only is on, and ${bot.model} runs in the cloud, not on your host. Pick another model for ${bot.name}.`);
    if (!activeLocalUrl() || await gone(activeLocalUrl()))
        await check().catch(() => { }); // the last check may be a minute old
    const url = activeLocalUrl();
    if (!url)
        throw new Refused(HOST_DOWN);
    if (bot.computer && /^https?:\/\/(localhost|127\.|\[::1\])/i.test(url))
        throw new Refused(`${bot.name} works on its own computer, which can’t reach a model host at ${url}. Connect the host by its network address.`);
    bot.model = hostModel(url, bot.model);
    if (!bot.model)
        throw new Refused('Local models only is on, but your host has no model to use. Load or download one first.');
}
// Extra environment for Claude Code in this mode: its own small background calls use the host's model too,
// and it skips update checks, claude.ai connectors and other traffic that isn't needed for the task.
export const localOnlyEnv = (model) => ({
    ANTHROPIC_API_KEY: '', ANTHROPIC_DEFAULT_HAIKU_MODEL: model, ANTHROPIC_DEFAULT_SONNET_MODEL: model, ANTHROPIC_DEFAULT_OPUS_MODEL: model, ANTHROPIC_DEFAULT_FABLE_MODEL: model,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ENABLE_CLAUDEAI_MCP_SERVERS: 'false', DISABLE_AUTOUPDATER: '1'
});
// ---------- turning it on and off ----------
export const cloudBots = () => q("SELECT * FROM bots WHERE COALESCE(provider,'claude') != 'local'").all();
// Moves every cloud bot to the local host and remembers what each one used.
export function moveBots() {
    const saved = JSON.parse(getSetting('local_only_prev') || '{}');
    for (const b of cloudBots()) {
        saved[b.id] = { provider: b.provider || 'claude', model: b.model || '' };
        q("UPDATE bots SET provider='local', model='' WHERE id=?").run(b.id);
    }
    setSetting('local_only_prev', JSON.stringify(saved));
}
export function setLocalOnly(on, move = true) {
    setSetting('local_only', on ? '1' : '0');
    if (on) {
        if (move)
            moveBots();
        else if (!getSetting('local_only_prev'))
            setSetting('local_only_prev', '{}');
        return;
    }
    // Back to what they were, except bots you have since given a local model of their own.
    for (const [id, was] of Object.entries(JSON.parse(getSetting('local_only_prev') || '{}')))
        q("UPDATE bots SET provider=?, model=? WHERE id=? AND provider='local' AND COALESCE(model,'')=''").run(was.provider, was.model, Number(id));
    setSetting('local_only_prev', '');
}
// Chosen during setup (NIMBUS_LOCAL_ONLY=1): the first start moves any bots there already are.
export function startLocalOnly() { if (localOnly() && !getSetting('local_only_prev'))
    moveBots(); }
// ---------- helper calls ----------
let last = Promise.resolve(); // one at a time: a home GPU serves bots too
const inTurn = (fn) => { const p = last.then(fn, fn); last = p.catch(() => { }); return p; };
const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
// Reasoning models may put their thinking in the text itself; only the answer counts.
export const answerOnly = (s) => String(s || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').replace(/^[\s\S]*<\/think(?:ing)?>/i, '').trim();
async function ask(url, model, prompt, image, { timeout, maxTokens }) {
    const key = localKey();
    const content = image ? [{ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } }, { type: 'text', text: prompt }] : prompt;
    try {
        const r = await fetch(`${url}/v1/messages`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeout),
            headers: { 'x-api-key': key, authorization: `Bearer ${key}`, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
            body: JSON.stringify({ model, max_tokens: maxTokens, temperature: 0, messages: [{ role: 'user', content }] }) });
        if (!r.ok)
            return null;
        const j = await r.json();
        return answerOnly((j.content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('')) || null;
    }
    catch {
        return null;
    }
}
// One question to the local host: no tools, no session. Resolves the reply text, or null on any failure. file: an image to look at.
export const localCall = (prompt, { file = '', timeout = 300_000, maxTokens = 4000 } = {}) => inTurn(async () => {
    const url = activeLocalUrl(), model = url && hostModel(url, '');
    if (!model)
        return null;
    if (!file)
        return ask(url, model, prompt, null, { timeout, maxTokens });
    if (!(await canSee(url, model)))
        return null;
    return ask(url, model, prompt, { type: MEDIA[path.extname(file).toLowerCase()] || 'image/png', data: fs.readFileSync(file).toString('base64') }, { timeout, maxTokens });
});
// Can this model see? Text-only models often answer anyway and make something up, so it is shown two plain
// colored squares first and must name both. Remembered per host and model; a "no" is checked again after an hour.
const COLORS = { red: [220, 20, 20], green: [20, 160, 40], blue: [20, 60, 220], yellow: [250, 220, 20] };
export function squarePng([r, g, b], size = 64) {
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
        len.writeUInt32BE(data.length);
        crc.writeUInt32BE(zlib.crc32(body));
        return Buffer.concat([len, body, crc]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(size, 0);
    head.writeUInt32BE(size, 4);
    head[8] = 8;
    head[9] = 2;
    const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: size }, () => Buffer.from([r, g, b])))]);
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: size }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}
const sight = new Map(); // `${url} ${model}` -> { ok, at }
async function canSee(url, model) {
    const id = `${url} ${model}`, known = sight.get(id);
    if (known && (known.ok || Date.now() - known.at < 3600e3))
        return known.ok;
    const picks = Object.keys(COLORS).sort(() => Math.random() - 0.5).slice(0, 2);
    let ok = true;
    for (const c of picks) {
        const said = await ask(url, model, 'What color is this image? Reply with one word: red, green, blue or yellow.', { type: 'image/png', data: squarePng(COLORS[c]).toString('base64') }, { timeout: 120_000, maxTokens: 1000 });
        if (said === null && !activeLocalUrl())
            return false; // the host went away: not an answer about the model
        const named = Object.keys(COLORS).filter((k) => new RegExp(`\\b${k}\\b`, 'i').test(said || ''));
        if (named.length !== 1 || named[0] !== c) {
            ok = false;
            break;
        }
    }
    sight.set(id, { ok, at: Date.now() });
    return ok;
}
// For Settings: the switch, what would move, and what the helpers can do with the model in use.
export function localOnlyStatus() {
    const url = activeLocalUrl(), model = url ? hostModel(url, '') : '';
    return { on: localOnly(), model, cloudBots: cloudBots().filter((b) => !b.hidden).map((b) => b.name), sees: sight.get(`${url} ${model}`)?.ok ?? null, smartApprove: getSetting('local_smart_approve') === '1' };
}
