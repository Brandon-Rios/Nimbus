import type { ServerResponse } from 'node:http';
import zlib from 'node:zlib';

// Big answers (a chat's messages, the app state) go gzipped when the browser accepts it: a chat is often 200+ KB of JSON.
export const json = (res: ServerResponse, code: number, data: unknown) => {
  const out = JSON.stringify(data);
  if (out.length > 8192 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) {
    res.writeHead(code, { 'content-type': 'application/json', 'content-encoding': 'gzip', vary: 'accept-encoding' });
    return res.end(zlib.gzipSync(out, { level: 5 }));
  }
  res.writeHead(code, { 'content-type': 'application/json' }); res.end(out);
};
