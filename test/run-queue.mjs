// Generated from src/test/run-queue.mts by npm run build. Edit the TypeScript source.
import assert from 'node:assert/strict';
import { createRunQueue } from '../run-queue.js';
import { parseContextReport } from '../context-report.js';
import { comboOf } from '../public/shortcuts.js';
const starts = [], cancelled = new Set(), gates = new Map();
const queue = createRunQueue({
    threadLimit: () => 2, planHasRoom: async () => true,
    queued: id => !cancelled.has(id),
    refresh() { },
    async execute({ runId }) {
        starts.push(runId);
        await new Promise((resolve, reject) => gates.set(runId, { resolve, reject }));
    }
});
const run = (runId, thread, source = 'user') => queue.enqueue({ runId, thread, source, botId: 1, prompt: 'test', depth: 0, quiet: false });
const tick = () => new Promise(resolve => setImmediate(resolve));
const a = run(1, 't:1');
const b = run(2, 't:1');
const c = run(3, 't:2');
await tick();
assert.deepEqual(starts, [1, 3]);
assert.equal(queue.count(1), 2);
const d = run(4, 't:3', 'schedule');
const e = run(5, 't:4');
await tick();
cancelled.add(5);
gates.get(1).reject(new Error('simulated failure'));
await assert.rejects(a, /simulated failure/);
await tick();
assert.deepEqual(starts, [1, 3, 2]);
gates.get(3).resolve();
await tick();
assert.equal(queue.count(1), 1);
gates.get(2).resolve();
await tick();
assert.deepEqual(starts, [1, 3, 2, 4]);
gates.get(4).resolve();
await Promise.all([b, c, d, e]);
assert.equal(queue.count(1), 0);
const report = parseContextReport('**Model:** sample\n**Tokens:** 12.5k / 1m\n### Categories\n|Name|Tokens|Pct|\n|Files|2k|2%|');
assert.equal(report.used, 12500);
assert.equal(report.total, 1000000);
assert.deepEqual(report.categories, [{ name: 'Files', tokens: 2000, pct: 2 }]);
assert.equal(comboOf({ ctrlKey: true, shiftKey: true, altKey: false, metaKey: false, code: 'KeyF' }), 'Ctrl+Shift+KeyF');
console.log('Queue ordering, cancellation, slot recovery, context and shortcuts passed');
