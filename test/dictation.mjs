// Generated from src/test/dictation.mts by npm run build. Edit the TypeScript source.
// Dictation: live text while you talk, placing it at the cursor, and the server's speech-to-text route with a stand-in
// speech engine. No microphone, no real engine, no Claude.
// Run: node test/dictation.mjs   (part of npm test)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-dictation-'));
process.env.NIMBUS_DATA = DATA;
process.env.HOME = DATA;
const { LiveText, joinText, placeText } = await import('../public/dictation-live.js');
const { toWav, base64, micError, joinResults } = await import('../public/dictation.js');
let pass = 0;
const failed = [];
const t = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b, what = '') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (v, what) => { if (!v)
    throw new Error(what); };
// Made-up audio at 1000 samples a second, in tenths of a second. The clock only moves when audio does.
const RATE = 1000, chunk = (level) => new Float32Array(100).fill(level);
const tick = () => new Promise((r) => setImmediate(r));
function setup(answer) {
    let clock = 0;
    const calls = [], shown = [];
    const live = new LiveText(async (chunks, partial) => { const secs = chunks.length / 10; calls.push({ secs, partial }); return answer({ secs, partial, n: calls.length, late: (ms) => { clock += ms; } }); }, RATE, (x) => shown.push(x), () => clock);
    const say = async (secs, level = 0.1) => { for (let i = 0; i < Math.round(secs * 10); i++) {
        clock += 100;
        live.push(chunk(level));
        await tick();
    } };
    return { live, calls, shown, say };
}
await t('words appear while talking, and the final text replaces them once', async () => {
    const s = setup(({ secs, partial }) => ({ text: partial ? `guess ${Math.round(secs)}...` : 'The final words.' }));
    await s.say(3);
    ok(s.shown.length >= 2, 'no live text');
    ok(/^guess \d$/.test(s.live.text()), 'guess: ' + s.live.text());
    eq(await s.live.finish(), { text: 'The final words.', incomplete: false });
});
await t('a pause closes a piece; the next one is added after it', async () => {
    let finals = 0;
    const s = setup(({ partial }) => ({ text: partial ? 'hm' : ['First one.', 'Second one.'][finals++] }));
    await s.say(5);
    await s.say(1, 0.0001);
    await s.say(2);
    ok(s.live.text().startsWith('First one.'), s.live.text());
    eq((await s.live.finish()).text, 'First one. Second one.');
    eq(finals, 2, 'careful passes');
    const total = s.calls.filter((c) => !c.partial).reduce((a, c) => a + c.secs, 0);
    ok(Math.abs(total - 8) < 0.11, `all audio once: ${total}`);
});
await t('talking without a pause is still cut, and no audio is lost or sent twice', async () => {
    const s = setup(({ partial, secs }) => ({ text: partial ? '' : String(secs) }));
    await s.say(40);
    await s.live.finish();
    const finals = s.calls.filter((c) => !c.partial);
    ok(finals.length >= 3 && s.calls.every((c) => c.secs <= 15.1), JSON.stringify(finals));
    ok(Math.abs(finals.reduce((a, c) => a + c.secs, 0) - 40) < 0.11, 'audio lost');
});
await t('silence is never sent', async () => {
    const s = setup(() => ({ text: 'Thank you.' }));
    await s.say(10, 0.0005);
    eq((await s.live.finish()).text, '');
    eq(s.calls.length, 0);
});
await t('a cough is not worth a guess', async () => {
    const s = setup(() => ({ text: 'Thank you.' }));
    await s.say(0.4);
    await s.say(1, 0.0001);
    eq(s.calls.length, 0);
});
await t('a busy engine is skipped without losing the words on screen', async () => {
    const s = setup(({ partial, n }) => partial ? (n === 1 ? { text: 'hello' } : { busy: true }) : { text: 'Hello there.' });
    await s.say(3);
    eq(s.live.text(), 'hello');
    eq((await s.live.finish()).text, 'Hello there.');
});
await t('a slow engine switches the guesses off, but the text still arrives', async () => {
    const s = setup(({ partial, late }) => { if (partial)
        late(6000); return { text: partial ? 'guess' : 'Done.' }; });
    await s.say(14);
    eq(s.live.live, false);
    eq(s.calls.filter((c) => c.partial).length, 2);
    eq((await s.live.finish()).text.startsWith('Done.'), true);
});
await t('if the engine dies, the words on screen are kept and marked incomplete', async () => {
    const s = setup(({ partial }) => { if (!partial)
        throw new Error('gone'); return { text: 'almost there' }; });
    await s.say(2);
    eq(await s.live.finish(), { text: 'almost there', incomplete: true });
});
await t('if there was never any text, the failure is reported', async () => {
    const s = setup(() => { throw new Error('gone'); });
    await s.say(2);
    let msg = '';
    try {
        await s.live.finish();
    }
    catch (e) {
        msg = e.message;
    }
    eq(msg, 'gone');
});
await t('nothing is shown after cancel', async () => {
    let answer;
    const s = setup(() => new Promise((r) => { answer = r; }));
    await s.say(1);
    s.live.cancel();
    answer({ text: 'too late' });
    await tick();
    eq(s.shown, []);
});
await t('text goes in at the cursor with the right spaces', () => {
    eq(placeText('', 'Hello.', ''), { value: 'Hello.', caret: 6 });
    eq(placeText('Dear Sam,', 'hello', 'Bye'), { value: 'Dear Sam, hello Bye', caret: 15 });
    eq(placeText('one ', 'two', ', three').value, 'one two, three');
    eq(joinText(['One.', '', ' Two. ']), 'One. Two.');
    eq(joinText(['你好', '世界']), '你好世界');
});
// Live words: the server's streaming engine gets each bit of sound once.
function streamed(answer) {
    let clock = 0;
    const bits = [], calls = [], shown = [];
    const live = new LiveText(async (chunks, partial) => { calls.push({ secs: chunks.length / 10, partial }); return { text: partial ? 'whole guess' : 'Final.' }; }, RATE, (x) => shown.push(x), () => clock, async (chunks, id, seq) => { bits.push({ secs: chunks.length / 10, id, seq }); return answer(bits.length); });
    const say = async (secs, level = 0.1) => { for (let i = 0; i < Math.round(secs * 10); i++) {
        clock += 100;
        live.push(chunk(level));
        await tick();
    } };
    return { live, bits, calls, shown, say };
}
await t('live words: every bit of sound is sent once and in order, and the main engine still writes the final text', async () => {
    const s = streamed((n) => ({ text: 'word '.repeat(n).trim() }));
    await s.say(3);
    ok(s.shown.length >= 3, 'no live words');
    eq(s.bits.map((b) => b.seq), s.bits.map((_, i) => i));
    eq(new Set(s.bits.map((b) => b.id)).size, 1);
    const sent = s.bits.reduce((a, b) => a + b.secs, 0);
    ok(sent <= 3.01 && sent >= 2.4, 'sent ' + sent);
    eq((await s.live.finish()).text, 'Final.');
    eq(s.calls, [{ secs: 3, partial: false }]);
});
await t('live words: a new piece starts a new stream', async () => {
    const s = streamed(() => ({ text: 'hi' }));
    await s.say(5);
    await s.say(1, 0.0001);
    await s.say(2);
    const ids = [...new Set(s.bits.map((b) => b.id))];
    eq(ids.length, 2);
    eq(s.bits.find((b) => b.id === ids[1]).seq, 0);
    eq((await s.live.finish()).text, 'Final. Final.');
});
await t('live words: when the stream is lost, guessing takes over and nothing is missed', async () => {
    const s = streamed((n) => n < 3 ? { text: 'hi' } : {});
    await s.say(4);
    eq(s.bits.length, 3);
    ok(s.calls.length && s.calls[0].partial && s.calls[0].secs > 1, 'whole sentence guessed');
    eq(s.live.text(), 'whole guess');
    eq((await s.live.finish()).text, 'Final.');
});
await t('live words: silence starts nothing', async () => { const s = streamed(() => ({ text: 'x' })); await s.say(5, 0.0005); eq(s.bits.length, 0); });
const { parseWords, wordFixer, dropFillers, sameText } = await import('../wordfix.js');
await t('your words: spelling, spaces, listed mishearings and near misses', () => {
    const fix = wordFixer(parseWords('Proxmox\nTailscale\nKubernetes: cooper netties, communities cluster\nClaude\nDocker\nNode.js\nHome Assistant\nC#: see sharp\n.NET\nPiper'));
    for (const [said, want] of [['the proxmux host', 'the Proxmox host'], ['restart tail scale now.', 'restart Tailscale now.'], ['Tail-scale, then PROXMOX', 'Tailscale, then Proxmox'], ['cooper netties is up', 'Kubernetes is up'],
        ['proxmox\u2019s disk', 'Proxmox\u2019s disk'], ['use node js or Node.js', 'use Node.js or Node.js'], ['home assistant', 'Home Assistant'], ['write it in see sharp', 'write it in C#'],
        ['proxmux proxmux', 'Proxmox Proxmox']])
        eq(fix(said), want);
    for (const same of ['The cloud is up.', 'a paper on lockers', 'the net result, plan c', 'tail, scale', 'the dockers', ''])
        eq(fix(same), same);
    eq(wordFixer([])('Hello  there'), 'Hello  there');
    eq(parseWords(' A b : x , , y \n\n:z\n!!').map((w) => [w.term, w.also]), [['A b', ['x', 'y']]]);
});
await t('fillers go, words stay', () => {
    for (const [said, want] of [['Okay, so, um, I want it.', 'Okay, so, I want it.'], ['I uh think so', 'I think so'], ['Um, so we go. Uh, next one.', 'So we go. Next one.'], ['the host, ah, the memory', 'the host, the memory'],
        ['That is it, um.', 'That is it.'], ['Um.', ''], ['so um, uh, yes', 'so, yes'], ['Hmm. Fine.', 'Fine.'], ['Is it, uh?', 'Is it?']])
        eq(dropFillers(said), want, said);
    for (const same of ['Uh-oh, uh-huh.', 'Ah, I see.', 'An umbrella, a hummus.', 'A 5 Ah battery'])
        eq(dropFillers(same), same);
    eq(dropFillers('Es geht um zwei, \u00e4hm, Dinge', 'de'), 'Es geht um zwei, Dinge');
    eq(dropFillers('um dia', 'pt'), 'um dia');
});
await t('an AI clean-up is only used when it is still your text', () => {
    const said = 'meet me at two no at three on friday and bring the the report';
    ok(sameText(said, 'Meet me at three on Friday and bring the report.'), 'a real clean-up');
    ok(!sameText(said, 'Sure! I have added a calendar event for you.'), 'an answer');
    ok(!sameText(said, ''), 'nothing');
    ok(!sameText('what is the capital of france', 'Paris'), 'an answered question');
});
await t('browser recognition: repeated results are not doubled', () => {
    eq(joinResults(['hello', 'Hello world', 'hello world again']), 'hello world again');
    eq(joinResults(['first part', ' second part']), 'first part second part');
});
await t('microphone problems are explained', () => {
    ok(/blocked/.test(micError({ name: 'NotAllowedError' })), 'refused');
    ok(/No microphone/.test(micError({ name: 'NotFoundError' })), 'missing');
    ok(/Another app/.test(micError({ name: 'NotReadableError' })), 'in use');
    eq(micError(new Error('Other')), 'Other');
});
// The route, with a stand-in for whisper-server that answers with the settings it was given.
const bin = path.join(DATA, 'fake-whisper.mjs'), PORT = 18000 + process.pid % 2000;
fs.writeFileSync(bin, `#!${process.execPath}
import http from 'node:http';
http.createServer((q, r) => { let b = ''; q.setEncoding('latin1'); q.on('data', (d) => b += d); q.on('end', () => {
  const f = (n) => (b.match(new RegExp('name="' + n + '"\\\\r\\\\n\\\\r\\\\n([^\\\\r]*)')) || [])[1] ?? null;
  const slow = b.includes('data') && b.length > 90000;
  setTimeout(() => r.end(JSON.stringify({ text: slow ? 'x'.repeat(4000) : ' [BLANK_AUDIO] ctx=' + f('audio_ctx') + ' inc=' + f('temperature_inc') })), slow ? 400 : 0);
}); }).listen(Number(process.argv[process.argv.indexOf('--port') + 1]), '127.0.0.1');
`, { mode: 0o755 });
fs.writeFileSync(path.join(DATA, 'model.bin'), '');
Object.assign(process.env, { NIMBUS_WHISPER_BIN: bin, NIMBUS_WHISPER_MODEL: path.join(DATA, 'model.bin'), NIMBUS_WHISPER_PORT: String(PORT) });
const { looksMissed, parakeetSpeaks } = await import('../parakeet.js');
const { registerSpeech } = await import('../speech.js');
const routes = new Map();
registerSpeech((m, p, fn) => routes.set(m + ' ' + p, fn), { json: (res, code, data) => { res.code = code; res.data = data; }, body: async (req) => req.body });
const post = async (body) => { const res = {}; await routes.get('POST /api/transcribe')({ body }, res); return res; };
const wav = (secs) => base64(toWav([new Float32Array(16000 * secs).fill(0.1)], 16000));
for (let i = 0; i < 100; i++) {
    try {
        await fetch(`http://127.0.0.1:${PORT}/`);
        break;
    }
    catch {
        await new Promise((r) => setTimeout(r, 50));
    }
}
await t('route: a normal request gets the careful pass, a partial one the quick pass', async () => {
    eq((await post({ audio: wav(2) })).data, { text: 'ctx=null inc=null' });
    eq((await post({ audio: wav(2), partial: true })).data, { text: 'ctx=228 inc=0' });
});
await t('route: a partial request does not queue behind another, and runaway guesses are dropped', async () => {
    const first = post({ audio: wav(4), partial: true });
    await new Promise((r) => setTimeout(r, 100));
    eq((await post({ audio: wav(1), partial: true })).data, { busy: true });
    eq((await first).data, { text: '' });
    eq((await post({ audio: wav(1), partial: true })).data.text.startsWith('ctx='), true);
});
await t('route: something that is not a recording is refused', async () => eq((await post({ audio: 'aGVsbG8=' })).code, 400));
// Parakeet, with a stand-in helper that speaks the same pipe protocol. The first audio sample tells it what to do.
const pk = path.join(DATA, 'fake-parakeet.mjs');
fs.writeFileSync(pk, `#!${process.execPath}
let b = Buffer.alloc(0); console.log('ready');
process.stdin.on('data', (d) => { b = Buffer.concat([b, d]); while (b.length >= 4 && b.length >= 4 + b.readUInt32LE(0)) {
  const n = b.readUInt32LE(0), first = b.readInt16LE(4); b = b.subarray(4 + n);
  if (first === 1) console.log('+'); else if (first === 2) process.exit(1); else if (first === 3) console.log('-'); else if (first === 4) console.log('+Oh yeah.'); else console.log('+parakeet heard ' + n);
} }).on('end', () => process.exit());
`, { mode: 0o755 });
const talk = (secs, first = 9) => { const b = toWav([new Float32Array(16000 * secs).fill(0.1)], 16000); new DataView(b.buffer).setInt16(44, first, true); return base64(b); };
const lang = async (body) => { const res = {}; await routes.get('PUT /api/language')({ body }, res); return res; };
const status = async () => { const res = {}; await routes.get('GET /api/language')({}, res); return res.data; };
const until = async (fn) => { for (let i = 0; i < 100; i++) {
    if (await fn())
        return;
    await new Promise((r) => setTimeout(r, 50));
} throw new Error('timed out'); };
const heard = async (first = 9, secs = 2) => (await post({ audio: talk(secs, first) })).data.text;
await t('Parakeet can only be chosen once it is installed', async () => {
    eq((await status()).parakeet, false);
    eq((await lang({ engine: 'parakeet' })).code, 400);
    eq((await status()).engine, '');
});
process.env.NIMBUS_PARAKEET_BIN = pk;
process.env.NIMBUS_PARAKEET_MODEL = path.join(DATA, 'model.bin');
process.env.NIMBUS_WHISPER_PORT = String(PORT + 1); // a second copy of the routes, now with Parakeet installed
registerSpeech((m, p, fn) => routes.set(m + ' ' + p, fn), { json: (res, code, data) => { res.code = code; res.data = data; }, body: async (req) => req.body });
const whisperUp = () => until(() => fetch(`http://127.0.0.1:${PORT + 1}/`).catch(() => null));
await whisperUp();
await t('Parakeet answers once chosen, and Whisper again when it is not', async () => {
    ok(/^ctx/.test(await heard()), 'whisper first');
    eq((await lang({ engine: 'parakeet' })).code, 200);
    await until(async () => await heard() === 'parakeet heard 64000');
    const st = await status();
    eq([st.engine, st.whisper, st.parakeet, st.running, st.parakeetSpeaks], ['parakeet', true, true, { whisper: true, parakeet: true }, true]);
    eq((await post({ audio: talk(1), partial: true })).data.text, 'parakeet heard 32000');
    await lang({ speech: 'ja' });
    await until(async () => /^ctx/.test(await heard()));
    eq((await status()).parakeetSpeaks, false);
    await lang({ speech: 'de' });
    await until(async () => /^parakeet/.test(await heard()));
    await lang({ speech: '' });
    await new Promise((r) => setTimeout(r, 200));
    await whisperUp(); // changing language restarts whisper
});
await t('Whisper steps in when Parakeet hears nothing, gives up early or fails', async () => {
    await until(async () => /^parakeet/.test(await heard()));
    ok(/^ctx/.test(await heard(1)), 'nothing heard');
    ok(/^ctx/.test(await heard(3)), 'failed');
    ok(/^Oh yeah/.test(await heard(4)), 'a short clip with two words is fine');
    eq((await post({ audio: talk(2, 1), partial: true })).data.text, '', 'a quick pass is not retried');
});
await t('Whisper covers a crash, and Parakeet comes back', async () => {
    ok(/^ctx/.test(await heard(2)), 'crash');
    ok(/^ctx/.test(await heard()), 'while it is away');
    await until(async () => /^parakeet/.test(await heard()));
});
// Live words on the server, with a stand-in helper that speaks the same pipe protocol: it answers with how much it heard.
const liveDir = path.join(DATA, 'live'), worker = path.join(DATA, 'fake-listen.mjs');
fs.writeFileSync(worker, `let b = Buffer.alloc(0), n = 0, w = ''; console.log('engine chatter'); console.log('{"ready":true}');
process.stdin.on('data', (d) => { b = Buffer.concat([b, d]); while (b.length >= 5 && b.length >= 5 + b.readUInt32LE(1)) {
  const k = b[0], len = b.readUInt32LE(1), data = b.subarray(5, 5 + len); b = b.subarray(5 + len);
  if (k === 1) { n = 0; w = JSON.parse(data).words.join('+'); } else { if (data.readInt16LE(0) === 2) process.exit(1); n += len; }
  console.log(JSON.stringify({ text: k === 1 ? '' : 'um proxmux ' + n + ' ' + w }));
} }).on('end', () => process.exit());`);
let asked = [], reply = null;
Object.assign(process.env, { NIMBUS_LIVE_DIR: liveDir, NIMBUS_LIVE_MODEL: path.join(DATA, 'model.bin'), NIMBUS_LIVE_WORKER: worker, NIMBUS_WHISPER_PORT: String(PORT + 2) });
registerSpeech((m, p, fn) => routes.set(m + ' ' + p, fn), { json: (res, code, data) => { res.code = code; res.data = data; }, body: async (req) => req.body, askModel: async (p) => { asked.push(p); return reply; } });
await until(() => fetch(`http://127.0.0.1:${PORT + 2}/`).catch(() => null));
const bit = async (id, seq, first = 9) => (await post({ audio: talk(1, first), live: { id, seq } })).data;
const can = async () => { const res = {}; await routes.get('GET /api/transcribe')({}, res); return res.data; };
const tidy = async (text) => { const res = {}; await routes.get('POST /api/transcribe/tidy')({ body: { text } }, res); return res.data; };
await t('live words are offered only once installed, for English, and when switched on', async () => {
    eq((await can()).live, false);
    eq(await bit('a.0', 0), {});
    fs.mkdirSync(path.join(liveDir, 'node_modules/transcribe-cpp'), { recursive: true });
    eq((await can()).live, true);
    await lang({ speech: 'de' });
    eq((await can()).live, false);
    await lang({ speech: '' });
    await lang({ live: false });
    eq((await can()).live, false);
    await lang({ live: true });
});
await t('live words carry on from bit to bit, with your words and without fillers', async () => {
    await lang({ words: 'Proxmox' });
    eq((await status()).words, 'Proxmox');
    eq(await bit('a.0', 0), { text: 'Proxmox 32000 Proxmox' });
    eq(await bit('a.0', 1), { text: 'Proxmox 64000 Proxmox' });
    eq(await bit('a.1', 0), { text: 'Proxmox 32000 Proxmox' });
});
await t('live words refuse a gap, a second device and a crash, then come back', async () => {
    eq(await bit('a.1', 5), {}, 'gap');
    eq(await bit('b.0', 0), {}, 'second device');
    eq(await bit('a.1', 1, 2), {}, 'crash');
    eq((await bit('b.0', 0)).text, 'Proxmox 32000 Proxmox', 'back');
});
await t('clean-up with AI is off until chosen, and a poor answer is not used', async () => {
    const said = 'send the proxmux report to anna no to ben';
    eq(await tidy(said), { text: said, tidied: false });
    eq(asked.length, 0);
    await lang({ tidy: true });
    reply = 'Send the proxmux report to Ben.';
    eq(await tidy(said), { text: 'Send the Proxmox report to Ben.', tidied: true });
    ok(asked[0].includes('Proxmox') && asked[0].includes(said), 'prompt');
    reply = 'Done! I emailed it for you just now.';
    eq(await tidy(said), { text: said, tidied: false });
    reply = null;
    eq((await tidy(said)).text, said);
    const n = asked.length;
    eq((await tidy('yes please')).tidied, false);
    eq(asked.length, n, 'too short to ask');
});
await t('missed words are spotted, silence is not', () => {
    const pcm = (secs, v) => { const b = Buffer.alloc(secs * 32000); for (let i = 0; i < b.length; i += 2)
        b.writeInt16LE(v, i); return b; };
    eq([looksMissed(pcm(2, 3000), ''), looksMissed(pcm(2, 20), ''), looksMissed(pcm(8, 3000), 'This is a very good thing.'), looksMissed(pcm(8, 3000), 'word '.repeat(16))], [true, false, true, false]);
    eq([parakeetSpeaks(''), parakeetSpeaks('fr'), parakeetSpeaks('ja'), parakeetSpeaks('auto')], [true, true, false, false]);
});
console.log(`\n${pass} passed, ${failed.length} failed`);
process.on('exit', () => fs.rmSync(DATA, { recursive: true, force: true }));
process.exit(failed.length ? 1 : 0);
