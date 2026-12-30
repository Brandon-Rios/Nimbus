// Generated from src/public/features.ts by npm run build. Edit the TypeScript source.
let X;
export function initFeatures(ctx) { X = ctx; }
export const feat = (id) => X?.S.data?.features?.[id] !== false;
// Where each feature shows up: data-act buttons, Settings panes (also opened with data-ex-open), slash commands, and
// anything else by selector. Something new in a feature only needs a word here.
const PARTS = {
    missions: { css: '[data-tab="Missions"], [data-tab="New mission"]' },
    tasks: { act: 'home-tasks', css: '[data-tab="Shared tasks"], #home-goals' },
    projects: { act: 'nav-projects new-shared-project th-move pr-edit pr-thread', slash: '/project', css: '#ws-projects, [data-new-project], [data-proj-menu]' },
    code: { act: 'nav-code new-code-project code-pane', css: '[data-code-mode]' },
    files: { act: 'drive files', css: '[data-dvview]' },
    docs: { act: 'docs', set: 'docs', css: '[data-dvview="documents"], [data-postmortem]' },
    images: { act: 'images' },
    assets: { act: 'assets' },
    assetstorage: { set: 'assetstorage' },
    studio: { act: 'studio' },
    pc: { set: 'pc' },
    computers: { act: 'computer', set: 'computers', css: '[data-computer], label:has(#f-computer)' },
    connectors: { act: 'market cc-plugins plugins', set: 'connectors', slash: '/plugins /api-tools' },
    memory: { act: 'about-you', set: 'dream skills you facts', css: '#home-learn' },
    widgets: { act: 'widgets' },
    routines: { act: 'routines later', slash: '/routines /later', css: '[data-nav-bot][data-tool="routines"], .ws-routines, #home-routines, [data-af="rt"], [data-af-sec="rt"]' },
    playbooks: { set: 'playbooks handoffs', css: '[data-save-pb]' },
    voice: { act: 'voice voice-mode dictate', set: 'dictation', css: '[data-speak], .field:has(> .voice-pick)' },
    infra: { set: 'journal watchdog', css: '#home-outage' },
};
const words = (s = '') => s.split(' ').filter(Boolean);
const owner = new Map(); // 'act:images' -> images
const HIDE = {};
for (const [id, p] of Object.entries(PARTS)) {
    for (const a of words(p.act))
        owner.set('act:' + a, id);
    for (const s of words(p.set))
        owner.set('set:' + s, id);
    for (const s of words(p.slash))
        owner.set('slash:' + s, id);
    HIDE[id] = [...words(p.act).map((a) => `[data-act="${a}"]`), ...words(p.set).flatMap((s) => [`[data-set="${s}"]`, `[data-ex-open="${s}"]`]), p.css].filter(Boolean).join(', ');
}
// For lists built in code: palette items ('images', 'set:backups'), Settings panes and slash commands.
const allowed = (key) => { const id = owner.get(key); return !id || feat(id); };
export const actOn = (act) => allowed(act.startsWith('set:') ? act : 'act:' + act);
export const slashOn = (cmd) => allowed('slash:' + cmd);
let sheet = null, last = '';
// After every state refresh: one style rule hides everything that belongs to a switched-off feature.
export function applyFeatures() {
    const off = Object.keys(PARTS).filter((id) => !feat(id)), css = off.map((id) => HIDE[id]);
    if (!feat('routines') && !feat('playbooks'))
        css.push('[data-act="nav-automations"], #ws-automations');
    // A Settings group with nothing left in it goes too.
    const sets = off.flatMap((id) => words(PARTS[id].set)).map((s) => `[data-set="${s}"]`);
    if (sets.length)
        css.push(`.set-group:not(:has(button:not(${sets.join(', ')})))`);
    const text = css.map((x) => x + ' { display: none !important; }').join('\n'); // a rule each: a browser that can't read one still gets the rest
    if (text === last)
        return false;
    if (!sheet) {
        sheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
    sheet.replaceSync(text);
    last = text;
    return true;
}
// Shortcuts and old links press the same buttons, so stop those too, and say why.
const MARKS = '[data-act], [data-ex-open], [data-set], [data-nav-bot], [data-save-pb], [data-speak]';
document.addEventListener('click', (e) => {
    const t = e.target?.closest?.(MARKS);
    if (!t || !last)
        return;
    const id = Object.keys(PARTS).find((x) => !feat(x) && t.matches(HIDE[x]));
    if (!id)
        return;
    e.preventDefault();
    e.stopImmediatePropagation();
    offToast(id);
}, true);
export function offToast(id) {
    api('/api/features').then((d) => { list = d.features; }).catch(() => { }).then(() => X.toast(`${name(id)} is switched off`, { type: 'info', action: 'Features', onAction: () => X.openSettings('features') }));
}
// ---------- Settings → Features ----------
const api = (path, opts) => X.api(path, opts);
let list = [];
const name = (id) => list.find((f) => f.id === id)?.name || 'This feature';
const names = (ids) => { const n = ids.map(name); return n.length < 2 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n.at(-1); };
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
export async function featuresPage() {
    const { esc } = X;
    const el = X.modal(`<h3>Features</h3>
    <p class="muted">Turn off what you don’t use. It leaves the menus, search and Settings, bots stop using it, and its background work stops. Nothing is deleted: turn it back on and everything is there again. This applies to everyone and every device on this Nimbus server.</p>
    <div class="ft-body"></div>`);
    const box = el.querySelector('.ft-body');
    let d;
    const waiting = (id) => {
        const w = d.waiting;
        return id === 'missions' && w.missions ? count(w.missions, 'mission is', 'missions are') + ' waiting.'
            : id === 'studio' && w.studio ? count(w.studio, '3D job is', '3D jobs are') + ' unfinished.'
                : id === 'routines' && w.routines ? count(w.routines, 'message is', 'messages are') + ' waiting to be sent later.' : '';
    };
    const row = (f) => {
        const paused = f.on && !f.active;
        const note = paused ? `Paused until ${names(f.waitsFor)} ${f.waitsFor.length > 1 ? 'are' : 'is'} on.` : !f.on ? [f.off, waiting(f.id)].filter(Boolean).join(' ') : f.needs.length ? `Needs ${names(f.needs)}.` : '';
        return `<div class="ft-row ${f.active ? '' : 'off'}"><label for="ft-${f.id}"><b>${esc(f.name)}</b><span>${esc(f.about)}</span>${note ? `<small>${esc(note)}</small>` : ''}</label>
      <input type="checkbox" role="switch" class="switch" id="ft-${f.id}" data-ft="${f.id}" ${f.on ? 'checked' : ''}></div>`;
    };
    const draw = () => {
        list = d.features;
        box.innerHTML = `${d.held.length ? `<section class="ft-held"><h4>Messages that came due while Routines was off</h4>${d.held.map((m) => `<div class="ft-row"><label><b>${esc(X.threadName(m.thread) || 'Chat')}</b><span>${esc(m.text.slice(0, 160))}</span><small>Was due ${esc(new Date(m.at * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }))}</small></label>
        <span class="ft-btns"><button class="btn small" data-ft-drop="${m.id}">Delete</button><button class="btn small primary" data-ft-send="${m.id}">Send now</button></span></div>`).join('')}</section>` : ''}
      ${[...new Set(list.map((f) => f.group))].map((g) => `<section><h4>${esc(g)}</h4>${list.filter((f) => f.group === g).map(row).join('')}</section>`).join('')}
      <section><h4>Always on</h4><p class="muted">${esc(d.core.join(', '))}.</p></section>`;
    };
    const load = async () => { d = await api('/api/features'); if (box.isConnected)
        draw(); };
    try {
        await load();
    }
    catch (e) {
        box.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
        return;
    }
    box.addEventListener('change', async (e) => {
        const t = e.target.closest('[data-ft]');
        if (!t)
            return;
        const id = t.dataset.ft, on = t.checked, f = list.find((x) => x.id === id);
        const others = list.filter((x) => (on ? f.needsAll : f.affects).includes(x.id) && (on ? !x.on : x.active)).map((x) => x.id);
        const send = (yes) => api('/api/features/' + id, { method: 'PUT', body: { on, yes } });
        t.disabled = true;
        try {
            if (others.length && !await X.askConfirm(on ? `${f.name} needs ${names(others)}. Turn ${others.length > 1 ? 'those' : 'it'} on too?`
                : `${names(others)} ${others.length > 1 ? 'need' : 'needs'} ${f.name}, so ${others.length > 1 ? 'they pause' : 'it pauses'} too. ${others.length > 1 ? 'They come' : 'It comes'} back when you turn ${f.name} on again.`, { ok: on ? 'Turn on' : 'Turn off', danger: false })) {
                t.checked = !on;
                return;
            }
            await send(others.length > 0);
            await X.refreshState();
        }
        catch (err) {
            X.toast(err.message, { type: 'bad' });
        }
        finally {
            t.disabled = false;
            await load().catch(() => { });
            box.querySelector(`[data-ft="${id}"]`)?.focus({ preventScroll: true });
        }
    });
    box.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-ft-send], [data-ft-drop]');
        if (!t)
            return;
        try {
            if (t.dataset.ftSend)
                await api(`/api/extras/scheduled/${t.dataset.ftSend}/send`, { method: 'POST' });
            else
                await api(`/api/extras/scheduled/${t.dataset.ftDrop}`, { method: 'DELETE' });
            await load();
        }
        catch (err) {
            X.toast(err.message, { type: 'bad' });
        }
    });
}
