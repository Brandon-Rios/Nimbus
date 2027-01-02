// Floating windows: any section or chat in a window of its own. Each is this same app (?win=<id>#<route>), so everything
// works in it as it does in the main view. It opens as a real browser/desktop window that can go to any monitor; it can
// be docked inside Nimbus instead (a frame that moves, resizes, minimizes and fills the page), which is also what
// phones and blocked pop-ups get. The bar at the bottom lists them all. Places are remembered on this device.
//   initWindows(ctx)   main page: ctx.describe(route) -> { title, icon, busy }
//   openWindow(route)  opens it, or brings up the one that already shows it
// Windows use the main page's live connection (NimbusHost.es): a browser allows about six per server over http.

export interface Box { x: number; y: number; w: number; h: number }
export interface Saved extends Box { id: string; home: string; route: string; min: boolean; max: boolean; own: boolean } // own: a window outside Nimbus
interface Win extends Saved { el: HTMLElement | null; out: Window | null }
export interface Described { title: string; icon: string; busy?: boolean }
interface Ctx {
  describe(route: string): Described;
  esc(s: unknown): string;
  toast(text: string): void;
  appId: string;
  ready(route: string): boolean; // false: that feature is off, or the bot is gone
}
export interface WindowHost {
  appId: string;
  es: EventSource | null;
  win: Window;
  route(id: string, route: string): void;
  hello(id: string, route: string, page: Window): void; // a separate window says it is there, every second
  focus(id: string): void;
  open(route: string, by?: Window): void; // by: the separate window that was clicked; only it may open another
  close(id: string): void;
  draft(id: string): Draft | null;
}
export interface Draft { key: string; text: string }

export const WIN_MAX = 10, MIN_W = 320, MIN_H = 240;
const PHONE = 760;

// ---------- geometry (no page needed: tested in test/windows.mjs) ----------
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
// Keeps a window inside the area, smaller if it has to be, so its title bar can always be reached.
export function fit(b: Box, W: number, H: number): Box {
  const w = clamp(b.w, Math.min(MIN_W, W), W), h = clamp(b.h, Math.min(MIN_H, H), H);
  return { w, h, x: clamp(b.x, 0, W - w), y: clamp(b.y, 0, H - h) };
}
// dir: the edges being dragged ('n', 'se', ...). The opposite edge stays where it is.
export function resize(b: Box, dir: string, dx: number, dy: number, W: number, H: number): Box {
  const r = { ...b }, right = b.x + b.w, bottom = b.y + b.h;
  if (dir.includes('e')) r.w = clamp(b.w + dx, MIN_W, W - b.x);
  if (dir.includes('s')) r.h = clamp(b.h + dy, MIN_H, H - b.y);
  if (dir.includes('w')) { r.x = clamp(b.x + dx, 0, right - MIN_W); r.w = right - r.x; }
  if (dir.includes('n')) { r.y = clamp(b.y + dy, 0, bottom - MIN_H); r.h = bottom - r.y; }
  return r;
}
export const isChat = (route: string) => /^(bot|room|t):\d+$/.test(route);
const ROUTE = /^((bot|room|t):\d+|home|projects|code|files|images|assets|studio|automations|memory|help(\/[\w-]*){0,2})$/;
export const validRoute = (r: unknown): r is string => typeof r === 'string' && ROUTE.test(r);
// Chats are tall and narrow, pages are wide. Each new one sits a little lower and further right. Pages start beside
// the sidebar (left: where it ends), so the next one can still be opened from it.
export function firstBox(route: string, n: number, W: number, H: number, left = 0): Box {
  const chat = isChat(route), w = chat ? 460 : Math.min(980, Math.max(560, W - left - 48)), h = chat ? 640 : 680, step = (n % 6) * 32;
  return fit({ w, h, x: (chat ? W - w - 40 : left + Math.max(16, (W - left - w) / 2 - 64)) + (chat ? -step : step), y: 56 + step }, W, H);
}
// What was saved, minus anything that can't be right.
export function readSaved(text: string | null | undefined): Saved[] {
  let list: unknown; try { list = JSON.parse(text || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.filter((s) => s && /^w[a-z0-9]{1,20}$/.test(s.id) && validRoute(s.route) && validRoute(s.home) && [s.x, s.y, s.w, s.h].every(Number.isFinite))
    .slice(0, WIN_MAX).map((s) => ({ id: s.id, home: s.home, route: s.route, x: s.x, y: s.y, w: s.w, h: s.h, min: !!s.min, max: !!s.max, own: !!s.own }));
}
// Where separate windows were last, by what they show. Screens left of or above the main one have negative places.
export function readPlaces(text: string | null | undefined): Record<string, Box> {
  try { return Object.fromEntries(Object.entries<Box>(JSON.parse(text || '{}')).filter(([r, b]) => validRoute(r) && b && [b.x, b.y, b.w, b.h].every(Number.isFinite) && b.w >= 200 && b.h >= 150).slice(-40)); } catch { return {}; }
}

// ---------- inside a window: the page that opened it ----------
let known: WindowHost | null = null;
export function windowHost(): WindowHost | null {
  // A window opened from another window finds the main page through it.
  let w: Window | null = window;
  for (let i = 0; w && i < 8; i++) {
    try {
      const up: Window | null = w.opener && !w.opener.closed ? w.opener : w.parent !== w ? w.parent : null;
      if (up?.NimbusHost) return known = up.NimbusHost;
      w = up;
    } catch { break; }
  }
  // That window in between may be closed by now.
  try { if (known && !known.win.closed && known.win.NimbusHost) return known = known.win.NimbusHost; } catch { /* it left Nimbus */ }
  return null;
}
// The host's live connection, used as if it were our own. Calls onLost once when that page goes away.
export function sharedEvents(host: WindowHost, onLost: () => void) {
  const es = host.es!, hostWin = host.win;
  const mine: [string, (e: MessageEvent) => void][] = [];
  const s = {
    onopen: null as null | (() => void), onerror: null as null | (() => void),
    addEventListener(type: string, fn: (e: MessageEvent) => void) { mine.push([type, fn]); es.addEventListener(type, fn); },
    close() { for (const [t, f] of mine.splice(0)) es.removeEventListener(t, f); hostWin.removeEventListener('pagehide', lost); },
  };
  const lost = () => { s.close(); onLost(); };
  s.addEventListener('open', () => s.onopen?.()); s.addEventListener('error', () => s.onerror?.());
  hostWin.addEventListener('pagehide', lost);
  addEventListener('pagehide', () => s.close()); // the host must not keep calling into a page that is gone
  // It's already connected: say so, as a new connection would.
  setTimeout(() => { s.onopen?.(); for (const [t, f] of mine) if (t === 'sync') f({ data: '{"resumed":false}' } as MessageEvent); });
  return s;
}

// ---------- the main page ----------
let X: Ctx, layer: HTMLElement, bar: HTMLElement;
const wins: Win[] = []; // back to front
const order: string[] = []; // ids as they stand in the bar
const gone = new Set<string>(); // closed here: a last hello must not bring them back
const drafts = new Map<string, string>(); // chat -> unsent text from a window that was closed or moved
const IC = (d: string) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = { min: IC('<path d="M5 18h14"/>'), max: IC('<rect x="5" y="5" width="14" height="14" rx="2"/>'), restore: IC('<rect x="4" y="8" width="12" height="12" rx="2"/><path d="M8 4h10a2 2 0 0 1 2 2v10"/>'),
  out: IC('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'), back: IC('<path d="M10 20H4v-6M4 20l9-9"/><path d="M6 10V5a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-5"/>'), close: IC('<path d="M6 6l12 12M18 6 6 18"/>') };
export const FLOAT_ICON = IC('<rect x="3" y="3" width="13" height="13" rx="2"/><path d="M20 9v10a1 1 0 0 1-1 1H9"/>');

const find = (id: string) => wins.find((w) => w.id === id);
const front = () => [...wins].reverse().find((w) => !w.min && !w.own);
const frameOf = (w: Win) => w.el?.querySelector('iframe') || null;
const area = () => ({ W: layer.clientWidth, H: layer.clientHeight });
const nameOf = (w: Win) => { const d = X.describe(w.route); return w.home === 'code' && w.route !== 'code' ? { ...d, title: 'Code · ' + d.title } : d; };
function save() {
  const keep = wins.map(({ el, out, ...s }) => s);
  try { if (keep.length) localStorage.floatWins = JSON.stringify(keep); else delete localStorage.floatWins; } catch { /* storage is off: they just aren't remembered */ }
}

export function initWindows(ctx: Ctx) {
  X = ctx;
  layer = document.createElement('div'); layer.id = 'fw-layer';
  bar = document.createElement('nav'); bar.id = 'fw-bar'; bar.setAttribute('aria-label', 'Open windows'); bar.hidden = true;
  document.body.append(layer, bar);
  window.NimbusHost = {
    appId: ctx.appId, es: null, win: window, hello,
    route(id, route) { const w = find(id); if (w && w.route !== route && validRoute(route)) { w.route = route; save(); drawWindows(); } },
    focus(id) { const w = find(id); if (w && !w.out && front() !== w) raise(w); },
    open: (route, by) => openWindow(route, by),
    close(id) { const w = find(id); if (w) closeWin(w); },
    draft(id) { const key = find(id)?.route || '', text = drafts.get(key); drafts.delete(key); return text ? { key, text } : null; },
  };
  bar.addEventListener('click', onBar);
  addEventListener('resize', () => wins.forEach(place));
  // A window that moved out was closed with its own X.
  setInterval(() => { for (const w of [...wins]) if (w.out?.closed) forget(w); }, 500);
}
// After the first state arrived, so names are known.
export function restoreWindows(es: EventSource) {
  window.NimbusHost!.es = es;
  for (const s of readSaved(localStorage.floatWins)) if (X.ready(s.route) && !find(s.id)) { wins.push({ ...s, el: null, out: null }); order.push(s.id); }
  order.sort(); // ids start with the time: the bar keeps the order they were opened in
  for (const w of wins) if (!w.min && !w.own) build(w); // minimized ones load when you open them; separate ones say hello if still open
  drawWindows(); save();
}

// A browser can only open windows on a click, so separate ones that are gone wait in the bar. Phones have no windows.
const canOwn = () => innerWidth > PHONE && !window.NimbusApp && !matchMedia('(hover: none) and (pointer: coarse)').matches;
export function openWindow(route: string, by: Window = window) {
  if (!validRoute(route) || !X.ready(route)) return;
  const same = wins.find((w) => w.route === route) || (isChat(route) ? undefined : wins.find((w) => w.home === route));
  if (same) return show(same, by);
  if (wins.length >= WIN_MAX) return X.toast(`Up to ${WIN_MAX} windows at once. Close one first.`);
  const { W, H } = area(), id = 'w' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36).padStart(2, '0');
  const w: Win = { id, home: route, route, ...firstBox(route, wins.filter((x) => isChat(x.home) === isChat(route)).length, W, H, document.getElementById('side')?.getBoundingClientRect().right || 0), min: false, max: false, own: canOwn(), el: null, out: null };
  wins.push(w); order.push(id); show(w, by);
}
function show(w: Win, by: Window = window) {
  if (w.out && !w.out.closed) return w.out.focus();
  if (!w.own) return raise(w);
  if (moveOut(w, by)) return;
  w.own = false; raise(w);
  X.toast('Your browser blocked the separate window, so it opened inside Nimbus. Allow pop-ups for Nimbus, then use the arrow in its title bar.');
}
// A separate window is there: it was just opened, or the main page was loaded again.
function hello(id: string, route: string, page: Window) {
  if (!window.NimbusHost?.es || gone.has(id) || !validRoute(route)) return;
  let w = find(id), changed = false;
  if (!w) { w = { id, home: route, route, x: 0, y: 0, w: 460, h: 640, min: false, max: false, own: true, el: null, out: null }; wins.push(w); order.push(id); order.sort(); changed = true; }
  if (!w.own) return; // just docked: this is the old page closing
  if (w.out !== page) { w.out = page; changed = true; }
  if (w.route !== route) { w.route = route; changed = true; }
  const b = { x: page.screenX, y: page.screenY, w: page.innerWidth, h: page.innerHeight }, all = readPlaces(localStorage.floatAt), was = all[w.home];
  if (b.w >= 200 && b.h >= 150 && JSON.stringify(was) !== JSON.stringify(b)) { delete all[w.home]; all[w.home] = b; try { localStorage.floatAt = JSON.stringify(all); } catch { /* not remembered */ } }
  if (changed) { drawWindows(); save(); }
}

function build(w: Win) {
  const el = w.el = document.createElement('section');
  el.className = 'fw'; el.dataset.fw = w.id; el.setAttribute('role', 'dialog');
  el.innerHTML = `<header class="fw-head" tabindex="0" title="Drag to move · double-click to fill the screen · arrow keys move, Shift+arrow keys resize">
      <span class="fw-ic"></span><b class="fw-title"></b>
      <button data-fwa="out" title="Move to its own window, outside Nimbus" aria-label="Move to its own window">${I.out}</button>
      <button data-fwa="min" title="Minimize" aria-label="Minimize">${I.min}</button>
      <button data-fwa="max"></button>
      <button data-fwa="close" title="Close" aria-label="Close">${I.close}</button></header>
    <iframe allow="microphone; camera; display-capture; clipboard-read; clipboard-write; fullscreen; autoplay"></iframe>
    ${['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map((d) => `<i class="fw-rs ${d}" data-dir="${d}"></i>`).join('')}`;
  frameOf(w)!.src = `/?win=${w.id}#${w.route}`;
  const head = el.querySelector<HTMLElement>('.fw-head')!;
  el.addEventListener('pointerdown', () => raise(w, false));
  head.addEventListener('pointerdown', (e) => { if (!(e.target as Element).closest('button')) drag(e, w, head, ''); });
  head.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('button')) fill(w); });
  head.addEventListener('keydown', (e) => onKey(e, w, head));
  el.querySelectorAll<HTMLElement>('.fw-rs').forEach((h) => h.addEventListener('pointerdown', (e) => drag(e, w, h, h.dataset.dir!)));
  el.addEventListener('click', (e) => {
    const a = (e.target as Element).closest<HTMLElement>('[data-fwa]')?.dataset.fwa;
    if (a === 'min') minimize(w); else if (a === 'max') fill(w); else if (a === 'close') closeWin(w); else if (a === 'out') { if (!moveOut(w)) X.toast('Your browser blocked the window. Allow pop-ups for Nimbus and try again.'); }
  });
  layer.append(el);
}
function place(w: Win) {
  if (!w.el) return;
  const { W, H } = area(), b = fit(w, W, H); // the saved size stays, for when the screen is bigger again
  Object.assign(w.el.style, innerWidth <= PHONE || w.max ? { left: '0', top: '0', width: '100%', height: '100%' } : { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px' });
  w.el.classList.toggle('max', w.max);
  const m = w.el.querySelector<HTMLElement>('[data-fwa="max"]')!; m.innerHTML = w.max ? I.restore : I.max; m.title = w.max ? 'Restore size' : 'Fill the screen'; m.setAttribute('aria-label', m.title);
}
function raise(w: Win, focus = true) {
  const was = front() === w && !w.min && !!w.el;
  wins.splice(wins.indexOf(w), 1); wins.push(w); w.min = false;
  if (!w.el) build(w);
  if (!was) { drawWindows(); save(); }
  if (focus) frameOf(w)?.contentWindow?.focus();
}
function minimize(w: Win) {
  w.min = true; drawWindows(); save();
  bar.querySelector<HTMLElement>(`[data-fwb="${w.id}"]`)?.focus({ preventScroll: true });
}
function fill(w: Win) { w.max = !w.max; place(w); save(); }
function forget(w: Win) {
  w.el?.remove(); w.el = null; gone.add(w.id);
  const i = wins.indexOf(w); if (i >= 0) wins.splice(i, 1);
  const o = order.indexOf(w.id); if (o >= 0) order.splice(o, 1);
  drawWindows(); save();
  void fetch('/api/events/leave', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: `${X.appId}.${w.id}` }) }).catch(() => {});
}
function closeWin(w: Win) { const out = w.out; keepDraft(out || frameOf(w)?.contentWindow); w.out = null; forget(w); out?.close(); }

// Moving a window in or out loads its page again, so what you were typing goes along. Closed, it's there the next time.
function keepDraft(page: Window | null | undefined) {
  try { const d = page?.NimbusWin?.draft(); if (d?.text) drafts.set(d.key, d.text); } catch { /* it went to the sign-in page */ }
}
// False when the browser blocked it; the window then stays as it was.
function moveOut(w: Win, by: Window = window): boolean {
  const r = w.el?.getBoundingClientRect(), page = frameOf(w)?.contentWindow;
  const at = readPlaces(localStorage.floatAt)[w.home] || { x: Math.round(screenX + (r?.left ?? w.x)), y: Math.round(screenY + (r?.top ?? w.y)), w: Math.round(r?.width ?? w.w), h: Math.round(r?.height ?? w.h) };
  keepDraft(page);
  const out = by.open(`/?win=${w.id}&out=1#${w.route}`, 'nimbus-' + w.id, `popup,width=${at.w},height=${at.h},left=${at.x},top=${at.y}`);
  if (!out) { if (page?.NimbusWin) page.NimbusWin.kept = false; return false; }
  w.el?.remove(); w.el = null; w.out = out; w.own = true; w.min = w.max = false; drawWindows(); save();
  return true;
}
function moveIn(w: Win) { const out = w.out; keepDraft(out); w.out = null; w.own = false; out?.close(); raise(w); }

function drag(e: PointerEvent, w: Win, on: HTMLElement, dir: string) {
  if (e.button !== 0 || innerWidth <= PHONE || (w.max && dir)) return;
  const { W, H } = area(), sx = e.clientX, sy = e.clientY; let from = fit(w, W, H), moved = false;
  // Listens on the page rather than counting on pointer capture, which Chrome drops once a frame was in use. Frames would
  // swallow the pointer, so they are out of its way from the start.
  document.body.classList.add('fw-drag'); try { on.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) {
      moved = true;
      if (w.max) { w.max = false; from = fit({ ...w, x: sx - w.w * (sx / W), y: 0 }, W, H); } // pulled off full screen, under the pointer
    }
    Object.assign(w, dir ? resize(from, dir, dx, dy, W, H) : fit({ ...from, x: from.x + dx, y: from.y + dy }, W, H)); place(w);
  };
  const ends = ['pointerup', 'pointercancel', 'blur'];
  const up = () => { removeEventListener('pointermove', move); for (const k of ends) removeEventListener(k, up); document.body.classList.remove('fw-drag'); if (moved) save(); };
  addEventListener('pointermove', move); for (const k of ends) addEventListener(k, up);
}
function onKey(e: KeyboardEvent, w: Win, head: HTMLElement) {
  if (e.target !== head || e.ctrlKey || e.altKey || e.metaKey) return;
  const d = ({ ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] } as Record<string, number[]>)[e.key];
  if (e.key === 'Enter') { e.preventDefault(); return fill(w); }
  if (!d || w.max || innerWidth <= PHONE) return;
  e.preventDefault(); const { W, H } = area(), b = fit(w, W, H);
  Object.assign(w, e.shiftKey ? resize(b, 'se', d[0], d[1], W, H) : fit({ ...b, x: b.x + d[0], y: b.y + d[1] }, W, H)); place(w); save();
}

function onBar(e: Event) {
  const t = (e.target as Element).closest<HTMLElement>('button'); if (!t) return;
  if (t.dataset.fwall !== undefined) { const open = wins.filter((w) => !w.own && !w.min); for (const w of open) w.min = true; drawWindows(); save(); return; }
  const w = find(t.dataset.fwb || t.dataset.fwx || t.dataset.fwin || ''); if (!w) return;
  if (t.dataset.fwx) return closeWin(w);
  if (t.dataset.fwin) return moveIn(w);
  if (w.own) return show(w);
  if (!w.min && front() === w) return minimize(w);
  raise(w);
}
// Titles, stacking and the bar. Also called when Nimbus's state changes (names, who is working).
export function drawWindows() {
  if (!bar) return;
  const top = front();
  wins.forEach((w, i) => {
    if (!w.el) return;
    const d = nameOf(w); w.el.hidden = w.min; w.el.style.zIndex = String(i + 1); w.el.classList.toggle('front', w === top); w.el.setAttribute('aria-label', d.title);
    w.el.querySelector('.fw-title')!.textContent = d.title; const ic = w.el.querySelector('.fw-ic')!; if (ic.innerHTML !== d.icon) ic.innerHTML = d.icon;
    frameOf(w)!.title = d.title; place(w);
  });
  const had = !bar.hidden; bar.hidden = !wins.length;
  document.documentElement.classList.toggle('has-fw', wins.length > 0);
  if (had === bar.hidden) wins.forEach(place); // the bar takes some of the height
  const html = order.map((id) => {
    const w = find(id)!, d = nameOf(w), t = X.esc(d.title), away = w.own && !w.out, where = away ? 'closed, click to open' : w.own ? 'in its own window' : w.min ? 'minimized' : '';
    return `<span class="fw-chip${w === top ? ' on' : ''}${w.min || away ? ' min' : ''}"><button data-fwb="${id}" title="${t}${where && ' · ' + where}" aria-label="${t}${where && ', ' + where}">${d.icon}<span>${t}</span>${d.busy ? '<i class="fw-busy" title="Working"></i>' : ''}</button>${
      w.own ? `<button data-fwin="${id}" title="Dock inside Nimbus" aria-label="Dock ${t} inside Nimbus">${I.back}</button>` : ''}<button data-fwx="${id}" title="Close" aria-label="Close ${t}">${I.close}</button></span>`;
  }).join('') + (wins.filter((w) => !w.min && !w.own).length > 1 ? `<button class="fw-all" data-fwall title="Minimize all windows">${I.min}<span>Minimize all</span></button>` : '');
  if (bar.dataset.html === html) return;
  const at = bar.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.fwb : '';
  bar.innerHTML = bar.dataset.html = html; if (at) bar.querySelector<HTMLElement>(`[data-fwb="${at}"]`)?.focus({ preventScroll: true });
}
