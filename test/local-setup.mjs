// Generated from src/test/local-setup.mts by npm run build. Edit the TypeScript source.
// Guided local model setup: hardware picks a tool-capable model, each runtime gets a plan,
// vLLM returns a start command, and a missing runtime is refused.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-localsetup-'));
process.env.NIMBUS_DATA = tmp;
const { pickModel, planSetup, RUNTIMES, setupStatus } = await import('../localsetup.js');
const { db } = await import('../db.js');
let pass = 0;
const failed = [];
const t = (name, cond) => { if (cond) {
    pass++;
    console.log('  ok  ', name);
}
else {
    failed.push(name);
    console.log('  FAIL', name);
} };
const small = { os: 'linux', arch: 'x64', ramGb: 16, diskGb: 40, gpu: '', vramGb: 0, cuda: false, cpu: 'cpu' };
const gpu = { os: 'linux', arch: 'x64', ramGb: 64, diskGb: 200, gpu: 'NVIDIA RTX 4090', vramGb: 24, cuda: true, cpu: 'cpu' };
const tight = { os: 'linux', arch: 'x64', ramGb: 16, diskGb: 10, gpu: '', vramGb: 0, cuda: false, cpu: 'cpu' };
t('five runtimes are offered', RUNTIMES.map((r) => r.id).join() === 'ollama,llama.cpp,strata,polystrata,vllm');
t('a 16 GB CPU box gets Qwen3 8B', pickModel(small, 'ollama') === 'qwen3:8b');
t('a 24 GB card gets Qwen3-Coder', pickModel(gpu, 'ollama') === 'qwen3-coder:30b');
t('llama.cpp on a small disk stays on a small GGUF', ['qwen3:4b', 'qwen3:8b'].includes(pickModel(tight, 'llama.cpp')));
const ollama = planSetup('ollama', gpu);
t('Ollama plans a LAN listen and 32K or more context', ollama.install && ollama.port === 11434 && ollama.context >= 32768 && /OLLAMA_HOST/.test(ollama.command));
const llama = planSetup('llama.cpp', gpu);
t('llama.cpp plans --jinja and a GGUF', llama.install && /--jinja/.test(llama.command) && llama.port === 8080);
const vllm = planSetup('vllm', gpu);
t('vLLM is not installed automatically and writes a serve command', !vllm.install && /vllm serve/.test(vllm.command) && /--max-model-len/.test(vllm.command));
const strata = planSetup('strata', tight);
t('Strata on a small disk is refused', strata.ok === false && /disk/i.test(strata.reason + strata.warn.join(' ')));
let bad = false;
try {
    planSetup('lmstudio', gpu);
}
catch {
    bad = true;
}
t('an unknown runtime is refused', bad);
const status = setupStatus();
t('setup status reports this machine and the runtime plans', status.hardware.ramGb > 0 && status.runtimes.length === 5 && status.runtimes[0].plan.runtime === 'ollama');
t('setup status can plan a chosen model', setupStatus({ model: 'qwen3:4b' }).runtimes[0].plan.model === 'qwen3:4b');
db.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
