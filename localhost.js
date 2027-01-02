// Generated from src/localhost.ts by npm run build. Edit the TypeScript source.
// Local model hosts: Anthropic-compatible servers (PolyStrata, LiteLLM, ...) on this PC or the local network.
// Settings → Accounts → Local model host. Bots run on a local host only while it answers; when none is up they use Claude.
//   - local_model_url: the host you picked. Used whenever it is up.
//   - local_model_auto ('1' = on, the default): when your host is down or none is picked, use any host the scan found that is up.
// A background check every minute keeps activeLocalUrl() current, so runner.js can read it without waiting on the network.
import os from 'node:os';
import { q, getSetting, setSetting, localOnly } from './db.js';
export const SCAN_PORTS = [8080, 4000, 8000, 11434, 1234];
const PROBE_MS = 900, CONCURRENCY = 96, CHECK_EVERY = 60_000, RESCAN_EVERY = 15 * 60_000;
const state = { active: '', found: [], scannedAt: 0, scanning: null, up: new Map(), models: new Map(), info: new Map(), contexts: new Map() }; // up: url -> boolean (last check)
export const trimUrl = (u) => String(u || '').trim().replace(/\/+$/, '');
const configured = () => trimUrl(getSetting('local_model_url', 'NIMBUS_LOCAL_MODEL_URL'));
const autoOn = () => String(getSetting('local_model_auto') ?? '1') !== '0';
// The API key a host wants (e.g. PolyStrata with a key set). Hosts without one ignore it. Sent as x-api-key and as a Bearer token.
export const localKey = () => String(getSetting('local_model_key', 'NIMBUS_LOCAL_MODEL_KEY') || '').trim() || 'local-model';
// ---------- local models only (localonly.js) ----------
// Is this address on this machine, the home network or a private VPN? Anything else isn't a local host.
export function isPrivateUrl(url) {
    let h;
    try {
        h = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '');
    }
    catch {
        return false;
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h))
        return /^(127|10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(h);
    if (h.includes(':'))
        return h === '::1' || /^f[cd]|^fe[89ab]/.test(h);
    return !h.includes('.') || /\.(local|lan|home|internal|localdomain|home\.arpa|ts\.net)$/.test(h);
}
// Ollama lists models it runs in its own cloud next to the ones on your disk.
export const isCloudModel = (id) => /[:-]cloud$/i.test(String(id || ''));
const CLAUDE_NAME = /^(claude|haiku|sonnet|opus|fable|default|inherit)\b/i;
// The model to ask this host for: the wanted one, or (none set, or a Claude name the host doesn't have) the loaded one, else its first.
export function hostModel(url, wanted = '') {
    const ids = (state.models.get(url) || []).filter((m) => !isCloudModel(m));
    if (wanted && (ids.includes(wanted) || !CLAUDE_NAME.test(wanted)))
        return wanted;
    const loaded = state.info.get(url)?.model || state.found.find((f) => f.url === url)?.model;
    return ids.includes(loaded) ? loaded : ids.find((m) => !/embed|rerank|whisper|tts/i.test(m)) || '';
}
// How many tokens this model holds on this host, or 0 when the host doesn't say. A name the host doesn't list is answered by the loaded model.
const contextOf = (m) => [m.max_model_len, m.context_length, m.max_context_length, m.meta?.n_ctx].map(Number).find((n) => n > 0) || 0;
export const hostContext = (url, model = '') => state.contexts.get(url)?.[model] || Number(state.info.get(url)?.context) || 0;
// Claude Code assumes 1M tokens for a model it doesn't know, so it would never compact in time. This tells it the size, and keeps the
// longest reply to part of it: some hosts refuse a prompt that leaves no room for the whole reply.
// Your own limits (modelOptions) can lower the context, or give it when the host doesn't say, but never raise it past what the host holds.
// What a run may use here: its context (0: unknown) and its longest reply (0: Claude Code's own default). A small model gets up to
// 8,192 tokens for a reply: a web page is written in one, and half of that cut it off.
function limits(url, model) {
    const o = modelOptions(), real = hostContext(url, model), n = o.context && real ? Math.min(o.context, real) : o.context || real;
    const auto = n < 100_000 ? Math.max(Math.floor(n / 8), Math.min(8192, Math.floor(n / 4))) : Math.min(32000, Math.floor(n / 4));
    return { n, reply: o.reply ? (n ? Math.min(o.reply, Math.floor(n / 2)) : o.reply) : n ? auto : 0 };
}
// Claude Code compacts once a chat is within the longest reply + 13,000 tokens of the window. At 32K that was about 16K, where a bot's
// instructions took 12K, so one file set it off again and again until it gave up ("Autocompact is thrashing"). A small model only needs
// room for one tool result (an eighth of the context at most, so big files are read in parts), what asks for the summary (1,500) and
// the reply, so Claude Code is told a window that much bigger.
const told = ({ n }) => (n && n < 100_000 ? n + Math.max(0, 11_500 - Math.floor(n / 8)) : n);
export function contextEnv(url, model = '') {
    const l = limits(url, model), part = Math.floor(l.n / 8);
    return { ...(l.n ? { CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(told(l)) } : {}), ...(l.reply ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(l.reply) } : {}),
        ...(l.n && l.n < 100_000 ? { CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS: String(part), MAX_MCP_OUTPUT_TOKENS: String(part), BASH_MAX_OUTPUT_LENGTH: String(part * 3) } : {}) };
}
// The window Claude Code reports back, as it really is, for the chat's "ctx %".
export const realWindow = (url, model, reported) => { const l = limits(url, model); return l.n && reported === told(l) ? l.n : reported; };
// ---------- model settings (Settings → Local model host → Model settings) ----------
// How bots use the model. Nothing set means the host's own default. Only what the hosts take on /v1/messages is offered: llama.cpp,
// for one, drops min_p and repeat_penalty there without a word. What is fixed when a model loads (its full context, GPU layers) is
// set in the host itself.
export const OPTION_RANGES = {
    temperature: { name: 'Temperature', min: 0, max: 2 }, top_p: { name: 'Top P', min: 0.01, max: 1 }, top_k: { name: 'Top K', min: 1, max: 1000, whole: true },
    context: { name: 'Context limit', min: 16384, max: 2_000_000, whole: true }, reply: { name: 'Longest reply', min: 256, max: 128_000, whole: true },
    thinkingTokens: { name: 'Thinking limit', min: 128, max: 64_000, whole: true },
};
// Checks what the form sent and keeps only what is set. Throws a message for the user.
export function cleanOptions(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        throw new Error('Model settings: send an object');
    const out = {};
    for (const [k, r] of Object.entries(OPTION_RANGES)) {
        const v = raw[k];
        if (v === undefined || v === null || String(v).trim() === '')
            continue;
        const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
        if (!(n >= r.min && n <= r.max) || (r.whole && !Number.isInteger(n)))
            throw new Error(`${r.name}: ${r.whole ? 'a whole number' : 'a number'} from ${r.min} to ${r.max}, or empty for the default`);
        out[k] = n;
    }
    if (raw.thinking && !['off', 'limit'].includes(raw.thinking))
        throw new Error('Thinking: default, off or limit');
    if (raw.thinking)
        out.thinking = raw.thinking;
    if (out.thinking === 'limit' && !out.thinkingTokens)
        throw new Error('Type how many tokens it may think for');
    if (out.thinking !== 'limit')
        delete out.thinkingTokens;
    return out;
}
export function modelOptions() { try {
    return cleanOptions(JSON.parse(getSetting('local_model_options') || '{}'));
}
catch {
    return {};
} }
export const saveModelOptions = (raw) => { const o = cleanOptions(raw); setSetting('local_model_options', Object.keys(o).length ? JSON.stringify(o) : ''); return o; };
// Claude Code adds these fields to each request it sends. quiet: a caller that turned thinking off itself (live voice) keeps it off.
export function optionsEnv(url, model = '', quiet = false) {
    const o = modelOptions(), body = {};
    for (const k of ['temperature', 'top_p', 'top_k'])
        if (o[k] !== undefined)
            body[k] = o[k];
    if (o.thinking === 'off') {
        body.thinking = { type: 'disabled' };
        // llama.cpp and vLLM leave thinking to the model's chat template, which needs its own switch.
        if (['llama.cpp', 'vLLM'].includes(state.info.get(url)?.kind))
            body.chat_template_kwargs = { enable_thinking: false };
    }
    else if (o.thinking === 'limit' && !quiet) {
        const reply = Number(contextEnv(url, model).CLAUDE_CODE_MAX_OUTPUT_TOKENS) || Infinity; // thinking is part of the reply, and must leave room in it
        body.thinking = { type: 'enabled', budget_tokens: Math.min(o.thinkingTokens, Math.floor(reply * 0.75)) };
    }
    return Object.keys(body).length ? { CLAUDE_CODE_EXTRA_BODY: JSON.stringify(body) } : {};
}
// Claude Code's own web search is done by the model's server. llama.cpp accepts the request but finds nothing, without an error,
// and a model then searches again and again. Its bots don't get that tool; a search plugin and the browser still work.
const hostSearches = (url) => state.info.get(url)?.kind !== 'llama.cpp';
// Tools a bot on this host goes without: that search, and under 48K also the ones whose descriptions take the most room (5,000 tokens
// together, of the 12,000 a bot starts with) and that a small model on one slot gets little from: sub-agents, workflows, timers.
const BIG_TOOLS = ['Workflow', 'Agent', 'ScheduleWakeup', 'ReportFindings', 'ListAgents'];
export function toolsLeftOut(url, model = '') {
    const { n } = limits(url, model);
    return [...(hostSearches(url) ? [] : ['WebSearch']), ...(n && n < 48_000 ? BIG_TOOLS : [])];
}
const mayUse = (url) => !localOnly() || isPrivateUrl(url);
const keyRejected = new Set(); // hosts that answered 401/403: up, but the key is missing or wrong
// Does this URL serve Anthropic-style models? It must list models at /v1/models and have a /v1/messages route:
// an empty POST there gets a 4xx error from a compatible server, and 404/405 from one that only speaks OpenAI.
// → { url, models } when usable with the key; { url, models: [], needsKey: true } when it is a model host that turns
// the key down (401/403: found, but not used until the right key is saved); null when it is not a model host.
export async function probe(url, ms = PROBE_MS, key = localKey()) {
    url = trimUrl(url);
    try {
        const h = { 'x-api-key': key, authorization: `Bearer ${key}`, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
        const r = await fetch(`${url}/v1/models?limit=100`, { headers: h, signal: AbortSignal.timeout(ms) });
        const denied = r.status === 401 || r.status === 403;
        if (denied)
            keyRejected.add(url);
        else
            keyRejected.delete(url);
        if (!r.ok && !denied)
            return null;
        const j = denied ? null : await r.json().catch(() => null);
        if (!denied && !Array.isArray(j?.data))
            return null;
        const m = await fetch(`${url}/v1/messages`, { method: 'POST', headers: h, body: '{}', signal: AbortSignal.timeout(ms * 3) });
        if (m.status === 404 || m.status === 405)
            return denied ? null : { url, models: j.data.map((x) => x.id).filter(Boolean).slice(0, 50), noAnthropic: true };
        if (denied)
            return { url, models: [], needsKey: true };
        const models = j.data.map((x) => x.id).filter(Boolean).slice(0, 50);
        state.models.set(url, models);
        state.contexts.set(url, Object.fromEntries(j.data.map((x) => [x.id, contextOf(x)])));
        return { url, models };
    }
    catch {
        return null;
    }
}
// What kind of server it is, from what each one serves without a key. Used for the list and for advice that fits it.
//   PolyStrata  /health {service:'strata', model, max_context}
//   Ollama      /api/version {version}        (Anthropic API from 0.14.0)
//   LM Studio   /api/v0/models {data:[{type, state}]} (Anthropic API from 0.4.1)
//   llama.cpp   /props {default_generation_settings:{n_ctx}, build_info} (Anthropic API in 2026 builds)
//   vLLM        /version {version}, context from /v1/models max_model_len
//   LiteLLM     /health/liveliness
export const KINDS = {
    PolyStrata: { minVersion: '', listen: 'Start it with its network option so other computers can reach it.' },
    Ollama: { minVersion: '0.14.0', listen: 'Ollama only listens on its own computer by default. Set OLLAMA_HOST=0.0.0.0 and restart Ollama.',
        update: 'Update Ollama to 0.14 or newer: that version added the Anthropic API Nimbus uses.', model: 'Download a model, for example: ollama pull qwen3-coder',
        context: 'Ollama gives models a small context by default. Set OLLAMA_CONTEXT_LENGTH=32768 (or more) and restart Ollama.' },
    'LM Studio': { minVersion: '0.4.1', listen: 'In LM Studio’s Developer tab, turn on “Serve on Local Network”.',
        update: 'Update LM Studio to 0.4.1 or newer: that version added the Anthropic API Nimbus uses.', model: 'Download a model in LM Studio and load it.',
        context: 'When loading the model in LM Studio, set its context length to 32768 or more.' },
    'llama.cpp': { minVersion: '', listen: 'Start llama-server with --host 0.0.0.0.',
        update: 'Update llama.cpp: builds from 2026 on have the Anthropic API Nimbus uses.', model: 'Start llama-server with a model: -m your-model.gguf',
        context: 'Start llama-server with -c 32768 (or more), and --jinja so the model can use tools.' },
    vLLM: { minVersion: '', listen: 'Start vLLM with --host 0.0.0.0.', update: 'Update vLLM to a release with the Anthropic Messages API.',
        model: 'Start vLLM with a model: vllm serve <model>', context: 'Start vLLM with --max-model-len 32768 (or more).' },
    LiteLLM: { minVersion: '', listen: 'Start LiteLLM with --host 0.0.0.0.', model: 'Add a model to LiteLLM’s config.' },
};
export const MIN_CONTEXT = 32768; // Claude Code's own instructions and tools take a large part of a small context
const newer = (v, min) => { const a = String(v).split(/[.-]/).map(Number), b = min.split('.').map(Number); for (let i = 0; i < 3; i++) {
    if ((a[i] || 0) !== b[i])
        return (a[i] || 0) > b[i];
} return true; };
export async function identify(url, ms = 1500) {
    url = trimUrl(url);
    const get = async (p, text = false) => { try {
        const r = await fetch(url + p, { signal: AbortSignal.timeout(ms) });
        return r.ok ? (text ? await r.text() : await r.json().catch(() => null)) : null;
    }
    catch {
        return null;
    } };
    const [h, ollama, lms, props, vllm] = await Promise.all([get('/health'), get('/api/version'), get('/api/v0/models'), get('/props'), get('/version')]);
    if (h && h.service === 'strata')
        return { kind: 'PolyStrata', model: h.model || '', context: h.max_context || null, loaded: h.loaded !== false, monitor: true };
    if (ollama?.version)
        return { kind: 'Ollama', version: ollama.version, tooOld: !newer(ollama.version, KINDS.Ollama.minVersion) };
    if (Array.isArray(lms?.data)) {
        const m = lms.data.find((x) => x.state === 'loaded' && x.type !== 'embeddings') || null;
        return { kind: 'LM Studio', model: m?.id || '', context: m?.loaded_context_length || null, loaded: !!m };
    }
    if (props?.default_generation_settings || props?.build_info) {
        return { kind: 'llama.cpp', version: String(props.build_info || ''), context: props.default_generation_settings?.n_ctx || props.n_ctx || null, model: String(props.model_path || '').split('/').pop() };
    }
    if (vllm?.version) {
        const ms2 = await get('/v1/models');
        const m = ms2?.data?.[0];
        return { kind: 'vLLM', version: vllm.version, model: m?.id || '', context: m?.max_model_len || null };
    }
    if (await get('/health/liveliness', true))
        return { kind: 'LiteLLM' };
    return { kind: 'Compatible server', model: h?.model || '' };
}
// This machine's IPv4 networks as /24 ranges (a bigger network is only scanned around this machine's own address).
export function localSubnets(ifaces = os.networkInterfaces()) {
    const out = new Set();
    for (const list of Object.values(ifaces))
        for (const a of list || []) {
            if (a.family !== 'IPv4' && Number(a.family) !== 4)
                continue;
            if (a.internal || !/^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(a.address))
                continue;
            out.add(a.address.split('.').slice(0, 3).join('.'));
        }
    return [...out];
}
// Finds every host on this PC and its /24 networks, on the usual local model ports.
export async function scan({ subnets = localSubnets(), ports = SCAN_PORTS } = {}) {
    if (state.scanning)
        return state.scanning;
    state.scanning = (async () => {
        const targets = ports.map((p) => `http://127.0.0.1:${p}`);
        for (const net of subnets)
            for (let i = 1; i < 255; i++)
                for (const p of ports)
                    targets.push(`http://${net}.${i}:${p}`);
        const self = new Set(Object.values(os.networkInterfaces()).flat().map((a) => a?.address));
        const found = [];
        let next = 0;
        await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
            while (next < targets.length) {
                const t = targets[next++];
                const hit = await probe(t);
                if (hit)
                    found.push({ ...hit, ...(await identify(hit.url)) });
            }
        }));
        // The same server on 127.0.0.1 and on this machine's LAN address: keep the 127.0.0.1 one.
        const seen = new Set();
        state.found = found.filter((f) => {
            const u = new URL(f.url), key = (self.has(u.hostname) || u.hostname === '127.0.0.1' ? 'self' : u.hostname) + ':' + u.port;
            if (seen.has(key))
                return false;
            seen.add(key);
            return true;
        }).sort((a, b) => a.url.localeCompare(b.url));
        for (const f of state.found)
            state.up.set(f.url, !f.needsKey && !f.noAnthropic);
        state.scannedAt = Date.now();
        pick();
        return state.found;
    })().finally(() => { state.scanning = null; });
    return state.scanning;
}
// Chooses the host runs use now: yours if it is up, else (auto on) the first found host that is up, else none (Claude).
function pick() {
    const c = configured();
    if (c && state.up.get(c) && mayUse(c))
        return (state.active = c);
    if (autoOn()) {
        const f = state.found.find((h) => state.up.get(h.url) && mayUse(h.url));
        if (f)
            return (state.active = f.url);
    }
    return (state.active = '');
}
// Re-checks your host and the found ones. With nothing up and auto on, scans the network again now and then.
export async function check() {
    const c = configured();
    const urls = [...new Set([c, ...state.found.map((f) => f.url)].filter(Boolean))];
    await Promise.all(urls.map(async (u) => {
        const r = await probe(u, 2500);
        state.up.set(u, !!r && !r.needsKey && !r.noAnthropic); // a host that turns the key down, or has no Anthropic API, is never used
        const f = state.found.find((x) => x.url === u);
        if (f && r) {
            f.needsKey = !!r.needsKey;
            f.noAnthropic = !!r.noAnthropic;
        }
    }));
    pick();
    if (state.active)
        state.info.set(state.active, await identify(state.active)); // which model is loaded (the default for bots and helpers), and its context
    if (!state.active && autoOn() && Date.now() - state.scannedAt > RESCAN_EVERY)
        scan().catch(() => { });
    return status();
}
// The host runs go to right now, or '' for Claude (with local models only on: for nothing). Synchronous: it reads the last check.
export const activeLocalUrl = () => (state.active && mayUse(state.active) ? state.active : '');
// The host's live monitor numbers (PolyStrata's /metrics: state, speed, GPU, memory, history, recent requests), for the
// monitor in Settings → Local model host. Fetched here with the key, so the browser never needs the key or plain HTTP.
// The host in use, else the preferred one. Only the parts the monitor shows are passed on.
export async function metrics() {
    const url = state.active || configured();
    if (!url)
        return { ok: false, error: 'No local model host set' };
    try {
        const key = localKey();
        const r = await fetch(`${url}/metrics`, { headers: { 'x-api-key': key, authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(4000) });
        if (r.status === 404)
            return { ok: false, url, error: 'This host has no live monitor (/metrics)' };
        if (!r.ok)
            return { ok: false, url, error: r.status === 401 || r.status === 403 ? 'The host turned down the API key' : `The host answered ${r.status}` };
        const m = await r.json();
        const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o && k in o).map((k) => [k, o[k]]));
        return { ok: true, url, time: m.time,
            engine: pick(m.engine, ['model', 'context', 'max_context', 'version', 'experts', 'expert_slots', 'drafting']),
            live: m.live || {}, totals: m.totals || {}, bottleneck: pick(m.bottleneck, ['code', 'severity', 'summary']),
            hardware: m.hardware || {}, hardware_static: pick(m.hardware_static, ['gpu_name', 'cpu_name', 'cores', 'threads']),
            history: m.history || {},
            requests: (Array.isArray(m.requests) ? m.requests : []).slice(-8).reverse().map((q) => pick(q, ['id', 'time', 'duration_s', 'finish', 'prompt_tokens', 'reused', 'output_tokens', 'prompt_total'])) };
    }
    catch (e) {
        return { ok: false, url, error: e.name === 'TimeoutError' ? 'The host isn’t answering' : e.message };
    }
}
// ---------- switching the model on the host (PolyStrata) ----------
// PolyStrata keeps one of its installed models in memory: GET /api/models lists them, POST /api/models/load changes it.
// A switch waits for running replies (up to 2 minutes) and then loads, so it runs here while Settings asks how it goes.
const SWITCH_MS = 290_000; // under fetch's own 5-minute limit
let switching = null, switchError = '';
async function hostApi(url, path, body = null, ms = 6000) {
    const key = localKey();
    const r = await fetch(url + path, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(ms),
        headers: { 'x-api-key': key, authorization: `Bearer ${key}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = await r.json().catch(() => null);
    if (!r.ok)
        throw new Error(r.status === 401 || r.status === 403 ? 'The host turned down the API key' : String(j?.error?.message || j?.error || `The host answered ${r.status}`).slice(0, 300));
    return j;
}
// Local bots set to one of these names. They move along with a switch: the host may refuse the name of a model that isn't loaded.
const botsOn = (names) => q("SELECT id, name, model FROM bots WHERE provider='local'").all().filter((b) => names.includes(b.model));
// → { ok, url, models: [{ id, name, context, current, problem }], bots, switching, error }; ok: false when the host can't switch models.
export async function hostModels() {
    const url = activeLocalUrl(), now = { url, switching: switching?.model || '', error: switchError };
    if (!url)
        return { ok: false, models: [], bots: [], ...now };
    try {
        const j = await hostApi(url, '/api/models');
        if (!Array.isArray(j?.models) || !j.models.some((m) => 'current' in m))
            return { ok: false, models: [], bots: [], ...now }; // not PolyStrata
        const cur = j.models.find((m) => m.current);
        return { ok: true, ...now, bots: cur ? botsOn([cur.id, ...(cur.aliases || [])]).map((b) => b.name) : [],
            models: j.models.map((m) => ({ id: String(m.id), name: String(m.display_name || m.id), context: m.context || null, current: !!m.current, problem: m.status === 'unavailable' ? String(m.problem || 'It can’t run') : '' })) };
    }
    catch {
        return { ok: false, models: [], bots: [], ...now };
    }
}
// Checks the model, then switches in the background. Resolves { done } once the switch is under way; done resolves true when it worked.
export async function switchModel(url, model) {
    if (switching)
        throw new Error('The host is already switching models');
    if (!url || url !== activeLocalUrl())
        throw new Error('The host in use changed. Reopen Local model host.');
    switching = { url, model };
    switchError = '';
    let names = [];
    try {
        const list = (await hostApi(url, '/api/models'))?.models || [];
        const to = list.find((m) => m.id === model), from = list.find((m) => m.current);
        if (!to)
            throw new Error('The host doesn’t have that model');
        if (to.status === 'unavailable')
            throw new Error(String(to.problem || 'That model can’t run on the host'));
        if (from && from.id !== model)
            names = [from.id, ...(from.aliases || [])];
    }
    catch (e) {
        switching = null;
        throw e;
    }
    const done = (async () => {
        try {
            await hostApi(url, '/api/models/load', { model }, SWITCH_MS);
            for (const b of botsOn(names))
                q('UPDATE bots SET model=? WHERE id=?').run(model, b.id);
            return true;
        }
        catch (e) {
            switchError = e.name === 'TimeoutError' ? 'The host didn’t finish switching within 5 minutes. Check its window.' : e.message;
            return false;
        }
        finally {
            await check().catch(() => { });
            switching = null;
        }
    })();
    return { done };
}
// Settings → Local model host → Test connection: each step in order, stopping at the first that fails, with what
// to do about it, worded for the kind of host it is (KINDS). key: one typed in the form (not saved yet), else the saved key.
// A step can pass with a warning (warn: true), e.g. a context too small for Claude Code.
const PORT_KIND = { 11434: 'Ollama', 1234: 'LM Studio', 8000: 'vLLM', 4000: 'LiteLLM' };
export async function testHost(rawUrl, typedKey = '') {
    const steps = [], add = (id, ok, text, fix = '', warn = false) => { steps.push({ id, ok, text, fix, warn }); return ok; };
    let url = trimUrl(rawUrl);
    if (url && !/^https?:\/\//i.test(url))
        url = 'http://' + url;
    let port = '';
    try {
        const u = new URL(url);
        port = u.port || (u.protocol === 'https:' ? '443' : '80');
    }
    catch {
        add('address', false, 'That isn’t an address', 'Type it like http://10.0.0.50:11434');
        return { url, steps };
    }
    const key = String(typedKey || '').trim() || localKey();
    // 1. Reachable at all?
    let reached = false;
    try {
        await fetch(url + '/', { signal: AbortSignal.timeout(4000) });
        reached = true;
    }
    catch { }
    if (!reached) {
        const guess = KINDS[PORT_KIND[port]];
        add('reach', false, `Can’t reach ${url}`, `Check that the model server is running and that the firewall on that computer allows port ${port}. ${guess ? `If it’s ${PORT_KIND[port]}: ${guess.listen}` : 'It must listen on the network (0.0.0.0), not only on 127.0.0.1.'}`);
        return { url, steps };
    }
    const who = await identify(url, 3000), tips = KINDS[who.kind] || {};
    add('reach', true, `Reached ${who.kind}${who.version ? ` ${who.version.slice(0, 20)}` : ''} at ${url}`);
    if (who.tooOld) {
        add('version', false, `${who.kind} ${who.version} is too old`, tips.update);
        return { url, steps, ...who };
    }
    // 2. Speaks the API, and takes the key?
    const h = { 'x-api-key': key, authorization: `Bearer ${key}`, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
    let r, models = [];
    try {
        r = await fetch(`${url}/v1/models?limit=100`, { headers: h, signal: AbortSignal.timeout(6000) });
    }
    catch { }
    if (r && (r.status === 401 || r.status === 403)) {
        add('key', false, key === 'local-model' ? `${who.kind} wants an API key` : `${who.kind} turned down the API key`, `Copy the key from ${who.kind === 'Compatible server' ? 'the server' : who.kind}’s settings and paste it in the API key box.`);
        return { url, steps, ...who };
    }
    if (!r || !r.ok) {
        add('api', false, `${who.kind} doesn’t list models at /v1/models (${r ? r.status : 'no answer'})`, tips.update || 'Check the port: it may be the server’s web page, not its API.');
        return { url, steps, ...who };
    }
    try {
        models = ((await r.json()).data || []).map((x) => x.id).filter(Boolean);
    }
    catch { }
    let m0;
    try {
        m0 = await fetch(`${url}/v1/messages`, { method: 'POST', headers: h, body: '{}', signal: AbortSignal.timeout(6000) });
    }
    catch { }
    if (m0 && (m0.status === 404 || m0.status === 405)) {
        add('api', false, `${who.kind} has no Anthropic-style API (/v1/messages)`, tips.update || 'Nimbus needs /v1/messages (Anthropic’s API). Put LiteLLM in front of it, or use a host that has it.');
        return { url, steps, ...who, models };
    }
    add('api', true, key === 'local-model' ? `${who.kind} answers (no key needed)` : `${who.kind} accepted the API key`);
    if (!add('models', models.length > 0, models.length ? `Model: ${models.slice(0, 3).join(', ')}${models.length > 3 ? ` and ${models.length - 3} more` : ''}` : 'No models are available', tips.model || 'Load a model on the server first.'))
        return { url, steps, ...who, models };
    // Context: Claude Code needs room for its own instructions and tools.
    if (who.context)
        add('context', true, `${Math.round(who.context / 1024)}K context${who.context < MIN_CONTEXT ? ': too small for bots to work well' : ''}`, who.context < MIN_CONTEXT ? tips.context || `Raise the context to ${MIN_CONTEXT} or more.` : '', who.context < MIN_CONTEXT);
    else if (tips.context)
        add('context', true, 'Context size not reported', tips.context, true);
    // 3. A real reply.
    const t0 = Date.now(), model = who.model && models.includes(who.model) ? who.model : models[0];
    try {
        const m = await fetch(`${url}/v1/messages`, { method: 'POST', headers: h, signal: AbortSignal.timeout(120000),
            body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with just: OK' }] }) });
        const j = await m.json().catch(() => ({}));
        const text = (j.content || []).map((c) => c.text || '').join('').trim();
        add('reply', m.ok, m.ok ? `${model} replied in ${((Date.now() - t0) / 1000).toFixed(1)} s${text ? `: “${text.slice(0, 40)}”` : ''}`
            : `Sending a message failed (${m.status}${j.error?.message ? `: ${String(j.error.message).slice(0, 120)}` : ''})`, `Check ${who.kind}’s own log.`);
    }
    catch {
        add('reply', false, 'No reply within 2 minutes', 'The model may still be loading; try again in a minute.');
    }
    return { url, steps, ...who, models, ok: steps.every((x) => x.ok) };
}
export function status() {
    return {
        active: activeLocalUrl(), configured: configured(), auto: autoOn(), configuredPublic: !!configured() && !isPrivateUrl(configured()),
        configuredUp: configured() ? !!state.up.get(configured()) : null,
        keyRejected: configured() ? keyRejected.has(configured()) : false, hasKey: localKey() !== 'local-model',
        hosts: state.found.map((f) => ({ ...f, up: !!state.up.get(f.url) })),
        configuredHost: state.found.find((f) => f.url === configured()) || null,
        scannedAt: state.scannedAt || null, scanning: !!state.scanning,
        options: modelOptions(), ranges: OPTION_RANGES, // Model settings, and what the host in use holds
        loaded: state.active ? { kind: state.info.get(state.active)?.kind || '', context: hostContext(state.active), tip: KINDS[state.info.get(state.active)?.kind]?.context || '' } : null,
    };
}
let timer = null;
export function startLocalHosts() {
    if (timer)
        return;
    check().catch(() => { });
    timer = setInterval(() => check().catch(() => { }), CHECK_EVERY);
    timer.unref?.();
}
