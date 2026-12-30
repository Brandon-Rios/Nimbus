// Generated from src/public/unreal.ts by npm run build. Edit the TypeScript source.
// The Unreal link on the Assets page: Get from Unreal, Send to Unreal, and setting the link up (server: unreal.js).
import { closestHtml } from './dom.js';
import { api, esc, ICON, modal, toast } from './app.js';
const say = (e) => toast(e?.message || 'That didn’t work', { type: 'bad' }), post = (p, body = {}) => api('/api/studio/unreal' + p, { method: 'POST', body });
// Follows the work in the background, also when the window is closed, and says how it ended.
async function follow(show) {
    for (;;) {
        const s = await api('/api/studio/unreal?state=1').catch(() => null);
        if (s) {
            show(s);
            if (!s.running) {
                if (s.said)
                    toast(s.said, { type: 'ok' });
                if (s.failed.length)
                    say(new Error(s.failed.length === 1 ? s.failed[0] : `${s.failed.length} didn’t work. ${s.failed[0]}`));
                return s;
            }
        }
        await new Promise((r) => setTimeout(r, 1000));
    }
}
export async function sendUnreal(id, button) {
    const was = button.textContent;
    button.disabled = true;
    button.textContent = 'Looking for Unreal…';
    try {
        const u = await api('/api/studio/unreal');
        if (!u.linked)
            return getUnreal();
        await post('/send', { id });
        await follow((s) => { button.textContent = s.note ? s.note + '…' : 'Sending…'; });
    }
    catch (e) {
        say(e);
    }
    finally {
        button.disabled = false;
        button.textContent = was;
    }
}
const TYPES = { StaticMesh: 'Static mesh', SkeletalMesh: 'Skeletal mesh', Texture2D: 'Texture', Material: 'Material', MaterialInstanceConstant: 'Material instance' };
export async function getUnreal() {
    const el = modal(`<div class="modal-head"><h2>Unreal</h2><button class="icon-btn" data-close aria-label="Close">${ICON.close}</button></div><div data-ue><p class="st-dim">Looking for Unreal on your PC…</p></div>`, { wide: true }), box = el.querySelector('[data-ue]'), on = new Set();
    let typing, mine = 0, u = null;
    const look = async () => { box.innerHTML = '<p class="st-dim">Looking for Unreal on your PC…</p>'; try {
        u = await api('/api/studio/unreal');
    }
    catch (e) {
        box.innerHTML = `<p class="st-note">${esc(e.message)}</p><button class="btn" data-u="look">Try again</button>`;
        return;
    } if (u.linked)
        list();
    else
        setup(); };
    const setup = (did = false) => {
        box.innerHTML = did ? `<p><b>The link is installed.</b> Restart Unreal and open your project. Or, if it’s open now, type this in its <b>Output Log</b>, with the box beside it set to <b>Python</b>:</p><div class="sto-cmd"><code>import nimbus_unreal</code></div><p class="st-dim">Nothing happens? In Unreal, turn on <b>Python Editor Script Plugin</b> and <b>glTF Exporter</b> under <b>Edit → Plugins</b>, then restart it.</p><button class="btn primary" data-u="look">Check again</button>`
            : `<p>Unreal isn’t answering on <b>${esc(u.pc)}</b>.</p><p><b>Already set up?</b> Open your project in Unreal, then press Check again.</p><p><b>First time?</b> Nimbus adds one small file to <code>Documents\\UnrealEngine\\Python</code>. Unreal loads it with any project. Your PC asks you first and shows what it does.</p><p class="st-dim">The link can list your assets, add new ones under <code>/Game/Nimbus</code> and export copies. It can’t change, replace or delete what you have.</p><div class="row"><button class="btn" data-u="look">Check again</button><button class="btn primary" data-u="setup">Set up the link</button></div>`;
    };
    const list = () => { box.innerHTML = `<p class="st-dim">Linked to <b>${esc(u.project)}</b>, Unreal ${esc(u.engine)}. What you choose is copied to Assets. If you get the same one again, it becomes a new version.</p>${u.old ? '<p class="st-note">A newer link is available. <button class="st-link" data-u="setup">Update it</button></p>' : ''}${u.export ? '' : '<p class="st-note">To get models and materials, turn on the <b>glTF Exporter</b> plugin in Unreal under <b>Edit → Plugins</b>, then restart it. Textures work now.</p>'}<div class="lib-tools"><label class="as-search">${ICON.search}<input type="search" data-uq placeholder="Search names and folders" aria-label="Search Unreal assets"></label></div><div class="st-list ue-list" data-ul><p class="st-dim">Loading…</p></div><div class="row"><span class="st-dim" data-un></span><button class="btn primary" data-u="get" disabled>Get them</button></div>`; load(true); };
    const count = () => { const b = box.querySelector('[data-u=get]'); if (b) {
        b.disabled = !on.size || on.size > 100;
        b.textContent = on.size > 100 ? 'At most 100 at once' : on.size ? `Get ${on.size}` : 'Get them';
    } };
    const load = async (first = false) => {
        const n = ++mine, ul = box.querySelector('[data-ul]');
        try {
            const d = await api('/api/studio/unreal/list?' + new URLSearchParams({ q: box.querySelector('[data-uq]').value }));
            if (n !== mine || !ul.isConnected)
                return;
            if (first)
                for (const x of d.items)
                    if (x.chosen)
                        on.add(x.path);
            ul.innerHTML = d.items.map((x) => `<label class="st-line"><input type="checkbox" value="${esc(x.path)}"${on.has(x.path) ? ' checked' : ''}><span><b>${esc(x.path.split('/').pop())}</b><small>${esc(`${TYPES[x.type] || x.type} · ${x.path.replace(/^\/Game\//, '').replace(/\/?[^/]*$/, '') || 'Content'}${x.chosen ? ' · selected in Unreal' : ''}`)}</small></span></label>`).join('') || '<p class="st-dim">Nothing matches.</p>';
            box.querySelector('[data-un]').textContent = d.total > d.items.length ? `The first ${d.items.length} of ${d.total}. Search to narrow it down.` : '';
            count();
        }
        catch (e) {
            if (n === mine && ul.isConnected)
                ul.innerHTML = `<p class="st-note">${esc(e.message)}</p>`;
        }
    };
    box.oninput = (e) => { if (e.target.matches('[data-uq]')) {
        clearTimeout(typing);
        typing = setTimeout(load, 300);
    } };
    box.onchange = (e) => { const t = e.target; if (t.type === 'checkbox') {
        if (t.checked)
            on.add(t.value);
        else
            on.delete(t.value);
        count();
    } };
    box.onclick = async (e) => {
        const b = closestHtml(e.target, '[data-u]');
        if (!b || b.disabled)
            return;
        if (b.dataset.u === 'look')
            return look();
        if (b.dataset.u === 'setup') {
            b.disabled = true;
            b.textContent = 'Answer the question on your PC…';
            try {
                await post('/setup');
                setup(true);
            }
            catch (x) {
                say(x);
                b.disabled = false;
                b.textContent = 'Set up the link';
            }
            return;
        }
        b.disabled = true;
        try {
            await post('/get', { paths: [...on] });
            await follow((s) => { b.textContent = s.running ? `${s.done} of ${s.total}${s.note ? ` · ${s.note}` : ''}` : 'Done'; });
            on.clear();
            box.querySelectorAll('[data-ul] input').forEach((x) => { x.checked = false; });
        }
        catch (x) {
            say(x);
        }
        count();
    };
    look();
}
