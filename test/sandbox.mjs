// Generated from src/test/sandbox.mts by npm run build. Edit the TypeScript source.
// Bot sandbox (sandbox.js): which bots are boxed, the per-bot switch, the box's mounts, and, where bwrap works,
// what a bot can really reach from inside. Run: node test/sandbox.mjs   (part of npm test; no Claude, no server)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-sbx-'));
process.env.NIMBUS_DATA = path.join(tmp, 'data'); // an empty database, never the real one
process.env.NIMBUS_BOT_MEM = String(2 * 1024 ** 3); // a 2 GB cap for the test
const { DATA_DIR } = await import('../db.js');
const DATA_DIR_TEST = DATA_DIR;
const { sandboxWanted, toggleSandboxList, wrap, bwrapWorks, botEnv, accessPath, masks } = await import('../sandbox.js');
// The copy of Nimbus under test (sandbox.js protects its own data/ and .env), wherever it is checked out:
// ~/nimbus on a normal install, ~/nimbus-public for the public copy. NT is the same folder written with ~.
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
let pass = 0;
const failed = [];
const t = (name, fn) => { try {
    fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b, what = '') => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`${what} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const HOME = os.homedir();
const NT = ROOT.startsWith(HOME + path.sep) ? '~/' + path.relative(HOME, ROOT) : null;
const botDir = path.join(tmp, 'bot');
fs.mkdirSync(botDir, { recursive: true });
const projDir = path.join(HOME, '.claude', 'projects', botDir.replace(/[^A-Za-z0-9]/g, '-')); // wrap makes it; removed at the end
console.log('Sandbox');
t('bots never get an SSH agent or desktop-session socket from the environment', () => {
    process.env.SSH_AUTH_SOCK = '/tmp/agent.sock';
    process.env.XDG_RUNTIME_DIR = '/run/user/1000';
    const env = botEnv({}, botDir, false);
    delete process.env.SSH_AUTH_SOCK;
    delete process.env.XDG_RUNTIME_DIR;
    if ('SSH_AUTH_SOCK' in env || 'XDG_RUNTIME_DIR' in env)
        throw new Error('leaked: ' + Object.keys(env).filter((k) => /SSH|XDG/.test(k)));
});
t('off, empty or unset means no bot is boxed', () => {
    for (const s of ['off', ''])
        eq(sandboxWanted(4, s), false, `"${s}"`);
});
t('a list boxes just those bots; "all,-7" boxes every bot but #7', () => {
    eq(sandboxWanted(4, '4,5'), true);
    eq(sandboxWanted(6, '4,5'), false);
    eq(sandboxWanted(9, 'all,-7'), true);
    eq(sandboxWanted(7, 'all,-7'), false);
});
t('the bot switch adds or removes one bot and keeps the rest', () => {
    eq(toggleSandboxList('off', 4, true), '4');
    eq(toggleSandboxList('4,5', 4, false), '5');
    eq(toggleSandboxList('5', 5, false), 'off', 'last one off');
    eq(toggleSandboxList('all', 7, false), 'all,-7');
    eq(toggleSandboxList('all,-7', 7, true), 'all');
    eq(toggleSandboxList('4', 4, true), '4', 'no duplicates');
});
t('extra access never opens the server data, the Claude login or anything outside the home folder', () => {
    const N = ROOT;
    for (const p of [`${N}/data/nimbus.db`, `${N}/data/secret.key`, `${N}/data/admin.token`, `${N}/.env`, `${N}/data`, `${N}/data/bots/4`, '~/.claude/.credentials.json', '~/.claude', '~', '/etc', '~/../root'])
        eq(accessPath(p), null, p);
});
t('a granted folder that holds Nimbus data or .env gets them covered; the per-bot grants for #3, #10, #20 are accepted', () => {
    const N = ROOT;
    if (!NT)
        return console.log('   (skipped: this copy is outside the home folder, so it can\'t be granted)');
    eq(accessPath(NT), N);
    eq(masks(N), [`${N}/data`, `${N}/.env`]);
    eq(masks(path.join(HOME, 'code')), []);
    for (const p of [NT, '~/code', '~/.gitconfig', '~/nimbus-public', '~/nimbus-local'])
        if (!accessPath(p))
            throw new Error('refused ' + p);
    const [, a] = wrap('/bin/true', [], botDir, { homeRo: [NT] });
    const at = (flag, p) => a.findIndex((x, i) => x === flag && a[i + 1] === p);
    const hasData = fs.existsSync(`${N}/data`); // a copy that has never run has no data/ to cover
    if (hasData && at('--tmpfs', `${N}/data`) < 0)
        throw new Error('data/ not covered');
    if (!a.some((x, i) => x === '/dev/null' && a[i + 1] === `${N}/.env`) && fs.existsSync(`${N}/.env`))
        throw new Error('.env not covered');
    if (hasData && at('--bind', botDir) < at('--tmpfs', `${N}/data`))
        throw new Error('own folder bound before the cover, so it would be hidden');
    eq(accessPath('~/.ssh'), path.join(HOME, '.ssh'));
    eq(accessPath(`${N}/data/bots/4/.pw`), `${N}/data/bots/4/.pw`, 'one file in a bot folder');
});
const [, args] = wrap('/bin/true', [], botDir, { homeRw: ['.nimbus-sbx-test'] });
const pairs = (flag) => args.flatMap((a, i) => (a === flag ? [args[i + 1] + (flag === '--tmpfs' ? '' : ' -> ' + args[i + 2])] : []));
t('the home folder, /run, /tmp and /srv start empty inside the box', () => {
    for (const p of [HOME, '/run', '/tmp', '/srv'])
        if (!pairs('--tmpfs').includes(p))
            throw new Error(`${p} not hidden`);
});
t('the bot folder is the only writable part of the home folder besides its history and the tool folder asked for', () => {
    const rw = pairs('--bind').map((x) => x.split(' -> ')[0]);
    if (!rw.includes(botDir))
        throw new Error('bot folder not writable');
    if (!rw.includes(path.join(HOME, '.nimbus-sbx-test')))
        throw new Error('homeRw folder missing');
    for (const p of rw)
        if (p.startsWith(ROOT) && !p.startsWith(botDir))
            throw new Error(`writable: ${p}`);
});
t('Nimbus data and the server .env are never mounted', () => {
    const all = [...pairs('--bind'), ...pairs('--ro-bind')].join('\n');
    if (/\/data(\s|$)|\.env/.test(all.replace(botDir, '')))
        throw new Error(all);
});
if (bwrapWorks()) {
    const inBox = (script) => { const [c, a] = wrap('/bin/sh', ['-c', script], botDir); try {
        return execFileSync(c, a, { encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    }
    catch (e) {
        return 'ERR ' + String(e.stderr || '').trim();
    } };
    t('live: inside the box the server data, ~/.ssh and /run sockets are out of reach', () => {
        eq(inBox(`test -e ${path.join(ROOT, 'data')} && echo seen || echo hidden`), 'hidden', 'data');
        eq(inBox(`test -e ${path.join(HOME, '.ssh')} && echo seen || echo hidden`), 'hidden', '~/.ssh');
        eq(inBox('ls -A /run | wc -l'), '0', '/run');
    });
    t('live: the bot can write its own folder, not the system', () => {
        eq(inBox(`echo ok > ${botDir}/w.txt && cat ${botDir}/w.txt`), 'ok');
        eq(inBox('touch /etc/nimbus-sbx 2>/dev/null && echo wrote || echo blocked'), 'blocked');
    });
    t('live: a bot that uses too much memory hits its cap, the server is not affected', () => {
        const got = inBox("node --no-warnings -e 'const a=[];let n=0;try{for(;;){a.push(Buffer.alloc(64<<20));n+=64}}catch(e){};console.log(n)'");
        const mb = Number(got);
        if (!(mb >= 1024 && mb < 2048))
            throw new Error('allocated ' + got + ' MB under a 2 GB cap');
    });
    t('live: a named attachment is readable in the box; other uploads stay hidden', () => {
        const up = path.join(DATA_DIR_TEST, 'uploads', 'a'.repeat(24));
        fs.mkdirSync(up, { recursive: true });
        fs.writeFileSync(path.join(up, 'pic.txt'), 'hello');
        fs.writeFileSync(path.join(DATA_DIR_TEST, 'uploads', 'b.txt'), 'other');
        const [c, a] = wrap('/bin/sh', ['-c', `cat '${up}/pic.txt'; echo; cat '${DATA_DIR_TEST}/uploads/b.txt' 2>/dev/null || echo hidden`], botDir, { files: [path.join(up, 'pic.txt')] });
        eq(execFileSync(c, a, { encoding: 'utf8', timeout: 20000 }).trim(), 'hello\nhidden');
    });
    t('live: extra access shows that path read-only and nothing else', () => {
        const [c, a] = wrap('/bin/sh', ['-c', `test -e ${HOME}/.ssh && echo ssh; touch ${HOME}/.ssh/x 2>/dev/null && echo wrote; test -e ${ROOT}/data && echo data; true`], botDir, { homeRo: ['~/.ssh', NT && NT + '/data'].filter(Boolean) });
        eq(execFileSync(c, a, { encoding: 'utf8', timeout: 20000 }).trim(), fs.existsSync(path.join(HOME, '.ssh')) ? 'ssh' : '');
    });
    t('live: with the Nimbus folder granted the code is readable, but data/, .env, the database and keys are not', () => {
        if (!NT)
            return;
        const N = ROOT;
        const [c, a] = wrap('/bin/sh', ['-c', `test -f ${N}/sandbox.js && echo code; ls -A ${N}/data | wc -l; test -s ${N}/.env && echo env; cat ${N}/data/secret.key ${N}/data/nimbus.db ${N}/data/admin.token 2>/dev/null | wc -c; touch ${N}/x 2>/dev/null && echo wrote; true`], botDir, { homeRo: [NT] });
        eq(execFileSync(c, a, { encoding: 'utf8', timeout: 20000 }).trim(), 'code\n0\n0');
    });
    t('live: the bot sees only its own processes', () => {
        if (Number(inBox("ls /proc | grep -c '^[0-9]'")) > 5)
            throw new Error('sees other processes');
    });
}
else
    console.log('  skip  live checks: bwrap does not work here');
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(projDir, { recursive: true, force: true });
fs.rmSync(path.join(HOME, '.nimbus-sbx-test'), { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
if (failed.length) {
    console.log('failed:', failed.join(', '));
    process.exit(1);
}
