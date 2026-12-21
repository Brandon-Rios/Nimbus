// Generated from src/test/learn.mts by npm run build. Edit the TypeScript source.
// Local learning: successful multi-step work is logged, and recall finds what fits a message without repeating
// what is already loaded every run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { logProcedure, recallFor, draftCandidate, markDrafted } from '../learn.js';
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? '  ok  ' : 'FAIL  '} ${name}`); if (!ok)
    failed++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-learn-'));
const steps = (n) => Array.from({ length: n }, (_, i) => ({ tool: i % 2 ? 'Bash' : 'Read', text: `step ${i}` }));
// 1. Short runs are not logged; runs with four or more steps are.
check('a short run is not logged', logProcedure(dir, { thread: 't', prompt: 'quick question', steps: steps(2) }) === false);
check('a multi-step run is logged', logProcedure(dir, { thread: 't', prompt: 'Rotate the backup key', steps: steps(5) }) === true);
check('the log file exists with one line', fs.readFileSync(path.join(dir, 'PROCEDURES.jsonl'), 'utf8').trim().split('\n').length === 1);
// 2. Recall: a long-term line and a logged procedure both match a related message; an unrelated one does not.
fs.writeFileSync(path.join(dir, 'MEMORY.md'), '# Memory\n\n- Always check the firewall rule count first [pin]\n');
fs.writeFileSync(path.join(dir, 'LONG_MEMORY.md'), '# Long-term\n\n- Backup key rotation: stop the job before rotating the key\n- Printer toner is in the cabinet\n');
const hits = recallFor(dir, 'how do I rotate the backup key', { max: 3 });
check('recall finds the long-term lesson', hits.some((h) => h.includes('Backup key rotation')));
check('recall finds the logged procedure', hits.some((h) => h.includes('Did before') && h.includes('Rotate the backup key')));
check('recall skips unrelated lines', !hits.some((h) => h.includes('toner')));
// 3. Lines already in MEMORY.md are not repeated as hints.
const hits2 = recallFor(dir, 'check the firewall rule count', { max: 3 });
check('lines already loaded are not repeated', !hits2.some((h) => h.includes('firewall rule count')));
// 4. Extra matches (past chats) are used, at most three hints come back, and an empty message returns nothing.
const many = recallFor(dir, 'backup key rotation job', { extra: ['Backup key notes from chat A', 'Backup key notes from chat B', 'Backup key notes from chat C'], max: 3 });
check('at most three hints', many.length <= 3 && many.length > 0);
check('an empty message returns nothing', recallFor(dir, '', { max: 3 }).length === 0);
// 5. Weekly drafting: two similar multi-step runs in a week make a candidate; old runs don't count; once drafted, not again.
const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-draft-'));
const NOW = 1000 * 86400000;
const row = (ts, request, tools) => JSON.stringify({ ts, thread: 't', request, steps: tools.map((tool) => ({ tool, text: 'x' })) });
const tools = ['Bash', 'Read', 'Bash', 'Edit'];
fs.writeFileSync(path.join(d2, 'PROCEDURES.jsonl'), [
    row(NOW - 1 * 86400000, 'Rotate the backup key on the nas', tools),
    row(NOW - 2 * 86400000, 'Rotate the backup key for the nas share', tools),
    row(NOW - 30 * 86400000, 'Rotate the backup key old', tools),
    row(NOW - 1 * 86400000, 'Print the weekly report', ['Read', 'Write', 'Bash', 'Bash']),
].join('\n') + '\n');
const cand = draftCandidate(d2, { now: NOW });
check('two similar recent runs make a draft candidate', !!cand && cand.requests.length === 2);
check('old runs are left out of the candidate', cand && !cand.requests.some((r) => r.includes('old')));
check('unrelated work is not grouped in', cand && !cand.requests.some((r) => r.includes('report')));
markDrafted(d2, cand.key, NOW);
check('a drafted group is not drafted again', draftCandidate(d2, { now: NOW }) === null);
fs.rmSync(d2, { recursive: true, force: true });
const extra = ['Rotate certificates for staging', 'Rotate certificates for production'];
const ranked = recallFor(dir, 'Rotate certificates', { context: 'Check production', extra: [...extra, extra[1], 'Rotate certificates'] });
check('recent conversation breaks ties without repeating the prompt or duplicate results', ranked.length === 2 && ranked[0] === extra[1]);
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nall learning checks passed');
process.exit(failed ? 1 : 0);
