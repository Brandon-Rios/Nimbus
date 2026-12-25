// Generated from src/test/codereplay.mts by npm run build. Edit the TypeScript source.
// Phase 2 release gate (codereplay.js): a recorded "tap Save twice" bug replays against the starting revision and
// the fix, at phone and desktop sizes; the first diverging step is found; a password typed while recording never
// reaches storage, results or the export. Browser part runs only where Chrome is installed. Temporary data only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import * as T from '../codetask.js';
import * as R from '../codereplay.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-replay-'));
const repo = path.join(root, 'app');
let pass = 0;
const step = async (name, fn) => { await fn(); pass++; console.log('  ok  ', name); };
const PASSWORD = 'hunter2-' + process.pid;
// The fixture: a page with a Save button. Records live in $HOME, so each copy of the app has its own data.
const server = (fixed) => `const http=require('http'),fs=require('fs'),path=require('path');
const F=path.join(process.env.HOME,'records.json');const read=()=>{try{return JSON.parse(fs.readFileSync(F,'utf8'))}catch{return[]}};
const page=\`<!doctype html><meta name=viewport content="width=device-width"><input id=title><input id=pw type=password name=password><button id=save>Save</button><ul id=records></ul>
<script>const b=document.getElementById('save');const draw=async()=>{const r=await (await fetch('/api/records')).json();document.getElementById('records').innerHTML=r.map(x=>'<li>'+x+'</li>').join('')};
let last=null;b.onclick=async()=>{${fixed ? "const t=document.getElementById('title').value;if(b.disabled||last===t)return;last=t;b.disabled=true;" : ''}await new Promise(r=>setTimeout(r,150));await fetch('/api/save',{method:'POST',body:document.getElementById('title').value});${fixed ? 'b.disabled=false;' : ''}draw()};draw();</script>\`;
http.createServer((q,s)=>{if(q.url==='/api/records'){s.setHeader('content-type','application/json');return s.end(JSON.stringify(read()))}
if(q.url==='/api/save'){let b='';q.on('data',d=>b+=d);q.on('end',()=>{fs.writeFileSync(F,JSON.stringify([...read(),b]));s.end('ok')});return}
s.setHeader('content-type','text/html');s.end(page)}).listen(process.env.PORT,'127.0.0.1');`;
try {
    const db = new DatabaseSync(path.join(root, 'test.db'));
    T.initTasks(db);
    R.initReplay(db);
    const task = T.taskFor('t:1', 'Save twice');
    // What the recorder would send: the password field arrives with its real value only if the page leaked it.
    const raw = [{ kind: 'go', path: '/?token=abc123' }, { kind: 'type', selector: '#title', value: 'Draft' }, { kind: 'type', selector: '#pw', name: 'password', inputType: 'password', value: PASSWORD },
        { kind: 'click', selector: '#save', text: 'Save' }, { kind: 'click', selector: '#save', text: 'Save' }, { kind: 'count', selector: '#records li', count: 1 }];
    await step('a typed password is replaced by a placeholder before it is stored', async () => {
        const rec = R.saveRecording(task.id, 'Tap Save twice', { width: 390, height: 844, mobile: true }, raw, ['TypeError in ' + PASSWORD]);
        assert.equal(rec.steps[2].kind === 'type' && rec.steps[2].value, R.SECRET);
        assert.equal(rec.steps[0].kind === 'go' && rec.steps[0].path, '/?token=', 'a token in the address is dropped');
        db.close();
        const bytes = fs.readFileSync(path.join(root, 'test.db')).toString('latin1') + (fs.existsSync(path.join(root, 'test.db-wal')) ? fs.readFileSync(path.join(root, 'test.db-wal')).toString('latin1') : '');
        assert.ok(!bytes.includes(PASSWORD), 'the password is nowhere in the database');
        const db2 = new DatabaseSync(path.join(root, 'test.db'));
        T.initTasks(db2);
        R.initReplay(db2);
    });
    await step('a recording without a check is refused (it could never fail)', async () => {
        assert.throws(() => R.saveRecording(task.id, 'x', {}, raw.slice(0, 5)), /at least one check/);
    });
    await step('the export is an editable Playwright test without the secret', async () => {
        const rec = R.recordingsOf(task.id)[0];
        const spec = R.toPlaywright(rec.name, rec.steps, rec.viewport);
        assert.match(spec, /toHaveCount\(1\)/);
        assert.match(spec, /process\.env\.TEST_SECRET/);
        assert.match(spec, /isMobile: true/);
        assert.ok(!spec.includes(PASSWORD));
    });
    await step('divergence is the first step where the runs differ', async () => {
        const ok = (n) => Array.from({ length: n }, (_, i) => ({ i, ok: true }));
        assert.equal(R.divergence({ ok: false, steps: [...ok(5), { i: 5, ok: false }], failedAt: 5 }, { ok: true, steps: ok(6), failedAt: null }), 5);
        assert.equal(R.divergence({ ok: true, steps: ok(3), failedAt: null }, { ok: true, steps: ok(3), failedAt: null }), null);
    });
    const chrome = R.findChrome();
    if (!chrome)
        console.log('  skip  replays: no Chrome on this machine');
    else {
        fs.mkdirSync(repo);
        const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
        g('init', '-q', '-b', 'main');
        fs.writeFileSync(path.join(repo, 'server.js'), server(false));
        g('add', '-A');
        g('commit', '-qm', 'buggy save');
        const base = g('rev-parse', 'HEAD').trim();
        fs.writeFileSync(path.join(repo, 'server.js'), server(true)); // the fix, not committed yet
        const rec = R.recordingsOf(T.taskFor('t:1').id)[0];
        for (const width of [390, 1280]) {
            await step(`at ${width}px: two records before the fix, one after; the count step is where they diverge`, async () => {
                const db = new DatabaseSync(path.join(root, 'test.db'));
                R.initReplay(db);
                const copy = R.saveRecording(T.taskFor('t:1').id, 'Tap Save twice ' + width, { width, height: width < 600 ? 844 : 800, mobile: width < 600 }, raw);
                const r = await R.replayPair({ cwd: repo, baseCommit: base, cmd: 'node server.js', recordingId: copy.id });
                assert.equal(r.base.ok, false, JSON.stringify(r.base));
                assert.ok(!r.base.error, "the replay itself failed: " + r.base.error);
                assert.match(r.base.steps[r.base.failedAt].error, /Found 2, expected 1/);
                assert.equal(r.cand.ok, true, JSON.stringify(r.cand));
                assert.equal(r.diverge, copy.steps.findIndex((s) => s.kind === 'count'));
                assert.ok(!JSON.stringify(r).includes('nimbus-test-secret'), 'the stand-in secret is not in the results');
            });
        }
        await step('the preview recorder turns real clicks and typing into steps, and never sends the password', async () => {
            const { PROBE } = await import('../codeide.js');
            const http = await import('node:http');
            const app = `<!doctype html><input id=title><input id=pw type=password name=password><button id=save>Save</button><ul id=records><li>a</li><li>b</li></ul><script>${PROBE}</script>`;
            const parent = `<!doctype html><script>window.msgs=[];addEventListener('message',e=>{if(e.data&&e.data.nimbusProbe)msgs.push(e.data)})</script><iframe id=f src="/app" style="width:800px;height:600px"></iframe>`;
            const srv = http.createServer((q, s2) => { s2.setHeader('content-type', 'text/html'); s2.end(q.url === '/app' ? app : parent); }).listen(0, '127.0.0.1');
            await new Promise((r) => srv.once('listening', r));
            const url = `http://127.0.0.1:${srv.address().port}/`;
            try {
                const msgs = await R.withPage(chrome, url, async (ev) => {
                    const inFrame = (js) => ev(`(async()=>{const w=document.getElementById('f').contentWindow,d=w.document;${js}})()`);
                    await ev(`document.getElementById('f').contentWindow.postMessage({nimbusRecord:'start'},'*')`);
                    await new Promise((r) => setTimeout(r, 200));
                    await inFrame(`const t=d.getElementById('title');t.focus();t.value='Draft';t.dispatchEvent(new Event('change',{bubbles:true}));
            const p=d.getElementById('pw');p.value=${JSON.stringify(PASSWORD)};p.dispatchEvent(new Event('change',{bubbles:true}));d.getElementById('save').click();`);
                    await ev(`document.getElementById('f').contentWindow.postMessage({nimbusRecord:'count'},'*')`);
                    await new Promise((r) => setTimeout(r, 200));
                    await inFrame(`d.querySelector('#records li').click();`);
                    await new Promise((r) => setTimeout(r, 200));
                    return ev('JSON.stringify(window.msgs)');
                });
                const steps = JSON.parse(String(msgs)).filter((m) => m.kind === 'rec').map((m) => m.step);
                assert.deepEqual(steps.map((x) => x.kind), ['go', 'type', 'type', 'click', 'count']);
                assert.equal(steps[2].secret, true);
                assert.equal(steps[2].value, '');
                assert.equal(steps[4].count, 2);
                assert.equal(steps[4].selector, 'ul#records > li');
                assert.ok(!String(msgs).includes(PASSWORD), 'the password never left the page');
            }
            finally {
                srv.close();
            }
        });
        await step('each replay had its own data: the working folder has no records file', async () => {
            assert.ok(!fs.existsSync(path.join(repo, 'records.json')) && !fs.existsSync(path.join(os.homedir(), 'records.json')));
            assert.equal(execFileSync('git', ['worktree', 'list'], { cwd: repo, encoding: 'utf8' }).trim().split('\n').length, 1);
        });
        void rec;
    }
    console.log(`Code replay: ${pass} passed`);
}
finally {
    fs.rmSync(root, { recursive: true, force: true });
}
