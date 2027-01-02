// Floating windows: sizes that always stay reachable, what is restored, and one connection for several chats. Run: node test/windows.mjs
import type { ServerResponse } from 'node:http';
const { fit, resize, firstBox, readSaved, readPlaces, validRoute, WIN_MAX, MIN_W, MIN_H } = await import('../public/windows.js');
const { addClient, watch, unwatch, appId, broadcast, broadcastPatch, toViewers } = await import('../events.js');

let pass = 0; const failed: string[] = [];
async function test(name: string, fn: () => void) { try { fn(); pass++; console.log('  ok  ', name); } catch (e) { failed.push(name); console.log('  FAIL', name, '-', (e as Error).message); } }
const eq = (a: unknown, b: unknown, msg = 'mismatch') => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`); };
const inside = (b: { x: number; y: number; w: number; h: number }, W: number, H: number) => { if (b.x < 0 || b.y < 0 || b.x + b.w > W || b.y + b.h > H) throw new Error(`outside ${W}x${H}: ${JSON.stringify(b)}`); };

console.log('Window sizes');
await test('a window saved on a big screen still fits a small one', () => {
  inside(fit({ x: 2400, y: 1300, w: 1200, h: 900 }, 1000, 600), 1000, 600); inside(fit({ x: -50, y: -50, w: 400, h: 300 }, 280, 200), 280, 200);
});
await test('dragging an edge moves only that edge, and stops at the smallest size and the screen', () => {
  const b = { x: 100, y: 100, w: 500, h: 400 };
  eq(resize(b, 'se', 50, 20, 1200, 800), { x: 100, y: 100, w: 550, h: 420 });
  const nw = resize(b, 'nw', 900, 900, 1200, 800); eq([nw.w, nw.h, nw.x + nw.w, nw.y + nw.h], [MIN_W, MIN_H, 600, 500], 'the far corner stays');
  for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) for (const m of [-5000, 5000]) inside(resize(b, d, m, m, 1200, 800), 1200, 800);
});
await test('new windows start on screen and not on top of each other', () => {
  const a = firstBox('bot:1', 0, 1280, 700), b = firstBox('bot:2', 1, 1280, 700); inside(a, 1280, 700); inside(b, 1280, 700); if (a.x === b.x) throw new Error('same place');
  for (let i = 0; i < 12; i++) inside(firstBox('studio', i, 800, 500), 800, 500);
  if (firstBox('studio', 0, 1440, 800, 280).x < 280) throw new Error('covers the sidebar');
});
await test('only sound saved windows come back', () => {
  const w = { id: 'wabc', home: 'studio', route: 'studio', x: 1, y: 2, w: 500, h: 400, min: true, max: false, own: false };
  eq(readSaved(JSON.stringify([w, { ...w, id: '"><b' }, { ...w, route: 'javascript:alert(1)' }, { ...w, x: null }, null])), [w]);
  eq(readSaved('{nope'), []); eq(readSaved(null), []); eq(readSaved(JSON.stringify(Array(40).fill(w))).length, WIN_MAX);
  for (const r of ['bot:1', 't:22', 'room:3', 'help/chats/part', 'memory']) eq(validRoute(r), true, r); for (const r of ['bot:x', '//evil', 'help/../x', '']) eq(validRoute(r), false, r);
});

await test('a separate window goes back to where it was, also on a monitor left of the main one', () => {
  const b = { x: -1800, y: -200, w: 500, h: 700 }; eq(readPlaces(JSON.stringify({ 'bot:1': b, bad: b, studio: { ...b, w: 0 } })), { 'bot:1': b }); eq(readPlaces('nope'), {});
});

console.log('One connection for the page and its windows');
const listen = (id: string, thread = '') => { const got: string[] = []; const res = { writableLength: 0, write: (t: string) => { for (const m of t.matchAll(/^event: (\w+)\ndata: (.*)/gm)) if (m[1] !== 'sync') got.push(m[1] + ' ' + (JSON.parse(m[2]).thread || '')); return true; }, on: () => {} } as unknown as ServerResponse; return { got, app: addClient(res, { id, thread }) }; };
await test('it carries the chats of every window, each change once', () => {
  const { got } = listen('pageone', 'bot:1'); watch('pageone.w1', 'bot:2'); watch('pageone.w2', 'bot:2');
  for (const t of ['bot:1', 'bot:2', 'bot:3']) { broadcastPatch({ thread: t }, () => ({})); toViewers('reply_live', { thread: t }, t); }
  eq(got, ['trace_patch bot:1', 'reply_live bot:1', 'trace_patch bot:2', 'reply_live bot:2']);
});
await test('switching the page’s chat keeps the windows’ chats, and a closed window’s chat stops', () => {
  const { got } = listen('pagetwo', 'bot:1'); watch('pagetwo.w1', 'bot:2'); watch('pagetwo', 'bot:5');
  for (const t of ['bot:1', 'bot:2', 'bot:5']) broadcast('message_update', { thread: t }); eq(got.splice(0), ['message_update bot:2', 'message_update bot:5']);
  unwatch('pagetwo.w1'); broadcast('message_update', { thread: 'bot:2' }); eq(got, []); unwatch('pagetwo'); broadcast('message_update', { thread: 'bot:5' }); eq(got, ['message_update bot:5'], 'the page itself stays');
});
await test('a window that asked before the page connected doesn’t hide the page’s own chat', () => { watch('pagethree.w1', 'bot:2'); eq(listen('pagethree', 'bot:1').app?.threads.sort(), ['bot:1', 'bot:2']); });
await test('another page’s windows are not mixed in', () => { const { got } = listen('pagefour', 'bot:1'); watch('pagefive.w1', 'bot:9'); broadcast('message_update', { thread: 'bot:9' }); eq(got, []); });
await test('ids are checked', () => { eq(appId('abcdef.w12'), 'abcdef.w12'); for (const x of ['abcdef.', 'abcdef.a.b', '.w1', 'abc', 'abcdef.w 1']) eq(appId(x), null, x); });

console.log(`\n${pass} passed, ${failed.length} failed`); process.exit(failed.length ? 1 : 0);
