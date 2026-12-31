// Generated from src/test/sounds.mts by npm run build. Edit the TypeScript source.
// The sounds: every one is in tune and short, the pages only ask for ones that exist, and a bot's use of the PC is
// announced once at the start and once at the end. No server and no speaker.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.NIMBUS_PC_QUIET_MS = '120';
const { SOUNDS } = await import('../public/sounds.js'), { usingPc, kindOf, pcDone } = await import('../pcuse.js'), { addClient } = await import('../events.js');
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url))), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (c, msg) => { if (!c)
    throw new Error(msg); };
let pass = 0;
const failed = [];
const test = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
await test('every note is in D major, and nothing is long', () => {
    const scale = new Set([2, 4, 6, 7, 9, 11, 1]);
    for (const [name, s] of Object.entries(SOUNDS))
        for (const [hz, at, len] of [...s.notes, ...('pad' in s ? s.pad : [])]) {
            const midi = 69 + 12 * Math.log2(hz / 440);
            ok(Math.abs(midi - Math.round(midi)) < 0.02 && scale.has(Math.round(midi) % 12), `${name}: ${hz}`);
            ok(at + len < 2, `${name} is too long`);
        }
});
await test('on rises and off falls', () => {
    for (const [a, b] of [['unmute', 'mute'], ['call-start', 'call-end'], ['view-on', 'view-off'], ['watch-on', 'watch-off'], ['pc-use', 'pc-done'], ['mic-on', 'mic-off']]) {
        const way = (n) => SOUNDS[n].notes.at(-1)[0] - SOUNDS[n].notes[0][0];
        ok(way(a) > 0 && way(b) < 0, `${a} / ${b}`);
    }
});
await test('the pages only play sounds that exist', () => {
    let n = 0;
    for (const f of ['app', 'live', 'voice', 'dictation-ui', 'comppane'])
        for (const m of fs.readFileSync(path.join(ROOT, 'public', f + '.js'), 'utf8').matchAll(/\bsound\(([^;]*?)\)/g))
            for (const q of m[1].split(/, \{/)[0].matchAll(/[:?(]?\s*'([\w-]+)'(?!\s*\?)/g))
                if (!/===\s*'$/.test(m[1].slice(0, (q.index || 0) + q[0].indexOf("'") + 1))) {
                    n++;
                    ok(q[1] in SOUNDS, `${f}: ${q[1]}`);
                }
    ok(n > 15, `only ${n} found`);
});
const heard = [];
addClient({ writableLength: 0, write: (t) => { const m = /^event: pc_use\ndata: (.*)/m.exec(t); if (m)
        heard.push(JSON.parse(m[1])); return true; }, on: () => { } });
const run = { id: 5, bot_id: 2, thread: 'bot:2' }, seen = () => heard.splice(0).map((h) => `${h.kind}${h.on ? '+' : '-'}`).join(' ');
await test('one look and more clicks are one stay', async () => {
    usingPc(run, kindOf('screenshot'))();
    ok(seen() === 'look+', 'look');
    const a = usingPc(run, kindOf('click'));
    usingPc(run, kindOf('type'))();
    await sleep(200);
    ok(seen() === 'use+', 'still busy');
    a();
    a();
    await sleep(60);
    usingPc(run, kindOf('screenshot'))();
    await sleep(80);
    ok(seen() === '', 'a short pause');
    await sleep(120);
    ok(seen() === 'use-', 'the end');
});
await test('files aren’t control, and the end of a task ends it at once', () => { usingPc(run, kindOf('read'))(); ok(seen() === '', 'read'); const a = usingPc(run, 'use'); pcDone(5); a(); pcDone(5); ok(seen() === 'use+ use-', 'end'); });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
