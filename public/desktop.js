// Generated from src/public/desktop.ts by npm run build. Edit the TypeScript source.
const web = () => window.chrome?.webview;
export const inDesktop = () => !!window.NimbusDesktop && !!web();
export const hasDesktop = () => inDesktop() && !!window.NimbusDesktop.settings;
const waiting = new Map();
let next = 0, heard = false;
export function desktop(op, more = {}) {
    if (!hasDesktop())
        return Promise.reject(new Error('Open this page in the Nimbus app on that PC'));
    if (!heard) {
        heard = true;
        web().addEventListener('message', (e) => { const m = e.data, w = waiting.get(m?.desktop); if (!w)
            return; waiting.delete(m.desktop); if (m.ok)
            w.ok(m.value);
        else
            w.no(new Error(m.error || 'That didn’t work')); });
    }
    const id = ++next;
    return new Promise((ok, no) => { waiting.set(id, { ok, no }); web().postMessage({ ...more, op, desktop: id }); });
}
