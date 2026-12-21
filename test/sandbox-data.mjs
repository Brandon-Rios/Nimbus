// Generated from src/test/sandbox-data.mts by npm run build. Edit the TypeScript source.
// Nimbus data moved with NIMBUS_DATA (here: a folder under the home folder, the case grants can reach) is protected
// like data/ beside the code: by the sandbox (grants, covers, symlinks) and by the guard for unboxed bots.
// Run: node test/sandbox-data.mjs   (part of npm test; no Claude, no server)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const HOME = os.homedir();
const base = fs.mkdtempSync(path.join(HOME, '.nimbus-moved-data-')); // a folder that holds the moved data
const DATA = path.join(base, 'data');
fs.mkdirSync(path.join(DATA, 'bots', '4'), { recursive: true });
fs.mkdirSync(path.join(DATA, 'uploads'), { recursive: true });
fs.writeFileSync(path.join(DATA, 'bots', '4', '.pw'), 'one file');
const link = base + '-link';
fs.symlinkSync(base, link); // the same folder reached through a symlink
process.env.NIMBUS_DATA = DATA;
const { DATA_DIR } = await import('../db.js');
// db.js made the database; the keys get stand-in contents if it didn't write them.
for (const f of ['secret.key', 'admin.token'])
    if (!fs.existsSync(path.join(DATA, f)))
        fs.writeFileSync(path.join(DATA, f), 'SECRET-' + f);
const { accessPath, masks, wrap, bwrapWorks } = await import('../sandbox.js');
const { guardNimbus } = await import('../gate.js');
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
console.log('Sandbox: moved data (NIMBUS_DATA)');
t('the test really moved the data', () => eq(DATA_DIR, DATA));
t('the moved data, its database and keys can never be granted', () => {
    for (const p of [DATA, `${DATA}/nimbus.db`, `${DATA}/secret.key`, `${DATA}/admin.token`, `${DATA}/bots/4`, `${DATA}/uploads`])
        eq(accessPath(p), null, p);
    eq(accessPath(`${DATA}/bots/4/.pw`), `${DATA}/bots/4/.pw`, 'one file in a bot folder, as before');
});
t('nor through a symlink to the folder holding it', () => {
    for (const p of [`${link}/data`, `${link}/data/nimbus.db`, `${link}/data/secret.key`])
        eq(accessPath(p), null, p);
});
t('a folder holding the moved data may be granted, with the data covered', () => {
    eq(accessPath(base), base);
    if (!masks(base).includes(DATA))
        throw new Error(`masks: ${JSON.stringify(masks(base))}`);
    const [, a] = wrap('/bin/true', [], path.join(DATA, 'bots', '4'), { homeRo: [base] });
    if (!a.some((x, i) => x === '--tmpfs' && a[i + 1] === DATA))
        throw new Error('moved data/ not covered');
});
t('granted through a symlink, the cover goes where the box shows the data', () => {
    eq(accessPath(link), link);
    if (!masks(link).includes(path.join(link, 'data')))
        throw new Error(`masks: ${JSON.stringify(masks(link))}`);
});
if (process.platform === 'linux' && bwrapWorks()) {
    const own = path.join(DATA, 'bots', '4');
    const inBox = (cmd, homeRo) => { const [c, a] = wrap('/bin/sh', ['-c', cmd], own, { homeRo }); return execFileSync(c, a, { encoding: 'utf8', timeout: 20000 }).trim(); };
    t('live: with the holding folder granted, the moved database and keys read as nothing', () => {
        if (!(fs.statSync(`${DATA}/nimbus.db`).size > 0))
            throw new Error('test database is empty');
        eq(inBox(`cat ${DATA}/nimbus.db ${DATA}/secret.key ${DATA}/admin.token 2>/dev/null | wc -c`, [base]), '0');
    });
    t('live: the same through the symlink', () => {
        eq(inBox(`cat ${link}/data/nimbus.db ${link}/data/secret.key 2>/dev/null | wc -c`, [link]), '0');
    });
}
else
    console.log('   (live checks skipped: bwrap does not work here)');
// The guard for bots that aren't boxed: the moved data folder counts as Nimbus's private data.
const g = (tool, input) => guardNimbus(tool, input, { nimbusDir: ROOT, dataDir: DATA, ownDir: path.join(DATA, 'bots', '7'), trusted: false });
t('guard: reading the moved database or another bot\'s folder is blocked', () => {
    if (!g('Read', { file_path: `${DATA}/nimbus.db` }))
        throw new Error('Read nimbus.db allowed');
    if (!g('Read', { file_path: `${DATA}/bots/4/MEMORY.md` }))
        throw new Error('Read other bot allowed');
    if (!g('Bash', { command: `cat ${DATA}/bots/4/MEMORY.md` }))
        throw new Error('cat other bot allowed');
    if (!g('Write', { file_path: `${DATA}/bots/4/x` }))
        throw new Error('Write other bot allowed');
});
t('guard: the bot\'s own folder, uploads and shared files stay open', () => {
    eq(g('Read', { file_path: `${DATA}/bots/7/MEMORY.md` }), null, 'own folder');
    eq(g('Read', { file_path: `${DATA}/uploads/abc/pic.png` }), null, 'uploads');
    eq(g('Bash', { command: `cat ${DATA}/shared/notes.md ${DATA}/bots/7/x` }), null, 'shared + own');
    eq(g('Bash', { command: `ls ${DATA}-backup` }), null, 'a different folder that only starts with the same name');
});
fs.rmSync(link, { force: true });
fs.rmSync(base, { recursive: true, force: true });
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
