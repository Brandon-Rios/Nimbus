// Update notice (updates.js): version order, how each kind of install updates, and the check against a stand-in for GitHub.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-updates-'));
let location = '/Brandon-Rios/Nimbus/releases/tag/v9.1.0', asked: http.IncomingMessage | null = null;
const github = http.createServer((req, res) => { asked = req; res.writeHead(302, { location }); res.end(); }).listen(0, '127.0.0.1');
await new Promise((r) => github.once('listening', r));
process.env.NIMBUS_DATA = path.join(dir, 'data');
process.env.NIMBUS_UPDATE_URL = `http://127.0.0.1:${(github.address() as AddressInfo).port}/latest`;
try {
  const U = await import('../updates.js');
  assert.ok(U.newer('2.10.0', '2.9.9')); assert.ok(U.newer('v3.0.0', '2.99.99'));
  assert.ok(!U.newer('2.7.3', '2.7.3')); assert.ok(!U.newer('2.7.2', '2.7.3')); assert.ok(!U.newer('', '2.7.3')); assert.ok(!U.newer('2.7.3', ''));

  const only = (...files: string[]) => (p: fs.PathLike) => files.includes(String(p));
  assert.deepEqual(U.installed(dir, only(), 'linux'), { version: '', kind: 'git' }, 'an unknown copy has no version, so it never checks');
  fs.writeFileSync(path.join(dir, 'release.json'), '{"version":"2.7.3"}');
  for (const [tool, kind] of [['apt-get', 'deb'], ['pacman', 'arch'], ['zypper', 'suse'], ['dnf', 'fedora']])
    assert.deepEqual(U.installed(dir, only('/usr/bin/' + tool), 'linux'), { version: '2.7.3', kind });
  assert.equal(U.installed(dir, only(), 'win32').kind, 'windows');

  const cmd = (k: Parameters<typeof U.howTo>[0], arch: string) => (U.howTo(k, "/home/o'neil/nimbus", arch) as { command: string }).command;
  assert.match(cmd('deb', 'arm64'), /nimbus_arm64\.deb && sudo apt install \.\/nimbus_arm64\.deb$/);
  assert.match(cmd('fedora', 'x64'), /dnf install \.\/nimbus\.x86_64\.rpm$/);
  assert.match(cmd('git', 'x64'), /^cd '\/home\/o'\\''neil\/nimbus' && git pull/, 'a quote in the folder name is safe to paste');
  assert.match((U.howTo('windows') as { download: string }).download, /NimbusSetup\.exe$/);

  assert.equal((await U.checkForUpdate()).latest, '9.1.0');
  assert.equal(asked!.method, 'HEAD'); assert.equal(asked!.headers['user-agent'], 'Nimbus'); assert.equal(asked!.headers.cookie, undefined);
  location = 'https://example.com/releases/tag/v9.9.9"><script>';
  await assert.rejects(U.checkForUpdate(), /did not say/);
  assert.equal(U.updateStatus().latest, '9.1.0', 'a bad answer changes nothing');
  console.log('Update notice passed');
} finally { github.close(); github.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); }
process.exit(0);
