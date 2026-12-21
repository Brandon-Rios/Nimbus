// Generated from src/test/image-gen.mts by npm run build. Edit the TypeScript source.
// Image generation: Codex session ids, finding the images a session made, and the one-off image run
// other bots hand images to (imagegen.js). Uses a fake codex, so it needs no ChatGPT sign-in and no server.
// Run: node test/image-gen.mjs   (part of npm test)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseLine, createProviderReader, codexImages } from '../providers.js';
import { makeImage, imagePrompt } from '../imagegen.js';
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-imgtest-'));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1e2b5f00000000049454e44ae426082', 'hex');
console.log('Codex sessions and images');
const SID = '01a27dc0-cd40-7701-ad0d-a51e33e098a9';
t('thread.started becomes a session event', JSON.stringify(parseLine('openai', JSON.stringify({ type: 'thread.started', thread_id: SID }))) === JSON.stringify([{ kind: 'session', id: SID }]));
const trace = { steps: [] };
const r = createProviderReader('openai', trace);
r.feed(JSON.stringify({ type: 'thread.started', thread_id: SID }) + '\n' + JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Here it is.' } }) + '\n');
t('the reader keeps it as providerSession, never as the Claude sessionId', r.result.providerSession === SID && r.result.sessionId === null && r.result.finalText === 'Here it is.');
const home = path.join(tmp, 'home'), gdir = path.join(home, '.codex', 'generated_images', SID);
fs.mkdirSync(gdir, { recursive: true });
fs.writeFileSync(path.join(gdir, 'old.png'), PNG);
fs.utimesSync(path.join(gdir, 'old.png'), new Date(Date.now() - 3600e3), new Date(Date.now() - 3600e3));
const since = Date.now() - 5000;
fs.writeFileSync(path.join(gdir, 'new.png'), PNG);
fs.writeFileSync(path.join(gdir, 'notes.txt'), 'x');
t('codexImages lists only this session’s images made since the run started', JSON.stringify(codexImages(SID, since, home).map((f) => path.basename(f))) === '["new.png"]');
t('codexImages refuses a session id that could leave the folder', codexImages('../../etc', 0, home).length === 0 && codexImages('', 0, home).length === 0);
t('codexImages with no folder is empty, not an error', codexImages('ffffffff-0000', 0, home).length === 0);
console.log('One-off image runs (make-image)');
// A fake codex: reads the prompt, writes an image where the real one does, and records its environment.
const bin = path.join(tmp, 'codex');
fs.writeFileSync(bin, `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
let p = ''; process.stdin.on('data', (c) => p += c); process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(path.join(tmp, 'seen.json'))}, JSON.stringify({ prompt: p, env: Object.keys(process.env), args: process.argv.slice(2) }));
  const id = 'aaaaaaaa-1111-2222-3333-444444444444';
  console.log(JSON.stringify({ type: 'thread.started', thread_id: id }));
  if (!p.includes('NO IMAGE')) { const d = path.join(process.env.HOME, '.codex', 'generated_images', id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'exec-1.png'), Buffer.from(${JSON.stringify(PNG.toString('base64'))}, 'base64')); }
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'A red circle on white.' } }));
});`);
fs.chmodSync(bin, 0o755);
process.env.NIMBUS_TEST_SECRET = 'should-not-leak';
const made = await makeImage('A red circle on white', { bin, home });
const seen = JSON.parse(fs.readFileSync(path.join(tmp, 'seen.json'), 'utf8'));
t('returns the image Codex made and its sentence', made.images.length === 1 && fs.existsSync(made.images[0]) && made.text === 'A red circle on white.');
t('the description reaches Codex inside the image-only prompt', seen.prompt === imagePrompt('A red circle on white') && seen.prompt.includes('Do not run commands'));
t('runs in Codex’s read-only sandbox', seen.args.join(' ').includes('-s read-only'));
t('gets no Nimbus environment (secrets stay out)', !seen.env.includes('NIMBUS_TEST_SECRET') && seen.env.includes('HOME'));
fs.rmSync(path.join(home, '.codex', 'generated_images', 'aaaaaaaa-1111-2222-3333-444444444444'), { recursive: true, force: true });
let err = '';
try {
    await makeImage('NO IMAGE please', { bin, home });
}
catch (e) {
    err = e.message;
}
t('no image made: a plain error with Codex’s reply', /^No image was made: A red circle/.test(err));
err = '';
try {
    await makeImage('   ', { bin, home });
}
catch (e) {
    err = e.message;
}
t('an empty description is refused', /Describe the image/.test(err));
err = '';
try {
    await makeImage('x'.repeat(4001), { bin, home });
}
catch (e) {
    err = e.message;
}
t('a very long description is refused', /4,000/.test(err));
t('leaves no work folders behind', !fs.readdirSync(os.tmpdir()).some((f) => f.startsWith('nimbus-image-') && fs.statSync(path.join(os.tmpdir(), f)).mtimeMs > since));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
