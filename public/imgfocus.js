// Generated from src/public/imgfocus.ts by npm run build. Edit the TypeScript source.
import { closestHtml } from './dom.js';
// Image focus: click an image in a chat and it opens centred, with tools to mark it up (pen, box, arrow,
// numbered notes) and a box to ask for changes. "Send edit" sends the chat a message with the original image
// and, when there are marks, a marked copy (the image with the marks drawn on, at full size), so the bot knows
// exactly where. "New version" asks for a fresh take on the same image. The bot's reply arrives in the chat.
let X = {};
export function initImgFocus(ctx) { X = ctx; }
const COLORS = ['#ff3b30', '#ffcc00', '#2f80ff', '#34c759'];
const sv = (d) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const I = {
    pen: sv('<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="m14 6 3 3"/>'),
    box: sv('<rect x="4" y="6" width="16" height="12" rx="1.5"/>'),
    arrow: sv('<path d="M5 19 19 5M10 5h9v9"/>'),
    note: sv('<path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z"/><path d="M11 9h2v4"/>'),
    undo: sv('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    clear: sv('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
    close: sv('<path d="M6 6l12 12M18 6 6 18"/>'),
    redo: sv('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>'),
    send: sv('<path d="M5 12h14M13 6l6 6-6 6"/>'),
};
// f: the file as a message holds it ({ id, name, type, prompt? }); thread: the chat it is in.
export function openImageFocus(f, thread) {
    document.querySelector('.imf')?.remove();
    const url = `/api/files/${f.id}/${encodeURIComponent(f.name)}`;
    const st = { tool: 'box', color: COLORS[0], shapes: [], draft: null, busy: false };
    const box = document.createElement('div');
    box.className = 'imf';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', `Image: ${f.name}`);
    box.innerHTML = `<div class="imf-top"><span class="imf-name">${X.esc(f.name)}</span>
      <div class="imf-tools" role="toolbar" aria-label="Mark up the image">
        ${[['pen', 'Draw'], ['box', 'Box'], ['arrow', 'Arrow'], ['note', 'Numbered note']].map(([k, n]) => `<button class="icon-btn" data-imf-tool="${k}" title="${n}" aria-label="${n}">${I[k]}</button>`).join('')}
        <span class="imf-sep"></span>
        ${COLORS.map((c) => `<button class="imf-color" data-imf-color="${c}" style="--c:${c}" title="Colour" aria-label="Colour ${c}"></button>`).join('')}
        <span class="imf-sep"></span>
        <button class="icon-btn" data-imf-undo title="Undo (Ctrl+Z)" aria-label="Undo">${I.undo}</button>
        <button class="icon-btn" data-imf-clear title="Clear all marks" aria-label="Clear all marks">${I.clear}</button></div>
      <a class="icon-btn" href="${url}?download=1" download="${X.esc(f.name)}" title="Download" aria-label="Download">${sv('<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>')}</a>
      <button class="icon-btn" data-imf-close title="Close (Esc)" aria-label="Close">${I.close}</button></div>
    <div class="imf-stage"><div class="imf-frame"><img src="${url}" alt="${X.esc(f.prompt || f.name)}" draggable="false"><canvas></canvas><div class="imf-pins"></div></div></div>
    <div class="imf-notes" hidden></div>
    <form class="imf-ask">
      <textarea rows="1" maxlength="4000" placeholder="Describe what to change. Mark the image above to point at places." aria-label="What to change"></textarea>
      <button type="button" class="btn small" data-imf-redo title="Same idea, a fresh take">${I.redo} New version</button>
      <button type="submit" class="btn primary small" data-imf-send>${I.send} Send edit</button>
    </form>`;
    document.body.append(box);
    const prevFocus = document.activeElement;
    const img = box.querySelector('img'), cv = box.querySelector('canvas'), ctx = cv.getContext('2d');
    const pins = box.querySelector('.imf-pins'), notes = box.querySelector('.imf-notes'), ta = box.querySelector('textarea');
    // Shapes are kept in image fractions (0–1), so they redraw at any size and at full resolution on send.
    const fit = () => { const r = img.getBoundingClientRect(); cv.width = Math.round(r.width * devicePixelRatio); cv.height = Math.round(r.height * devicePixelRatio); cv.style.width = r.width + 'px'; cv.style.height = r.height + 'px'; draw(); };
    // clear: for the screen overlay; the marked copy draws onto the image itself.
    function paint(g, W, H, shapes, scale, clear = true) {
        if (clear)
            g.clearRect(0, 0, W, H);
        g.lineCap = 'round';
        g.lineJoin = 'round';
        let n = 0;
        for (const s of shapes) {
            g.strokeStyle = s.color;
            g.fillStyle = s.color;
            g.lineWidth = Math.max(3, 4 * scale);
            if (s.type === 'pen') {
                g.beginPath();
                s.pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H)));
                g.stroke();
            }
            else if (s.type === 'box') {
                g.strokeRect(Math.min(s.x1, s.x2) * W, Math.min(s.y1, s.y2) * H, Math.abs(s.x2 - s.x1) * W, Math.abs(s.y2 - s.y1) * H);
            }
            else if (s.type === 'arrow') {
                const [ax, ay, bx, by] = [s.x1 * W, s.y1 * H, s.x2 * W, s.y2 * H], a = Math.atan2(by - ay, bx - ax), h = Math.max(14, 18 * scale);
                g.beginPath();
                g.moveTo(ax, ay);
                g.lineTo(bx, by);
                g.stroke();
                g.beginPath();
                g.moveTo(bx, by);
                g.lineTo(bx - h * Math.cos(a - 0.45), by - h * Math.sin(a - 0.45));
                g.lineTo(bx - h * Math.cos(a + 0.45), by - h * Math.sin(a + 0.45));
                g.closePath();
                g.fill();
            }
            else if (s.type === 'note') {
                n++;
                const r = Math.max(13, 16 * scale), x = s.x * W, y = s.y * H;
                g.beginPath();
                g.arc(x, y, r, 0, Math.PI * 2);
                g.fill();
                g.lineWidth = Math.max(2, 2.5 * scale);
                g.strokeStyle = '#fff';
                g.stroke();
                g.fillStyle = s.color === '#ffcc00' ? '#000' : '#fff';
                g.font = `700 ${Math.round(r * 1.15)}px system-ui, sans-serif`;
                g.textAlign = 'center';
                g.textBaseline = 'middle';
                g.fillText(String(n), x, y + 1);
            }
        }
    }
    function draw() {
        paint(ctx, cv.width, cv.height, st.draft ? [...st.shapes, st.draft] : st.shapes, devicePixelRatio);
        // Note texts: a field under the image for each numbered note.
        const ns = st.shapes.filter((s) => s.type === 'note');
        notes.hidden = !ns.length;
        if (notes.children.length !== ns.length) {
            notes.innerHTML = ns.map((s, i) => `<label style="--c:${s.color}"><b>${i + 1}</b><input maxlength="300" placeholder="What should change here?" value="${X.esc(s.text || '')}" data-imf-note="${i}"></label>`).join('');
        }
        pins.innerHTML = '';
        const has = st.shapes.length > 0;
        box.querySelector('[data-imf-undo]').disabled = !has;
        box.querySelector('[data-imf-clear]').disabled = !has;
    }
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
    cv.addEventListener('pointerdown', (e) => {
        if (st.busy)
            return;
        e.preventDefault();
        cv.setPointerCapture(e.pointerId);
        const [x, y] = pos(e);
        if (st.tool === 'note') {
            st.shapes.push({ type: 'note', x, y, color: st.color, text: '' });
            draw();
            setTimeout(() => notes.querySelector(`[data-imf-note="${st.shapes.filter((s) => s.type === 'note').length - 1}"]`)?.focus(), 0);
            return;
        }
        st.draft = st.tool === 'pen' ? { type: 'pen', pts: [[x, y]], color: st.color } : { type: st.tool, x1: x, y1: y, x2: x, y2: y, color: st.color };
    });
    cv.addEventListener('pointermove', (e) => {
        if (!st.draft)
            return;
        const [x, y] = pos(e);
        if (st.draft.type === 'pen')
            st.draft.pts.push([x, y]);
        else
            Object.assign(st.draft, { x2: x, y2: y });
        draw();
    });
    const end = () => {
        if (!st.draft)
            return;
        const d = st.draft;
        st.draft = null;
        const big = d.type === 'pen' ? d.pts.length > 2 : Math.hypot(d.x2 - d.x1, d.y2 - d.y1) > 0.01;
        if (big)
            st.shapes.push(d);
        draw();
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    notes.addEventListener('input', (e) => { const i = e.target.dataset.imfNote; if (i != null)
        st.shapes.filter((s) => s.type === 'note')[i].text = e.target.value; });
    function setTool(t) { st.tool = t; box.querySelectorAll('[data-imf-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.imfTool === t))); cv.dataset.tool = t; }
    function setColor(c) { st.color = c; box.querySelectorAll('[data-imf-color]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.imfColor === c))); }
    setTool('box');
    setColor(COLORS[0]);
    // The marked copy: the image at full size with the marks drawn on it, uploaded like a pasted image.
    async function markedCopy() {
        const W = img.naturalWidth, H = img.naturalHeight, c = document.createElement('canvas');
        c.width = W;
        c.height = H;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, W, H);
        paint(g, W, H, st.shapes, Math.max(W, H) / 700, false);
        const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
        const name = f.name.replace(/\.[^.]+$/, '') + '-marked.png';
        const res = await fetch(`/api/uploads/raw?name=${encodeURIComponent(name)}&type=image%2Fpng`, { method: 'POST', headers: { 'x-nimbus-upload': '1' }, body: blob });
        const data = await res.json().catch(() => ({}));
        if (!res.ok)
            throw new Error(data.error || 'Couldn’t upload the marked copy');
        return data.id;
    }
    async function send(kind) {
        if (st.busy)
            return;
        const ask = ta.value.trim(), marks = st.shapes.length;
        if (kind === 'edit' && !ask && !marks) {
            ta.focus();
            return X.toast('Describe the change, or mark the image');
        }
        st.busy = true;
        box.classList.add('busy');
        try {
            const files = [f.id];
            const lines = [];
            if (kind === 'redo') {
                lines.push(`Make a new version of this image (${f.name}): the same idea, a fresh take.${ask ? ` ${ask}` : ''}`);
                if (f.prompt)
                    lines.push(`It was made from this description: ${f.prompt}`);
            }
            else {
                lines.push(`Edit this image (${f.name})${ask ? `: ${ask}` : '.'}`);
                if (marks) {
                    files.push(await markedCopy());
                    const counts = ['box', 'arrow', 'pen'].map((t) => [t, st.shapes.filter((s) => s.type === t).length]).filter(([, n]) => n);
                    lines.push(`I marked it up in the attached ${f.name.replace(/\.[^.]+$/, '')}-marked.png${counts.length ? ` (${counts.map(([t, n]) => `${n} ${t === 'pen' ? 'drawn mark' : t}${Number(n) > 1 ? (t === 'box' ? 'es' : 's') : ''}`).join(', ')})` : ''}: the marks show where to change it. Don’t draw the marks into the new image.`);
                    st.shapes.filter((s) => s.type === 'note').forEach((s, i) => lines.push(`${i + 1}. ${s.text?.trim() || '(see the mark)'}`));
                }
                lines.push('Keep everything else the same.');
                if (f.prompt)
                    lines.push(`(Its original description: ${f.prompt})`);
            }
            await X.api(`/api/threads/${encodeURIComponent(thread)}/messages`, { method: 'POST', body: { text: lines.join('\n'), files } });
            X.toast(kind === 'redo' ? 'Asked for a new version' : 'Sent your edit');
            close();
        }
        catch (err) {
            X.toast(err.message);
            st.busy = false;
            box.classList.remove('busy');
        }
    }
    function close() { box.remove(); removeEventListener('keydown', onKey, true); removeEventListener('resize', fit); prevFocus?.focus?.(); }
    function onKey(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (st.draft) {
                st.draft = null;
                draw();
            }
            else
                close();
        }
        else if ((e.ctrlKey || e.metaKey) && e.key === 'z' && document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') {
            e.preventDefault();
            st.shapes.pop();
            notes.innerHTML = '';
            draw();
        }
        else if (e.key === 'Enter' && !e.shiftKey && document.activeElement === ta) {
            e.preventDefault();
            send('edit');
        }
    }
    box.addEventListener('click', (e) => {
        const el = closestHtml(e.target, 'button');
        if (!el) {
            if (e.target.classList.contains('imf-stage'))
                close();
            return;
        }
        if (el.dataset.imfTool)
            setTool(el.dataset.imfTool);
        else if (el.dataset.imfColor)
            setColor(el.dataset.imfColor);
        else if ('imfUndo' in el.dataset) {
            st.shapes.pop();
            notes.innerHTML = '';
            draw();
        }
        else if ('imfClear' in el.dataset) {
            st.shapes = [];
            notes.innerHTML = '';
            draw();
        }
        else if ('imfClose' in el.dataset)
            close();
        else if ('imfRedo' in el.dataset)
            send('redo');
    });
    box.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); send('edit'); });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; });
    addEventListener('keydown', onKey, true);
    addEventListener('resize', fit);
    if (img.complete && img.naturalWidth)
        fit();
    else
        img.onload = fit;
    ta.focus();
}
