// Generated from src/test/app-downloads.mts by npm run build. Edit the TypeScript source.
import assert from 'node:assert/strict';
import { selectDownload, downloadsFor } from '../app-downloads.js';
const origins = ['https://nimbus.example.com', 'https://192.0.2.10:8443', 'http://192.0.2.10:8787'];
assert.equal(selectDownload('NIMBUS.example.com', true, origins), 0);
assert.equal(selectDownload('nimbus.example.com', false, origins), 0);
assert.equal(selectDownload('192.0.2.10:8443', true, origins), 1);
assert.equal(selectDownload('192.0.2.10:8787', false, origins), 2);
for (const host of ['nimbus.example.com:8080', 'someone.example.com', 'nimbus.example.com/path', undefined, 'x@nimbus.example.com', '../private'])
    assert.equal(selectDownload(host, true, origins), -1);
assert.equal(downloadsFor('nimbus.example.com', true, 'fallback', '/nonexistent/nimbus-builds'), 'fallback');
console.log('Download origin selection passed');
