// Generated from src/public/storage.ts by npm run build. Edit the TypeScript source.
// Settings → Asset storage: a short checklist that fits the setup it finds (server: assetsetup.js). Also “Add a folder”.
import { closestHtml } from './dom.js';
import { api, askConfirm, clip, esc, fmtSize, modal, openSettings, timeAgo, toast } from './app.js';
import { desktop, hasDesktop } from './desktop.js';
const P = { box: null, d: null, pc: null, error: null, typed: '', timer: 0, seq: 0 };
const say = (e) => toast(e?.message || 'That didn’t work', { type: 'bad' });
const chip = (t, tone = '') => `<span class="st-chip ${tone}">${esc(t)}</span>`, tick = (ok, t) => `<li class="${ok ? 'ok' : ok === null ? 'skip' : 'fail'}"><span>${ok ? '✓' : ok === null ? '·' : '✗'}</span><div>${t}</div></li>`;
const cmd = (c) => `<div class="sto-cmd"><code>${esc(c)}</code><button class="btn small" data-sto="copy" data-text="${esc(c)}">Copy</button></div>`;
const NAMES = { windows: 'Windows', mac: 'a Mac', proxmox: 'a Proxmox container', docker: 'a Docker container', container: 'a Linux container', linux: 'a Linux server' };
const canMap = () => hasDesktop() && window.NimbusDesktop.settings >= 2;
const local = () => canMap() && P.pc?.local; // Nimbus itself runs on this PC
const gb = (n) => (n >= 1e12 ? `${(n / 1e12).toFixed(1)} TB` : n >= 1e9 ? `${(n / 1e9).toFixed(n < 1e10 ? 1 : 0)} GB` : fmtSize(n));
// How to give Nimbus more room, for the setup it is on.
const MORE = {
    proxmox: ['In Proxmox, select this container and open <b>Resources</b>.', 'Press <b>Add → Mount Point</b>. Choose the storage and size, and type <code>/mnt/assets</code> as the path.', 'Leave <b>Backup</b> off unless you want the files in Proxmox backups too, then press <b>Create</b>.', 'If the container asks for a restart, restart it. Then come back and press <b>Check again</b>.'],
    docker: ['Add a volume for the assets to the container, such as <code>-v /path/on/the/server:/mnt/assets</code>, or the same under <code>volumes:</code> in your compose file.', 'Start the container again, then press <b>Check again</b>.'],
    container: ['On the host, attach a disk or folder to this container at <code>/mnt/assets</code>.', 'Restart the container if it needs it, then press <b>Check again</b>.'],
    linux: ['Connect the disk, then format and mount it at <code>/mnt/assets</code>. Formatting erases the disk, so check which one it is first.', 'Add it to <code>/etc/fstab</code> so it comes back after a restart, then press <b>Check again</b>.'],
    windows: ['Connect the disk and give it a letter in Windows’ <b>Disk Management</b>.', 'Then press <b>Check again</b>.'], mac: ['Connect the disk, then press <b>Check again</b>.'],
};
const NAS = {
    proxmox: 'Connect the NAS to Proxmox itself first: <b>Datacenter → Storage → Add</b> (NFS or SMB). Then add it to this container as a mount point. This kind of container normally can’t connect to a NAS on its own.', docker: 'Mount the NAS on the server that runs Docker, then add that folder to the container as a volume.', container: 'Mount the NAS on the host, then attach that folder to this container.',
    linux: 'Mount the NAS on this server, with an <code>/etc/fstab</code> line so it comes back after a restart. It then shows up in the list.', windows: 'Nimbus runs as a Windows service, which can’t see drive letters you mapped. Type the full address, such as <code>\\\\nas\\assets</code>. The NAS must let this PC in.', mac: 'Connect to it in Finder, then type its path under <code>/Volumes</code>.'
};
export function renderStorage() {
    const el = modal(`<h3 class="pane-title">Asset storage</h3><div class="sto" data-storage><p class="st-dim">Looking at your setup…</p></div>`);
    clearTimeout(P.timer);
    Object.assign(P, { box: el.querySelector('[data-storage]'), d: null, error: null, typed: '' });
    P.box.onclick = click;
    P.box.onchange = change;
    P.box.oninput = (e) => { const t = e.target; if (t.name === 'dir')
        P.typed = t.value; };
    P.box.onsubmit = (e) => { e.preventDefault(); const t = e.target; if (t.dataset.form === 'dir')
        choose(t.dir.value); if (t.dataset.form === 'pc')
        pcHome(t); };
    look();
}
const gone = () => !P.box?.isConnected;
async function look() {
    clearTimeout(P.timer);
    const mine = ++P.seq;
    try {
        const [d, pc] = await Promise.all([api('/api/studio/store'), canMap() ? desktop('drive').catch(() => null) : null]);
        if (gone() || mine !== P.seq)
            return;
        P.d = d;
        P.pc = pc;
        draw();
    }
    catch (e) {
        if (!gone() && !P.d)
            P.box.innerHTML = `<p class="st-note">Couldn’t look at your setup. ${esc(e.message)}</p><button class="btn small" data-sto="look">Try again</button>`;
    }
    if (!gone() && mine === P.seq)
        P.timer = setTimeout(look, P.d?.scan.running || P.d?.moving.running ? 1500 : 12_000);
}
export function storageChanged() { if (!gone() && P.d) {
    clearTimeout(P.timer);
    P.timer = setTimeout(look, 400);
} }
// Only what changed is redrawn, and never a part you're typing in.
function part(name, html) { let x = P.box.querySelector(`[data-part="${name}"]`); if (!x) {
    x = document.createElement('section');
    x.dataset.part = name;
    x.className = 'sto-part';
    P.box.append(x);
} if (x.was === html || (x.contains(document.activeElement) && document.activeElement.matches('input:not([type=checkbox]), select')))
    return; const title = (d) => d.firstElementChild?.textContent, open = new Set([...x.querySelectorAll('details')].filter((d) => d.open).map(title)); x.innerHTML = html; x.was = html; x.querySelectorAll('details').forEach((d) => { if (open.has(title(d)))
    d.open = true; }); x.hidden = !html; }
function draw() {
    const d = P.d, w = d.where, here = local() ? 'this PC' : NAMES[w];
    if (!P.box.querySelector('[data-part]'))
        P.box.innerHTML = '';
    part('intro', `<p class="st-dim">Keep your 3D models, textures, videos and sounds in one normal folder. Nimbus tags them, and any program can open them. Nimbus is running ${/container/i.test(here) ? 'in' : 'on'} ${esc(here)}.</p>`);
    // 1. where
    const err = P.error, picker = `<form class="sto-pick" data-form="dir"><label class="field">Folder<input name="dir" value="${esc(P.typed || d.dir || (d.disks[0]?.best ? join(d.disks[0].path) : d.suggest))}" placeholder="${w === 'windows' ? 'D:\\Assets' : '/mnt/assets'}" spellcheck="false" autocapitalize="off"></label>${local() ? '<button type="button" class="btn" data-sto="browse">Browse…</button>' : ''}<button class="btn primary">Use this folder</button></form>
    ${err ? `<div class="st-note"><p>${esc(err.message)}</p>${err.data?.command ? `<p>Run this once on the server${w === 'proxmox' ? ' (in Proxmox, select the container and open <b>Console</b>)' : ''}. It creates the folder and lets Nimbus use it:</p>${cmd(err.data.command)}<p class="st-dim">Then press <b>Use this folder</b> again.</p>` : ''}${err.data?.fresh ? '<button class="btn small" data-sto="fresh">Start a new library there</button>' : ''}</div>` : ''}`;
    const list = `<div class="st-list">${d.disks.map((x) => `<button class="st-line" data-sto="disk" data-path="${esc(x.path)}"><span><b>${esc(x.path)} ${x.best ? chip('Recommended', 'ok') : x.main ? chip('Nimbus’s own disk') : ''}${x.network ? chip('Network') : ''}</b><small>${gb(x.free)} free of ${gb(x.total)}</small></span></button>`).join('')}</div>`;
    const help = `<details${!d.dir && !d.disks.some((x) => !x.main) ? ' open' : ''}><summary>Add another disk</summary><ol>${(MORE[w] || MORE.linux).map((s) => `<li>${s}</li>`).join('')}</ol></details><details><summary>Use a NAS</summary><p>${NAS[w] || NAS.linux}</p></details><button class="btn small" data-sto="look">Check again</button> `;
    if (!d.dir)
        part('where', `<h3>1. Where should assets live?</h3>${list}${picker}${help}`);
    else {
        const low = d.online && (d.free < 10e9 || d.free < d.total * 0.05);
        part('where', `<h3>1. Where assets live ${d.online ? chip('Working', 'ok') : chip('Not connected', 'bad')}</h3><ul class="st-checks">${tick(d.online, d.online ? `Nimbus can use <code>${esc(d.dir)}</code>` : `${esc(d.why || 'The folder can’t be reached')}: <code>${esc(d.dir)}</code>. New assets aren’t saved until it’s back.`)}
      ${d.online ? tick(!low, `${gb(d.free)} free of ${gb(d.total)}${low ? '. That’s nearly full.' : ''}`) + (d.onMain ? `<li class="warn"><span>!</span><div>It’s on the same disk as Nimbus. If assets fill that disk, Nimbus can stop working.</div></li>` : tick(true, 'It has its own disk')) : ''}</ul>
      <details${err ? ' open' : ''}><summary>Move or change the folder</summary><p>To move your library, copy the whole folder to the new place first, including the hidden <code>.nimbus</code> folder. Then choose the new place here.</p>${d.disks.length > 1 ? list : ''}${picker}${help}<button class="btn small" data-sto="leave">Stop using an asset folder</button></details>`);
    }
    // 2. library
    const s = d.scan, bits = [s.missing && `${s.missing} missing`, s.copies && `${s.copies} duplicate${s.copies === 1 ? '' : 's'} left out`, s.busy && `${s.busy} still being copied`, s.ignored && `${s.ignored} other file${s.ignored === 1 ? '' : 's'} ignored`].filter(Boolean).join(' · ');
    part('library', d.dir ? `<h3>2. Your library</h3><div class="st-list"><div class="st-line"><span><b>${s.running ? `${esc(s.note || 'Scanning')}…` : s.error ? 'The last scan didn’t finish' : s.at ? `Scanned ${esc(timeAgo(s.at / 1000))}` : 'Not scanned yet'}</b><small>${s.running && s.total ? `${s.done} of ${s.total} files` : esc([s.error || bits, s.error ? '' : s.live ? 'Changes in the folder show up here within seconds.' : 'New files are added and tagged by themselves, about every 30 seconds.'].filter(Boolean).join(' · '))}</small></span><button class="btn small" data-sto="scan" ${s.running || !d.online ? 'disabled' : ''}>Scan now</button></div>
    <div class="st-line"><span><b>Add a folder from this computer</b><small>Copies it into the library. Your originals stay as they are.</small></span><button class="btn small" data-sto="add" ${d.online ? '' : 'disabled'}>Add a folder</button></div>
    ${d.older?.files || d.moving.running || d.moving.error ? `<div class="st-line"><span><b>${d.moving.running ? `Moving ${d.moving.done} of ${d.moving.total}…` : `${d.older.files} older asset file${d.older.files === 1 ? '' : 's'} (${gb(d.older.bytes)})`}</b><small>${esc(d.moving.error || 'Still on Nimbus’s own disk. Moving them here also makes nightly backups smaller.')}</small></span><button class="btn small" data-sto="move" ${d.moving.running || !d.online || !d.older.files ? 'disabled' : ''}>Move them here</button></div>` : ''}
    ${d.bin ? `<div class="st-line"><span><b>Recycle bin (${gb(d.bin)})</b><small>Files deleted for good in Nimbus or in the shared drive. They stay here until you empty it.</small></span><button class="btn small danger" data-sto="bin">Empty it</button></div>` : ''}</div>` : '');
    const x = d.shots, inst = x.installing;
    part('shots', `<h3>Pictures of models</h3><p class="st-dim">Nimbus photographs every 3D model in a small studio, with its textures, light and shadow. It uses Blender’s own renderer on ${here.startsWith('this') ? 'this PC' : 'the server'}, at low priority.</p><div class="st-list"><div class="st-line"><span><b>${inst.running ? `${esc(inst.note)}…` : !x.installed ? 'The renderer isn’t installed yet' : !x.on ? 'Off' : x.left ? `${x.made} of ${x.total} models have a picture` : `All ${x.total} models are done`}</b><small>${esc(inst.running ? 'You can leave this page.' : inst.error || x.trouble || (!x.installed ? 'A download of about 400 MB, 1.1 GB once installed.' : [x.on && x.left && x.minutes > 1 && `about ${x.minutes > 90 ? `${Math.round(x.minutes / 60)} hours` : `${x.minutes} minutes`} to go`, x.on && x.left && 'What you’re looking at goes first', x.failed && `${x.failed} couldn’t be rendered`].filter(Boolean).join(' · ')))}</small></span>${inst.running ? '' : !x.installed || x.trouble ? `<button class="btn small primary" data-sto="shots-install">Install</button>` : `${x.failed ? '<button class="btn small" data-sto="shots-retry">Try those again</button>' : ''}<button class="btn small" data-sto="shots-${x.on ? 'off' : 'on'}">${x.on ? 'Turn off' : 'Turn on'}</button>`}</div></div>`);
    part('pcs', d.pcs?.length ? `<h3>Blender on your PC</h3><p class="st-dim">Finished work from Blender is saved in this folder on the PC, sorted into Models, Materials and Textures and named like SM_OakBarrel. Nimbus keeps a copy, so you can see it anywhere. Leave it empty to save only in Nimbus.</p>${d.pcs.map((p) => `<form class="sto-pick" data-form="pc" data-pc="${p.id}"><label class="field">Folder on ${esc(p.name)}<input name="home" value="${esc(p.home)}" placeholder="E:\\Assets" spellcheck="false" autocapitalize="off"></label><button class="btn">Save</button></form>`).join('')}` : '');
    // 3. sharing
    const solo = local() && P.pc?.solo;
    let share = '';
    if (d.dir && !solo) {
        share = `<h3>3. Other computers ${!d.need ? chip('Not needed') : d.share.set && d.share.up ? chip('Shared', 'ok') : chip('Not shared yet', 'warn')}</h3><label class="st-check"><input type="checkbox" data-sto-need ${d.need ? 'checked' : ''}> <span>I want to open this folder from other computers</span></label>`;
        if (d.need && !(d.share.set && d.share.up))
            share += w === 'windows' ? (local() ? '<p>Windows shares the folder with your own Windows account. It asks for administrator approval.</p><button class="btn small primary" data-sto="winshare">Share this folder</button>' : '<p>Open this page in the Nimbus app on the server PC and press <b>Share this folder</b>. Or share the folder in File Explorer under the name <b>Assets</b>.</p>')
                : w === 'docker' ? '<p>Share the folder from the server that runs Docker, or from your NAS, under the name <b>Assets</b>. A container shouldn’t do this itself.</p>' : w === 'mac' ? '<p>Turn on <b>System Settings → General → Sharing → File Sharing</b> and add the folder.</p>'
                    : `<p>Run this once on the server${w === 'proxmox' ? ' (in Proxmox, select the container and open <b>Console</b>)' : ''}. It sets up Windows file sharing for this folder only, reachable from your home network or VPN, and asks you to choose a password. Nimbus never sees it.</p>${cmd(d.commands.share)}<details><summary>Also add a login that can only read</summary>${cmd(d.commands.readonly)}</details>${d.share.set ? '<p class="st-note">The folder is set up for sharing, but file sharing isn’t answering. Run the command again.</p>' : ''}`;
        if (d.need && d.share.set && d.share.up && w !== 'windows' && w !== 'mac')
            share += `<details><summary>Stop sharing</summary>${cmd(d.commands.stop)}</details>`;
    }
    part('share', share);
    // 4. this computer
    part('connect', d.dir && !solo && d.need ? connect(d) : '');
    part('backup', d.dir ? `<h3>Backup ${d.backedUp ? chip('You have one', 'ok') : chip('Not backed up', 'warn')}</h3><p class="st-dim">Nimbus’s nightly backup leaves this folder out, because it keeps 14 full copies. Back it up another way, to another disk or computer.</p><label class="st-check"><input type="checkbox" data-sto-backup ${d.backedUp ? 'checked' : ''}> <span>I have my own backup of this folder</span></label>` : '');
}
const join = (disk) => (/^[A-Z]:\\$/i.test(disk) ? disk + 'Assets' : /assets?$/i.test(disk) ? disk : disk.replace(/\/$/, '') + '/assets');
const names = (d) => [...new Set([/^(localhost|127\.|\[?::1)/.test(location.hostname) ? '' : location.hostname, ...d.addresses, d.host].filter(Boolean))];
function connect(d) {
    const host = names(d)[0], win = `\\\\${host}\\${d.share.name}`, smb = `smb://${host}/${d.share.name}`, user = d.where === 'windows' ? 'your Windows account on the server PC (its password, not a PIN)' : '<code>nimbus-files</code>', os = /Mac|iPhone|iPad/.test(navigator.platform) ? 'mac' : /Win/.test(navigator.platform) ? 'win' : 'linux';
    const steps = { win: `In File Explorer, right-click <b>This PC</b>, choose <b>Map network drive</b>, and use this address:${cmd(win)}`, mac: `In Finder, press <b>⌘K</b> and use this address:${cmd(smb)}`, linux: `In your file manager, choose <b>Connect to server</b> or <b>Other locations</b>, and use this address:${cmd(smb)}` }, label = { win: 'Windows', mac: 'Mac', linux: 'Linux' };
    const m = P.pc?.mapped?.[0], other = names(d).slice(1);
    const app = canMap() && !P.pc?.local ? (m ? `<ul class="st-checks">${tick(m.ok, m.ok ? `Connected as drive <b>${esc(m.letter)}:</b>` : `Drive <b>${esc(m.letter)}:</b> is set up, but it can’t be opened right now`)}</ul><div class="st-row"><button class="btn small" data-sto="open" data-letter="${esc(m.letter)}">Open</button><button class="btn small" data-sto="unmap" data-letter="${esc(m.letter)}">Disconnect</button></div>`
        : P.pc ? `<div class="st-row sto-map"><label>Drive letter <select data-letter>${P.pc.letters.map((l) => `<option${l === (P.pc.letters.includes('N') ? 'N' : P.pc.letters.at(-1)) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label><button class="btn small primary" data-sto="map" ${d.share.set || d.where === 'windows' || d.where === 'docker' ? '' : 'disabled'}>Connect drive</button></div><p class="st-dim">Windows asks for the login: ${user}${d.where === 'windows' ? '' : ' and the password you chose'}.</p>` : '') : '';
    return `<h3>4. Connect this computer</h3>${app || steps[os]}<p class="st-dim">${app ? '' : `Sign in as ${user}. `}A web page can’t ${app ? 'do this for other computers' : 'connect a drive by itself or check that it worked'}. The Nimbus app for Windows can.</p>
    <details><summary>Other computers</summary>${Object.keys(steps).filter((k) => app || k !== os).map((k) => `<p><b>${label[k]}.</b> ${steps[k]}</p>`).join('')}${other.length ? `<p class="st-dim">If that name doesn’t work, try ${other.map((x) => `<code>${esc(x)}</code>`).join(' or ')} instead.</p>` : ''}</details>`;
}
async function post(path, body = {}) { const d = await api('/api/studio/store' + path, { method: 'POST', body }); if (d?.where) {
    P.d = d;
    if (!gone())
        draw();
} return d; }
async function choose(dir, fresh = false) {
    P.typed = dir;
    P.error = null;
    document.activeElement?.blur?.();
    try {
        await post('', { dir, fresh });
        P.typed = '';
        toast('Assets are kept there from now on', { type: 'ok' });
        look();
    }
    catch (e) {
        P.error = { message: e.message, data: e.data || {} };
        if (!gone())
            draw();
    }
}
async function pcHome(f) { try {
    document.activeElement?.blur?.();
    const d = await post('/pc', { pc: Number(f.dataset.pc), dir: f.home.value }), at = d.pcs.find((p) => String(p.id) === f.dataset.pc)?.home;
    toast(at ? `Blender work is saved in ${at} from now on` : 'Blender work is saved only in Nimbus', { type: 'ok' });
    look();
}
catch (x) {
    say(x);
} }
async function click(e) {
    const b = closestHtml(e.target, '[data-sto]');
    if (!b || b.disabled)
        return;
    try {
        switch (b.dataset.sto) {
            case 'look': return look();
            case 'copy':
                toast(await clip(b.dataset.text) ? 'Copied' : 'Couldn’t copy. Select the text instead.');
                return;
            case 'disk': {
                P.typed = join(b.dataset.path);
                const i = b.closest('.sto-part').querySelector('[name=dir]');
                i.value = P.typed;
                i.focus();
                return;
            }
            case 'browse': {
                const r = await desktop('asset-folder');
                if (r?.path)
                    choose(r.path);
                return;
            }
            case 'fresh': return choose(P.typed || P.box.querySelector('[name=dir]').value, true);
            case 'leave':
                if (await askConfirm('Stop using this folder? Its files stay where they are, but Nimbus can’t open them until you choose the folder again. New assets go on Nimbus’s own disk.', { ok: 'Stop using it' }))
                    await post('/leave');
                return reopen();
            case 'scan':
                await post('/scan');
                return look();
            case 'add': return addFolder();
            case 'shots-install':
            case 'shots-retry':
            case 'shots-on':
            case 'shots-off': {
                const k = b.dataset.sto.slice(6);
                await api('/api/studio/shots/setup', { method: 'POST', body: k === 'on' || k === 'off' ? { on: k === 'on' } : { [k]: true } });
                return look();
            }
            case 'move':
                await post('/move');
                return look();
            case 'bin':
                if (await askConfirm('Delete everything in the asset folder’s recycle bin? This can’t be undone.', { ok: 'Empty it' }))
                    await post('/empty-bin');
                return reopen();
            case 'winshare':
                await desktop('asset-share', { path: P.d.dir });
                return look();
            case 'map':
                await desktop('drive-connect', { letter: P.box.querySelector('select[data-letter]').value, name: P.d.share.name });
                return look();
            case 'open':
                await desktop('drive-open', { letter: b.dataset.letter });
                return;
            case 'unmap':
                await desktop('drive-disconnect', { letter: b.dataset.letter });
                return look();
        }
    }
    catch (x) {
        say(x);
        look();
    }
}
const reopen = () => { if (gone())
    openSettings('assetstorage');
else
    look(); }; // the question may have replaced this page
async function change(e) { const t = e.target; try {
    if (t.matches('[data-sto-need]'))
        await post('', { need: t.checked });
    if (t.matches('[data-sto-backup]'))
        await post('', { backedUp: t.checked });
}
catch (x) {
    t.checked = !t.checked;
    say(x);
} }
// ---------- a whole folder from this computer ----------
let sending = null;
export async function addFolder() {
    if (sending)
        return toast('A folder is already being added');
    const d = await api('/api/studio/store').catch((e) => { say(e); return null; });
    if (!d)
        return;
    if (!d.dir) {
        toast('Choose where assets live first');
        return openSettings('assetstorage');
    }
    if (!d.online)
        return say(new Error(d.why || 'The asset disk isn’t connected'));
    const i = document.createElement('input');
    i.type = 'file';
    i.webkitdirectory = true;
    i.multiple = true;
    i.onchange = () => { if (i.files?.length)
        send([...i.files]); };
    i.click();
}
async function send(files) {
    const path = (f) => f.webkitRelativePath || f.name, bar = document.createElement('div');
    bar.className = 'sto-send';
    bar.setAttribute('role', 'status');
    document.body.append(bar);
    const stop = new AbortController();
    sending = stop;
    let sent = 0, count = 0;
    const failed = [];
    const leave = (e) => e.preventDefault();
    addEventListener('beforeunload', leave);
    const show = (t, pct = 0) => { bar.innerHTML = `<div><b>Adding ${esc(path(files[0]).split('/')[0])}</b><small>${esc(t)}</small></div><progress max="1" value="${pct}"></progress><button class="btn small">Stop</button>`; bar.lastElementChild.onclick = () => stop.abort(); };
    try {
        show('Checking what’s already there…');
        const plan = await api('/api/studio/store/plan', { method: 'POST', body: { files: files.map((f) => ({ path: path(f), size: f.size, time: f.lastModified })) } }), list = plan.send.map((n) => files[n]);
        let next = 0;
        const worker = async () => {
            while (next < list.length && !stop.signal.aborted) {
                const f = list[next++];
                show(`${count} of ${list.length} files · ${gb(sent)} of ${gb(plan.bytes)}`, plan.bytes ? sent / plan.bytes : 0);
                try {
                    const r = await fetch('/api/studio/store/file?' + new URLSearchParams({ path: path(f), time: String(f.lastModified) }), { method: 'POST', headers: { 'x-nimbus-upload': '1' }, body: f, signal: stop.signal });
                    if (!r.ok) {
                        const x = await r.json().catch(() => ({}));
                        if ([503, 507].includes(r.status)) {
                            stop.abort();
                            throw new Error(x.error);
                        }
                        throw new Error(x.error || 'Upload failed');
                    }
                }
                catch (e) {
                    if (e.name !== 'AbortError')
                        failed.push(`${f.name}: ${e.message}`);
                }
                count++;
                sent += f.size;
            }
        };
        await Promise.all([worker(), worker(), worker(), worker()]);
        const done = count - failed.length;
        if (done || plan.have)
            await api('/api/studio/store/scan', { method: 'POST', body: {} });
        if (failed.length)
            say(new Error(`${failed.length} file${failed.length === 1 ? '' : 's'} didn’t arrive. ${failed[0]}. Add the folder again to continue.`));
        else if (stop.signal.aborted)
            toast('Stopped. Add the folder again to continue.');
        else
            toast(`${done} file${done === 1 ? '' : 's'} added${plan.have ? `, ${plan.have} already there` : ''}${plan.skipped ? `, ${plan.skipped} skipped because they aren’t assets` : ''}`, { type: 'ok' });
    }
    catch (e) {
        say(e);
    }
    finally {
        bar.remove();
        sending = null;
        removeEventListener('beforeunload', leave);
    }
}
