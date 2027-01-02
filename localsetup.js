// Generated from src/localsetup.ts by npm run build. Edit the TypeScript source.
// Guided local model setup: pick Ollama, llama.cpp, Strata, PolyStrata or vLLM, then Nimbus installs,
// starts and connects it on this server or a linked Windows PC. vLLM is planned here and started by the user.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { DATA_DIR, getSetting, setSetting } from './db.js';
import { check as checkLocal, testHost, MIN_CONTEXT } from './localhost.js';
import * as PC from './pc.js';
export const RUNTIMES = [
    { id: 'ollama', name: 'Ollama', port: 11434, install: true, blurb: 'Easiest. Nimbus installs it, downloads a tool-capable model and starts it.' },
    { id: 'llama.cpp', name: 'llama.cpp', port: 8080, install: true, blurb: 'A small server and a GGUF file. Good when you want a known model and flags.' },
    { id: 'strata', name: 'Strata', port: 8080, install: true, blurb: 'Runs large models on a consumer GPU. Needs a lot of disk.' },
    { id: 'polystrata', name: 'PolyStrata', port: 8080, install: true, blurb: 'Mixture-of-experts models on 8–12 GB cards. Needs a lot of disk and RAM.' },
    { id: 'vllm', name: 'vLLM', port: 8000, install: false, blurb: 'Best on a Linux GPU machine. Nimbus writes the start command; you run it.' },
];
const ROOT = () => path.join(DATA_DIR, 'local-host');
const STATE = () => path.join(ROOT(), 'setup.json');
const LOG = () => path.join(ROOT(), 'setup.log');
const PID = () => path.join(ROOT(), 'host.pid');
const LLAMA_TAG = 'b13880';
const LLAMA = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}`;
const OLLAMA_VER = '0.40.26';
const MODELS = {
    'qwen3:4b': { name: 'Qwen3 4B', ollama: 'qwen3:4b', diskGb: 4, ramGb: 8, vramGb: 0, gguf: { file: 'Qwen3-4B-Q4_K_M.gguf', url: 'https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf', sha: '7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5', bytes: 2497280256 } },
    'qwen3:8b': { name: 'Qwen3 8B', ollama: 'qwen3:8b', diskGb: 8, ramGb: 12, vramGb: 8, gguf: { file: 'Qwen3-8B-Q4_K_M.gguf', url: 'https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf', sha: 'd98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785', bytes: 5027783488 } },
    'qwen3:14b': { name: 'Qwen3 14B', ollama: 'qwen3:14b', diskGb: 12, ramGb: 20, vramGb: 12, gguf: { file: 'Qwen3-14B-Q4_K_M.gguf', url: 'https://huggingface.co/Qwen/Qwen3-14B-GGUF/resolve/main/Qwen3-14B-Q4_K_M.gguf', sha: '500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0', bytes: 9001752960 } },
    'qwen3-coder:30b': { name: 'Qwen3-Coder 30B', ollama: 'qwen3-coder:30b', diskGb: 22, ramGb: 32, vramGb: 20, gguf: null },
};
let job = null;
const progress = new Map();
const which = (bin) => { try {
    return execFileSync('which', [bin], { encoding: 'utf8' }).trim();
}
catch {
    return '';
} };
const run = (cmd, args, opt = {}) => new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd: opt.cwd, env: { ...process.env, ...opt.env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const take = (d) => { out += d; if (out.length > 200_000)
        out = out.slice(-100_000); };
    p.stdout.on('data', take);
    p.stderr.on('data', take);
    const t = setTimeout(() => { try {
        p.kill('SIGKILL');
    }
    catch { } reject(new Error(`${cmd} ran too long`)); }, opt.timeout ?? 30 * 60_000);
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => { clearTimeout(t); code ? reject(new Error((out.trim() || `${cmd} failed`).slice(-400))) : resolve(out); });
});
export function readHardware() {
    let gpu = '', vramGb = 0, cuda = false;
    try {
        const line = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 4000 }).trim().split('\n')[0];
        const [name, mem] = line.split(',').map((s) => s.trim());
        if (name) {
            gpu = name;
            vramGb = Math.round(Number(mem) / 1024);
            cuda = true;
        }
    }
    catch { }
    let diskGb = 0;
    try {
        const s = fs.statfsSync(DATA_DIR);
        diskGb = Math.floor((s.bavail * s.bsize) / 1024 ** 3);
    }
    catch { }
    return { os: process.platform, arch: process.arch, ramGb: Math.round(os.totalmem() / 1024 ** 3), diskGb, gpu, vramGb, cuda, cpu: os.cpus()[0]?.model || '' };
}
export function pickModel(hw, runtime) {
    if (runtime === 'strata' || runtime === 'polystrata')
        return hw.ramGb >= 32 && (hw.vramGb >= 12 || hw.ramGb >= 64) ? 'qwen3-coder:30b' : 'qwen3:8b';
    if (hw.vramGb >= 20 && hw.diskGb >= 24)
        return 'qwen3-coder:30b';
    if (hw.vramGb >= 12 && hw.diskGb >= 12)
        return 'qwen3:14b';
    if ((hw.vramGb >= 8 || hw.ramGb >= 16) && hw.diskGb >= 8)
        return 'qwen3:8b';
    return 'qwen3:4b';
}
function lanUrl(port) {
    for (const list of Object.values(os.networkInterfaces()))
        for (const a of list || []) {
            if ((a.family === 'IPv4' || Number(a.family) === 4) && !a.internal && /^(10|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(a.address))
                return `http://${a.address}:${port}`;
        }
    return `http://127.0.0.1:${port}`;
}
export function planSetup(runtime, hw = readHardware(), want = '') {
    const spec = RUNTIMES.find((r) => r.id === runtime);
    if (!spec)
        throw new Error('Pick Ollama, llama.cpp, Strata, PolyStrata or vLLM');
    const model = (want && want in MODELS ? want : pickModel(hw, spec.id));
    const m = MODELS[model];
    const warn = [];
    if (!hw.gpu)
        warn.push('This machine has no NVIDIA card that Nimbus can see. A model will run on the processor, which is slow for bots.');
    if (hw.ramGb < 16)
        warn.push(`This machine has ${hw.ramGb} GB of RAM. Bots need room for a 32K context.`);
    const needDisk = spec.id === 'strata' || spec.id === 'polystrata' ? 80 : m.diskGb + 3;
    if (hw.diskGb && hw.diskGb < needDisk)
        warn.push(`About ${needDisk} GB of free disk is needed; this machine has ${hw.diskGb} GB.`);
    if ((spec.id === 'strata' || spec.id === 'polystrata') && hw.ramGb < 16)
        warn.push(`${spec.name} is meant for a PC with more RAM than this.`);
    if (spec.id === 'vllm' && hw.os !== 'linux')
        warn.push('vLLM is meant for Linux with an NVIDIA card.');
    if (spec.id === 'vllm' && !hw.cuda)
        warn.push('vLLM wants an NVIDIA card. Without one it is a poor fit.');
    const context = hw.vramGb >= 10 || hw.ramGb >= 32 ? 65536 : MIN_CONTEXT;
    const host = '0.0.0.0';
    const command = spec.id === 'vllm'
        ? `vllm serve ${m.ollama === 'qwen3-coder:30b' ? 'Qwen/Qwen3-Coder-30B-A3B-Instruct' : `Qwen/${m.name.replace(' ', '-')}`} --host ${host} --port ${spec.port} --max-model-len ${context}`
        : spec.id === 'ollama' ? `OLLAMA_HOST=${host}:${spec.port} OLLAMA_CONTEXT_LENGTH=${context} ollama serve`
            : spec.id === 'llama.cpp' ? `llama-server -m ${m.gguf?.file || 'model.gguf'} --host ${host} --port ${spec.port} -c ${context} --jinja`
                : spec.id === 'polystrata' ? `polystrata serve -d --host ${host} --port ${spec.port} --api-key <key>`
                    : `START-HERE.bat --yes`;
    const diskOk = !hw.diskGb || hw.diskGb >= Math.min(needDisk, spec.install ? needDisk : 1);
    const ok = spec.id === 'vllm' ? true : diskOk && !(spec.id !== 'ollama' && spec.id !== 'llama.cpp' && hw.diskGb > 0 && hw.diskGb < 40);
    return {
        runtime: spec.id, name: spec.name, port: spec.port, install: spec.install, model, modelName: m.name, context,
        diskGb: needDisk, url: lanUrl(spec.port), command, warn, ok,
        reason: ok ? '' : `Not enough free disk for ${spec.name} on this machine.`,
    };
}
function saved() { try {
    return JSON.parse(fs.readFileSync(STATE(), 'utf8'));
}
catch {
    return null;
} }
function saveState(s) { fs.mkdirSync(ROOT(), { recursive: true, mode: 0o700 }); fs.writeFileSync(STATE(), JSON.stringify(s, null, 2)); }
function note(text) {
    if (!job)
        return;
    job.step = text;
    job.log.push(text);
    if (job.log.length > 40)
        job.log.shift();
    try {
        fs.appendFileSync(LOG(), `${new Date().toISOString()} ${text}\n`);
    }
    catch { }
}
async function sha256(file) {
    const h = crypto.createHash('sha256'), s = fs.createReadStream(file);
    for await (const chunk of s)
        h.update(chunk);
    return h.digest('hex');
}
async function download(url, file, sha = '') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && (!sha || await sha256(file) === sha)) {
        note(`Already have ${path.basename(file)}`);
        return;
    }
    note(`Downloading ${path.basename(file)}`);
    const r = await fetch(url, { redirect: 'follow' });
    if (!r.ok || !r.body)
        throw new Error(`Download failed: ${url}`);
    const part = file + '.part', out = fs.createWriteStream(part);
    const reader = r.body.getReader();
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done)
                break;
            if (!out.write(value))
                await new Promise((ok) => out.once('drain', () => ok()));
        }
    }
    finally {
        out.end();
        await new Promise((ok, bad) => { out.on('finish', () => ok()); out.on('error', bad); });
    }
    if (sha && await sha256(part) !== sha) {
        fs.rmSync(part, { force: true });
        throw new Error(`Checksum mismatch: ${path.basename(file)}`);
    }
    fs.renameSync(part, file);
}
async function zstdBin() {
    if (which('zstd'))
        return 'zstd';
    const dir = path.join(ROOT(), 'zstd'), bin = path.join(dir, 'zstd');
    if (fs.existsSync(bin))
        return bin;
    if (!which('gcc') || !which('make'))
        throw new Error('Ollama’s Linux package needs zstd. Install zstd, or gcc and make so Nimbus can build it.');
    const tar = path.join(ROOT(), 'zstd-1.5.7.tar.gz');
    await download('https://github.com/facebook/zstd/releases/download/v1.5.7/zstd-1.5.7.tar.gz', tar, 'eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3');
    fs.mkdirSync(dir, { recursive: true });
    await run('tar', ['-xzf', tar, '-C', dir, '--strip-components=1']);
    note('Building zstd');
    await run('make', ['-j', String(Math.max(1, os.cpus().length)), '-C', dir, 'zstd-release'], { timeout: 10 * 60_000 });
    fs.copyFileSync(path.join(dir, 'zstd'), bin);
    fs.chmodSync(bin, 0o755);
    return bin;
}
function writeStart(script) {
    const file = path.join(ROOT(), 'start-host.sh');
    fs.writeFileSync(file, script, { mode: 0o755 });
    return file;
}
function hostPid() { try {
    return Number(fs.readFileSync(PID(), 'utf8')) || 0;
}
catch {
    return 0;
} }
function alive(pid) { try {
    process.kill(pid, 0);
    return true;
}
catch {
    return false;
} }
export function localHostState() {
    const pid = hostPid(), rec = saved();
    if (pid && alive(pid))
        return 'running';
    return rec?.start ? 'ready' : '';
}
export async function controlLocal(action) {
    const rec = saved();
    if (!rec?.start)
        throw Object.assign(new Error('Set up a model on this server first.'), { status: 409 });
    if (action === 'start') {
        if (localHostState() === 'running')
            throw Object.assign(new Error('The model is already running.'), { status: 409 });
        const log = fs.openSync(path.join(ROOT(), 'host.log'), 'a');
        const child = spawn(rec.start, [], { cwd: ROOT(), detached: true, stdio: ['ignore', log, log] });
        child.unref();
        fs.writeFileSync(PID(), String(child.pid));
        return { state: 'running' };
    }
    if (action === 'stop') {
        const pid = hostPid();
        if (!pid || !alive(pid))
            throw Object.assign(new Error('No Nimbus-managed model is running.'), { status: 409 });
        try {
            process.kill(-pid, 'SIGTERM');
        }
        catch {
            try {
                process.kill(pid, 'SIGTERM');
            }
            catch { }
        }
        fs.rmSync(PID(), { force: true });
        return { state: 'ready' };
    }
    throw Object.assign(new Error('Unknown model action.'), { status: 400 });
}
async function waitFor(url, key, ms = 180_000) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
        const r = await testHost(url, key).catch(() => null);
        if (r?.ok)
            return r;
        await new Promise((ok) => setTimeout(ok, 2000));
    }
    throw new Error('The model started but did not answer in time. Check data/local-host/host.log.');
}
async function setupOllama(plan) {
    const dir = path.join(ROOT(), 'ollama');
    let bin = which('ollama');
    if (!bin) {
        const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
        const pack = path.join(ROOT(), `ollama-linux-${arch}.tar.zst`);
        const sums = {
            amd64: 'af4d3fd9162092b20626fcf1c28903d45fffe4b32a58a10343121467122a802d',
            arm64: '9be76f2e6c315b9d60b4a4bdcf6620e91bb742ab238f0daffb71a4c8e110aaaa',
        };
        await download(`https://github.com/ollama/ollama/releases/download/v${OLLAMA_VER}/ollama-linux-${arch}.tar.zst`, pack, sums[arch]);
        const zstd = await zstdBin();
        fs.mkdirSync(dir, { recursive: true });
        note('Unpacking Ollama');
        await run(zstd, ['-d', '-f', pack, '-o', pack.replace(/\.zst$/, '')]);
        await run('tar', ['-xf', pack.replace(/\.zst$/, ''), '-C', dir]);
        bin = path.join(dir, 'bin', 'ollama');
        if (!fs.existsSync(bin))
            throw new Error('The Ollama package did not contain bin/ollama.');
        fs.chmodSync(bin, 0o755);
    }
    const lib = fs.existsSync(path.join(dir, 'lib', 'ollama')) ? path.join(dir, 'lib', 'ollama') : '';
    const start = writeStart(`#!/bin/sh
cd "$(dirname "$0")"
export OLLAMA_HOST=0.0.0.0:${plan.port}
export OLLAMA_CONTEXT_LENGTH=${plan.context}
${lib ? `export LD_LIBRARY_PATH="${lib}:$LD_LIBRARY_PATH"` : ''}
exec "${bin}" serve
`);
    saveState({ runtime: 'ollama', start, port: plan.port, model: plan.model, url: plan.url });
    await controlLocal('start');
    note(`Downloading ${plan.model}`);
    await run(bin, ['pull', MODELS[plan.model].ollama], { env: { OLLAMA_HOST: `127.0.0.1:${plan.port}` }, timeout: 2 * 60 * 60_000 });
}
async function llamaPack(hw) {
    if (hw.cuda) {
        let cuda = '';
        try {
            cuda = execFileSync('nvidia-smi', [], { encoding: 'utf8' });
        }
        catch { }
        if (/CUDA[^:\n]*Version:\s*1[3-9]/.test(cuda) || /CUDA[^:\n]*Version:\s*13/.test(cuda))
            return [
                { name: `llama-${LLAMA_TAG}-bin-ubuntu-cuda-13.5-x64.tar.gz`, sha: 'b5ba99671a7593b0d8ab798eb7985f633dd88f669e32b25720e4e90c7876366b' },
                { name: `cudart-llama-${LLAMA_TAG}-bin-ubuntu-cuda-13.5-x64.tar.gz`, sha: '24ef427d8374d0b6ec821f4e53caf7abefbe874056489d0dcb1c2f0c6ff5acb8' },
            ];
        return [
            { name: `llama-${LLAMA_TAG}-bin-ubuntu-cuda-12.8-x64.tar.gz`, sha: 'dfeb2fefaca387a269491794b9226ec448275d13bebbb88bb4e9210805f28491' },
            { name: `cudart-llama-${LLAMA_TAG}-bin-ubuntu-cuda-12.8-x64.tar.gz`, sha: '678db8c92426e809849e95dc90bd18e1e77906dd65b5e7a8f1e83c038e3196a1' },
        ];
    }
    return [{ name: `llama-${LLAMA_TAG}-bin-ubuntu-x64.tar.gz`, sha: '968a0f3ce8e134d4495c13cbe3eedbbbd3f41e5955024181b2bdbf8d9d5cb2f6' }];
}
async function setupLlama(plan, hw) {
    const model = MODELS[plan.model];
    if (!model.gguf)
        throw new Error('That model is only set up through Ollama. Pick a smaller llama.cpp model.');
    const binDir = path.join(ROOT(), 'llama');
    fs.mkdirSync(binDir, { recursive: true });
    for (const pack of await llamaPack(hw)) {
        const file = path.join(ROOT(), pack.name);
        await download(`${LLAMA}/${pack.name}`, file, pack.sha);
        await run('tar', ['-xzf', file, '-C', binDir]);
    }
    const server = (() => { const walk = (d) => { for (const n of fs.readdirSync(d)) {
        const p = path.join(d, n);
        if (n === 'llama-server')
            return p;
        if (fs.statSync(p).isDirectory()) {
            const hit = walk(p);
            if (hit)
                return hit;
        }
    } return ''; }; return walk(binDir); })();
    if (!server)
        throw new Error('llama-server was not in the download.');
    fs.chmodSync(server, 0o755);
    const gguf = path.join(ROOT(), model.gguf.file);
    await download(model.gguf.url, gguf, model.gguf.sha);
    const start = writeStart(`#!/bin/sh
cd "$(dirname "$0")"
export LD_LIBRARY_PATH="${path.dirname(server)}:$LD_LIBRARY_PATH"
exec "${server}" -m "${gguf}" --host 0.0.0.0 --port ${plan.port} -c ${plan.context} --jinja -np 1
`);
    saveState({ runtime: 'llama.cpp', start, port: plan.port, model: plan.model, url: plan.url });
    await controlLocal('start');
}
async function setupFamily(plan, kind) {
    const repo = kind === 'polystrata' ? 'https://github.com/simplexai-labs/PolyStrata.git' : 'https://github.com/Niko1221/Strata.git';
    const dir = path.join(ROOT(), kind);
    if (!fs.existsSync(path.join(dir, 'setup.sh'))) {
        note(`Downloading ${plan.name}`);
        fs.rmSync(dir, { recursive: true, force: true });
        await run('git', ['clone', '--depth', '1', repo, dir], { timeout: 10 * 60_000 });
    }
    const key = crypto.randomBytes(18).toString('hex');
    note(`Installing a model with ${plan.name}. This can take a long time.`);
    const family = plan.runtime === 'polystrata' ? (readHardware().ramGb < 24 ? 'qwen4-gsq' : 'qwen4') : '';
    const args = kind === 'polystrata'
        ? ['./setup.sh', '--yes', '--host', '0.0.0.0', '--api-key', key, ...(family ? ['--family', family] : [])]
        : ['./setup.sh', '--yes'];
    await run('bash', args, { cwd: dir, timeout: 3 * 60 * 60_000, env: { POLYSTRATA_API_KEY: key, STRATA_API_KEY: key } });
    const start = writeStart(`#!/bin/sh
cd "${dir}"
export STRATA_API_KEY="${key}" POLYSTRATA_API_KEY="${key}"
if [ -x ./setup.sh ]; then exec ./setup.sh; fi
exec bash ./setup.sh
`);
    saveState({ runtime: kind, start, port: plan.port, model: plan.model, url: plan.url, key });
    if (job)
        job.key = key;
    await controlLocal('start');
}
async function runLocal(plan) {
    if (process.platform !== 'linux')
        throw new Error('Automatic setup on this server needs Linux. Use a linked Windows PC, or start the host yourself.');
    fs.mkdirSync(ROOT(), { recursive: true, mode: 0o700 });
    if (plan.runtime === 'ollama')
        await setupOllama(plan);
    else if (plan.runtime === 'llama.cpp')
        await setupLlama(plan, readHardware());
    else if (plan.runtime === 'strata' || plan.runtime === 'polystrata')
        await setupFamily(plan, plan.runtime);
    else
        throw new Error('vLLM is started with the command Nimbus writes.');
    note('Waiting for the model to answer');
    const local = `http://127.0.0.1:${plan.port}`;
    await waitFor(local, job?.key || '');
    const url = plan.url;
    setSetting('local_model_url', url);
    if (job?.key)
        setSetting('local_model_key', job.key);
    await checkLocal().catch(() => { });
    if (job) {
        job.url = url;
        job.status = 'ok';
        job.step = 'Ready';
    }
}
async function runPc(pcId, plan) {
    const pc = PC.pcList().find((p) => p.id === pcId);
    if (!pc?.online)
        throw new Error('That PC is offline. Open Nimbus on it and try again.');
    if (!pc.modelSetup)
        throw new Error('Update the Nimbus Windows app on that PC to set up a model from here.');
    note(`Waiting for ${pc.name} to allow setup`);
    const key = plan.runtime === 'polystrata' || plan.runtime === 'strata' ? crypto.randomBytes(18).toString('hex') : '';
    const result = await PC.setupModel(pcId, { runtime: plan.runtime, model: plan.model, port: plan.port, context: plan.context, key, url: plan.url });
    if (!result.ok)
        throw new Error(result.error || 'The PC could not set up the model.');
    const url = String(result.url || plan.url);
    if (result.key || key)
        setSetting('local_model_key', String(result.key || key));
    setSetting('local_model_url', url);
    await checkLocal().catch(() => { });
    if (job) {
        job.url = url;
        job.key = String(result.key || key);
        job.status = 'ok';
        job.step = 'Ready';
    }
}
export function setupStatus(opts = {}) {
    const where = String(opts.where || 'server');
    const model = String(opts.model || '');
    const serverHw = readHardware();
    const hw = where === 'server' ? serverHw : hardwareFor(where);
    return {
        hardware: serverHw,
        runtimes: RUNTIMES.map((r) => ({ ...r, plan: planSetup(r.id, hw, model) })),
        models: Object.entries(MODELS).map(([id, m]) => ({ id, name: m.name, diskGb: m.diskGb })),
        pcs: PC.pcList().map((p) => ({ id: p.id, name: p.name, online: p.online, setup: !!p.modelSetup, gpu: p.studio?.gpu || null })),
        job: job && { ...job, log: job.log.slice(-12) },
        local: localHostState(),
        saved: saved(),
    };
}
export function notePcProgress(pc, id, message) {
    if (!job || job.where !== String(pc.id))
        return;
    const text = typeof message === 'string' ? message : message && typeof message === 'object' && 'text' in message ? String(message.text) : '';
    if (text) {
        progress.set(String(id), text);
        note(text.slice(0, 200));
    }
}
function hardwareFor(where) {
    const hw = readHardware();
    if (where === 'server')
        return hw;
    const pc = PC.pcList().find((p) => String(p.id) === String(where));
    const gpu = pc?.studio?.gpu;
    if (!gpu)
        return { ...hw, gpu: pc?.name || '', vramGb: 0, cuda: false };
    return { ...hw, gpu: gpu.name, vramGb: Math.round(gpu.total / 1024) || gpu.total, cuda: /nvidia|geforce|rtx|quadro/i.test(gpu.name), ramGb: hw.ramGb, diskGb: hw.diskGb };
}
export async function startSetup(runtime, where, model = '') {
    if (job?.status === 'running')
        throw Object.assign(new Error('A setup is already running.'), { status: 409 });
    const plan = planSetup(runtime, hardwareFor(where), model);
    if (plan.runtime === 'vllm')
        return { plan, vllm: true };
    if (!plan.ok)
        throw Object.assign(new Error(plan.reason), { status: 409 });
    job = { id: crypto.randomBytes(6).toString('hex'), runtime: plan.runtime, where, model: plan.model, status: 'running', step: 'Starting', log: [], url: '', key: '', error: '', started: Date.now() };
    note(`Setting up ${plan.name} with ${plan.modelName}`);
    const work = (where === 'server' ? runLocal(plan) : runPc(Number(where), plan)).catch((e) => {
        if (job) {
            job.status = 'error';
            job.error = e.message;
            job.step = e.message;
        }
    });
    work.catch(() => { });
    return { plan, job: setupStatus().job };
}
export function setupJob() { return job; }
