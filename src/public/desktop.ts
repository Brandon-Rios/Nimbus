// Talks to the Nimbus app for Windows this page is open in (desktop/DesktopSettings.cs). Used by 3D Studio → Settings
// and Settings → Your PC. The page only names things by id; folders and commands are chosen in Windows' own dialogs.
type Any = any;
const web = () => (window.chrome as Any)?.webview;
export const inDesktop = () => !!window.NimbusDesktop && !!web();
export const hasDesktop = () => inDesktop() && !!window.NimbusDesktop!.settings;
const waiting = new Map<number, { ok: (v: Any) => void; no: (e: Error) => void }>();
let next = 0, heard = false;
export function desktop(op: string, more: object = {}): Promise<Any> {
  if (!hasDesktop()) return Promise.reject(new Error('Open this page in the Nimbus app on that PC'));
  if (!heard) { heard = true; web().addEventListener('message', (e: Any) => { const m = e.data, w = waiting.get(m?.desktop); if (!w) return; waiting.delete(m.desktop); if (m.ok) w.ok(m.value); else w.no(new Error(m.error || 'That didn’t work')); }); }
  const id = ++next; return new Promise((ok, no) => { waiting.set(id, { ok, no }); web().postMessage({ ...more, op, desktop: id }); });
}
