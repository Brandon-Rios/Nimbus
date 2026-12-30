// Generated from src/test/model-control.mts by npm run build. Edit the TypeScript source.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-control-'));
process.env.NIMBUS_DATA = temp;
const PC = await import('../pc.js');
const { db } = await import('../db.js');
try {
    const pc = PC.pcFromToken(PC.pair(PC.newCode(), 'Mock Windows PC'));
    const url = 'http://192.0.2.10:8080';
    assert(!PC.CMDS.has('model-control'));
    assert.throws(() => PC.controlModel(pc.id, 'start', url, false), /offline/);
    const first = PC.poll(pc, 'ready');
    assert.throws(() => PC.controlModel(pc.id, 'reboot', url, false), /Invalid/);
    assert.throws(() => PC.controlModel(pc.id, 'start', url, true), /already/);
    assert.throws(() => PC.controlModel(pc.id, 'stop', url, false), /launcher/);
    const launch = PC.controlModel(pc.id, 'start', url, false);
    const job = await first;
    assert.deepEqual(job.args, { action: 'start', host: '192.0.2.10' });
    assert.equal(job.cmd, 'model-control');
    assert.throws(() => PC.controlModel(pc.id, 'start', url, false), /busy/);
    assert.equal(PC.result({ id: pc.id + 1 }, { id: job.id, ok: true }), false);
    PC.result(pc, { id: job.id, ok: true, state: 'running' });
    assert.equal((await launch).state, 'running');
    const next = PC.poll(pc, 'running');
    const stop = PC.controlModel(pc.id, 'stop', url, true);
    const stopped = await next;
    assert.equal(stopped.args.action, 'stop');
    PC.result(pc, { id: stopped.id, ok: true, state: 'ready' });
    assert.equal((await stop).state, 'ready');
    console.log('PC model control simulation passed');
}
finally {
    db.close();
    fs.rmSync(temp, { recursive: true, force: true });
}
