import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGate } from '../gate.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-missions-'));
process.env.NIMBUS_DATA = dir;
try {
  const { q } = await import('../db.js');
  const { advance, createMission, parsePlan, registerMissions } = await import('../missions.js');
  const { recoverQueue } = await import('../recovery.js');
  const team = ['One', 'Two', 'Three'].map((name) => q('INSERT INTO bots(name) VALUES (?)').run(name).lastInsertRowid);
  const base = {
    team,
    goal: 'Build sample',
    minutes: 20,
    cap: 0,
    kind: 'plan',
    mode: 'ask',
    route: 'default',
    review: true,
    repair: true,
  };
  const plan = JSON.stringify([
    { bot: team[0], title: 'First' },
    { bot: team[1], title: 'Second' },
    { bot: team[1], title: 'Third', deps: [1, 2] },
  ]);
  assert.throws(() => parsePlan('[{"title":"x","bot":1,"deps":[1]}]', team));
  assert.throws(() => parsePlan('[{"title":"x","bot":999}]', team));
  assert.throws(() => createMission({ ...base, route: 'local' }));
  const calls = [],
    stopped = [];
  const api = {
    runBot(job) {
      calls.push(job);
      return q("INSERT INTO runs(bot_id,thread,status,source) VALUES (?,?,'running',?)").run(
        job.botId,
        job.thread,
        job.source
      ).lastInsertRowid;
    },
    stopRun: (id) => stopped.push(id),
    body: async (b) => b,
    json: (res, status, data) => Object.assign(res, { status, data }),
  };
  const routes = {};
  registerMissions((method, url, fn) => (routes[method + url] = fn), api);
  const resume = async (m) => {
    const res = {};
    await routes['POST/api/missions']({ id: m.id, state: m.state, action: 'resume' }, res);
    assert.equal(res.status, 200);
    return res.data;
  };
  function finish(s, text, status = 'done', reason = null) {
    q('UPDATE runs SET status=?,cost_usd=.2,fail_reason=? WHERE id=?').run(status, reason, s.run);
    q("INSERT INTO messages(thread,run_id,author,kind,body) VALUES (?,?,?,'text',?)").run(
      s.thread,
      s.run,
      String(s.bot),
      text
    );
  }
  let m = createMission(base);
  const tick = () => advance(m, api);
  tick();
  assert.match(calls[0].source, /^mission:off:/);
  finish(m.steps[0], plan);
  tick();
  tick();
  assert.equal(m.state, 'proposed');
  assert.equal(calls.length, 1);
  // Persist the result just as the scheduler does.
  const persist = () => q('UPDATE missions SET state=?, data=? WHERE id=?').run(m.state, JSON.stringify(m), m.id);
  persist();
  m = await resume(m);
  tick();
  assert.deepEqual(
    m.steps.map((s) => s.status),
    ['running', 'running', 'waiting']
  );
  finish(m.steps[0], 'evidence\nCOMPLETE');
  tick();
  persist();
  recoverQueue();
  m = JSON.parse(q('SELECT data FROM missions WHERE id=?').get(m.id).data);
  tick();
  assert.equal(m.state, 'blocked');
  assert.equal(calls.length, 3);
  persist();
  m = await resume(m);
  tick();
  assert.equal(m.steps[0].attempts, 1);
  assert.equal(m.steps[1].attempts, 2);
  finish(m.steps[1], 'COMPLETE');
  tick();
  assert.match(calls.at(-1).prompt, /evidence/);
  finish(m.steps[2], 'COMPLETE');
  tick();
  assert.equal(calls.at(-1).botId, team[2]);
  finish(m.steps.at(-1), 'FAIL');
  tick();
  assert.equal(m.repaired, true);
  finish(m.steps.at(-1), 'COMPLETE');
  tick();
  finish(m.steps.at(-1), 'PASS');
  tick();
  assert.equal(m.state, 'done');
  m = createMission({ ...base, kind: 'compare', expected: '42', cap: 0.1 });
  tick();
  finish(m.steps[0], '42');
  tick();
  assert.equal(m.state, 'limit');
  assert.equal(m.steps[0].pass, true);
  m = createMission({ ...base, kind: 'direct' });
  tick();
  finish(m.steps[0], '', 'error', 'rate_limit');
  tick();
  assert.equal(m.state, 'blocked');
  m = createMission({ ...base, kind: 'compare' });
  tick();
  finish(m.steps[0], '', 'error', 'rate_limit');
  tick();
  assert.ok(m.steps[0].after > Date.now());
  m.start = 0;
  tick();
  assert.equal(stopped.length, 2);
  assert.throws(() => createMission({ ...base, kind: 'direct', mode: 'off', verify: 'npm test' }));
  for (const state of ['done', 'error']) {
    m = createMission({ ...base, kind: 'direct', verify: 'npm test', review: false });
    tick();
    const s = m.steps[0];
    q("INSERT INTO messages(thread,run_id,author,kind,body) VALUES (?,?,?,'trace',?)").run(
      s.thread,
      s.run,
      String(s.bot),
      JSON.stringify({ steps: [{ tool: 'Bash', cmd: 'npm test', state }] })
    );
    finish(s, 'COMPLETE');
    tick();
    assert.equal(m.state, state === 'done' ? 'done' : 'blocked');
  }
  const gate = createGate({
    nimbusDir: dir,
    ownDir: () => dir + '/one',
    trusted: () => false,
    journal() {},
    ask: () => 42,
  });
  const decide = async (mode, tool) =>
    (await gate.decide({ id: 1, approval_rules: [], allow_rules: [] }, { source: 'mission:' + mode }, tool, {}))
      .decision;
  assert.equal(await decide('off', 'Read'), 'deny');
  assert.equal(await decide('observe', 'Write'), 'deny');
  assert.equal(await decide('ask', 'Read'), 'ask');
  console.log('Mission planning, dependencies, restart, review, limits and permissions passed');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
