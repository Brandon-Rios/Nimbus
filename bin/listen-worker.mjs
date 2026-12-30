#!/usr/bin/env node
// Generated from src/bin/listen-worker.mts by npm run build. Edit the TypeScript source.
// Live words for dictation: keeps a streaming speech model loaded and works only on the new sound each time. Installed by
// bin/install-live-words.sh, started and stopped by listen.js. It opens no network port and writes no files.
// Usage: listen-worker.mjs FOLDER MODEL THREADS. In: a kind byte, a 4-byte length, then the data. Kind 1 starts a new
// piece (JSON { words }), kind 2 is 16 kHz mono 16-bit sound. Each is answered with one JSON line; the first is { ready }.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const [folder, file, threads] = process.argv.slice(2);
if (!threads) {
    console.error('usage: listen-worker FOLDER MODEL THREADS');
    process.exit(2);
}
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const { TranscribeModel } = await import(pathToFileURL(path.join(folder, 'node_modules/transcribe-cpp/dist/index.js')).href);
const model = await TranscribeModel.load(file, { backend: 'cpu' });
const session = model.createSession({ nThreads: Number(threads) || 4 });
// 1 = work in steps of 0.16 s. 6 (0.56 s) is half the work, but words show about 0.4 s later.
const family = { kind: 'parakeet', attContextRight: 1 };
let stream = null;
async function handle(kind, data) {
    if (kind === 1) {
        stream?.reset();
        stream = null;
        const { words = [] } = JSON.parse(data.toString('utf8'));
        stream = await session.stream({ family, ...(words.length && model.supports('vocabulary') ? { vocabulary: words } : {}) });
        return { text: '' };
    }
    if (!stream)
        throw new Error('No piece was started');
    const pcm = new Float32Array(data.length >> 1);
    for (let i = 0; i < pcm.length; i++)
        pcm[i] = data.readInt16LE(i * 2) / 32768;
    await stream.feed(pcm);
    return { text: stream.text.full };
}
// The first sums are slow (memory is still being filled), so do them on silence before anyone is waiting.
await handle(1, Buffer.from('{}'));
await handle(2, Buffer.alloc(64_000));
out({ ready: true });
let buf = Buffer.alloc(0);
for await (const part of process.stdin) {
    buf = Buffer.concat([buf, part]);
    while (buf.length >= 5 && buf.length >= 5 + buf.readUInt32LE(1)) {
        const kind = buf[0], end = 5 + buf.readUInt32LE(1), data = buf.subarray(5, end);
        try {
            out(await handle(kind, data));
        }
        catch (e) {
            out({ error: e.message });
        }
        buf = buf.subarray(end);
    }
}
process.exit(0);
