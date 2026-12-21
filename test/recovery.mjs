// Generated from src/test/recovery.mts by npm run build. Edit the TypeScript source.
// Exercise startup against a disposable database. Cancel restored work before the queue runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-recovery-'));
process.env.NIMBUS_DATA = dir;
try {
    const { q } = await import('../db.js');
    const { recoverRuns, cancelQueued, editQueued } = await import('../runner.js');
    const botId = q("INSERT INTO bots(name) VALUES ('Recovery')").run().lastInsertRowid;
    const thread = 'bot:' + botId;
    function message() {
        return q("INSERT INTO messages(thread,author,body,queued) VALUES (?,'user','hello',1)").run(thread).lastInsertRowid;
    }
    const stale = message();
    const entry = { botId, thread, msgId: stale, text: 'hello', suffix: '' };
    function run(json, status = 'queued') {
        return q('INSERT INTO runs(bot_id,thread,status,queue_json) VALUES (?,?,?,?)').run(botId, thread, status, json).lastInsertRowid;
    }
    const interrupted = [
        run('{'), run('null'), run(JSON.stringify({ ...entry, msgId: {} })),
        run(JSON.stringify({ ...entry, msgId: -1 })), run(JSON.stringify({ ...entry, thread: 'wrong' })),
        run(JSON.stringify({ ...entry, text: null })), run(null), run(JSON.stringify(entry), 'running'),
    ];
    const msgId = message();
    const valid = run(JSON.stringify({ ...entry, msgId }));
    function trace(body) {
        const id = q("INSERT INTO messages(thread,author,kind,body) VALUES (?,'bot','trace',?)").run(thread, body).lastInsertRowid;
        return () => q('SELECT body FROM messages WHERE id=?').get(id).body;
    }
    const broken = trace('{"status":"running",');
    const stopping = trace('{"status":"stopping"}');
    const completed = trace('{"status":"done","text":"running"}');
    const live = trace(JSON.stringify({ status: 'running', steps: ['done', 'running', 'waiting'].map(state => ({ state })) }));
    recoverRuns();
    assert.equal(broken(), '{"status":"running",');
    assert.equal(JSON.parse(stopping()).status, 'interrupted');
    assert.equal(JSON.parse(completed()).status, 'done');
    const restored = JSON.parse(live());
    assert.ok(restored.interruptedByRestart);
    assert.deepEqual(restored.steps.map(s => s.state), ['done', 'error', 'error']);
    const row = id => q('SELECT * FROM runs WHERE id=?').get(id);
    const queued = id => q('SELECT queued FROM messages WHERE id=?').get(id).queued;
    for (const id of interrupted) {
        const r = row(id);
        assert.equal(r.status, 'interrupted');
        assert.ok(r.ended_at && r.fail_reason);
    }
    assert.equal(queued(stale), 0);
    assert.equal(queued(msgId), 1);
    assert.equal(row(valid).status, 'queued');
    assert.ok(editQueued(msgId, 'updated'));
    assert.equal(JSON.parse(row(valid).queue_json).text, 'updated');
    assert.ok(cancelQueued(msgId));
    assert.equal(row(valid).status, 'stopped');
    console.log('Restart recovery passed');
}
finally {
    fs.rmSync(dir, { recursive: true, force: true });
}
