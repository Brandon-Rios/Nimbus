// Generated from src/app-downloads.ts by npm run build. Edit the TypeScript source.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const releases = fileURLToPath(new URL('./app-downloads/current/', import.meta.url));
// Only compiled origins are routable. No request value becomes a path or a build argument.
export function selectDownload(host, secure, origins) {
    if (typeof host !== 'string' || !/^[a-z0-9.:[\]-]+$/i.test(host))
        return -1;
    const origin = (secure ? 'https://' : 'http://') + host.toLowerCase();
    const exact = origins.indexOf(origin);
    if (exact !== -1)
        return exact;
    // TLS may terminate at a reverse proxy. Never downgrade a suggested HTTPS URL.
    if (!secure)
        return origins.indexOf('https://' + host.toLowerCase().replace(/:443$/, ''));
    return -1;
}
export function downloadsFor(host, secure, fallback, root = releases) {
    try {
        const dir = fs.realpathSync(root);
        const origins = JSON.parse(fs.readFileSync(path.join(dir, 'origins.json'), 'utf8'));
        const index = selectDownload(host, secure, origins);
        return path.join(dir, index < 0 ? 'generic' : String(index));
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return fallback;
        throw e;
    }
}
