// Generated from src/public/help.ts by npm run build. Edit the TypeScript source.
// Help: the user guide (docs/guide/*.md, the same files GitHub shows), at #help or #help/<page>.
// renderHelp(main, { api, esc, page }) draws the contents list and the page. Links to other guide pages
// (other.md, other.md#part) stay inside Nimbus; ../../README.md and outside links open in a new tab.
export const HELP_PAGES = [
    ['index', 'Getting started'], ['features', 'Turn features on or off'], ['providers', 'AI accounts'], ['local-models', 'Run a model on your own computer'],
    ['chats', 'Chats and approvals'], ['images', 'Images'], ['files-documents', 'Files and documents'], ['3d-studio', '3D Studio'], ['asset-storage', 'Asset storage'], ['code', 'Nimbus Code'],
    ['missions', 'Mission Control'], ['automations', 'Automations'], ['memory', 'Memory'], ['phone-apps', 'Phone and apps'], ['security', 'Security'],
    ['install', 'Install Nimbus'], ['troubleshooting', 'Troubleshooting'],
];
export const HELP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>';
const slug = (t) => t.toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-');
// A small Markdown renderer for the guide: headings, paragraphs, lists (nested by indent), tables, code blocks,
// and inline code, bold and links.
export function guideHtml(src, esc) {
    const inline = (t) => esc(t)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, href) => {
        const g = href.match(/^([a-z0-9-]+)\.md(?:#([\w-]+))?$/);
        if (g)
            return `<a href="#help/${g[1]}${g[2] ? '/' + g[2] : ''}" data-help="${g[1]}"${g[2] ? ` data-help-at="${g[2]}"` : ''}>${text}</a>`;
        if (/^https?:/.test(href))
            return `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
        return text; // repo-relative files (README) are not served
    });
    const out = [], lines = String(src).replace(/\r/g, '').split('\n');
    let i = 0;
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    while (i < lines.length) {
        const l = lines[i];
        if (!l.trim()) {
            i++;
            continue;
        }
        if (l.startsWith('```')) {
            const body = [];
            i++;
            while (i < lines.length && !lines[i].startsWith('```'))
                body.push(lines[i++]);
            i++;
            out.push(`<pre class="hp-code"><code>${esc(body.join('\n'))}</code></pre>`);
            continue;
        }
        const h = l.match(/^(#{1,3}) (.+)/);
        if (h) {
            const t = inline(h[2]);
            out.push(`<h${h[1].length} id="hp-${slug(h[2])}">${t}</h${h[1].length}>`);
            i++;
            continue;
        }
        if (l.includes('|') && /^\s*\|?\s*:?-+/.test(lines[i + 1] || '')) {
            const head = cells(l);
            i += 2;
            const rows = [];
            while (i < lines.length && lines[i].includes('|'))
                rows.push(cells(lines[i++]));
            out.push(`<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
            continue;
        }
        if (/^\s*([-*]|\d+\.) /.test(l)) {
            // A list, with items indented under items as nested lists and indented text as part of the item.
            const block = [];
            while (i < lines.length && (/^\s*([-*]|\d+\.) /.test(lines[i]) || (/^\s+\S/.test(lines[i])) || (!lines[i].trim() && /^\s+\S/.test(lines[i + 1] || ''))))
                block.push(lines[i++]);
            out.push(list(block, 0));
            continue;
        }
        const para = [];
        while (i < lines.length && lines[i].trim() && !/^(#{1,3} |```|\s*([-*]|\d+\.) )/.test(lines[i]))
            para.push(lines[i++]);
        out.push(`<p>${inline(para.join(' '))}</p>`);
    }
    function list(block, indent) {
        const ordered = /^\s*\d+\./.test(block[0]);
        const items = [];
        for (const raw of block) {
            const m = raw.match(/^(\s*)([-*]|\d+\.) (.*)/);
            if (m && m[1].length <= indent)
                items.push({ text: [m[3]], sub: [] });
            else if (items.length)
                items[items.length - 1].sub.push(raw);
        }
        return `<${ordered ? 'ol' : 'ul'}>${items.map((it) => {
            const subList = it.sub.filter((s) => /^\s*([-*]|\d+\.) /.test(s));
            const subText = it.sub.filter((s) => s.trim() && !/^\s*([-*]|\d+\.) /.test(s)).map((s) => `<p>${inline(s.trim())}</p>`).join('');
            const nextIndent = subList.length ? subList[0].match(/^(\s*)/)[1].length : 0;
            // keep the text that comes after a nested list after it
            return `<li>${inline(it.text.join(' '))}${subList.length ? list(it.sub.filter((s) => /^\s*([-*]|\d+\.) /.test(s) || false), nextIndent) : ''}${subText}</li>`;
        }).join('')}</${ordered ? 'ol' : 'ul'}>`;
    }
    return out.join('');
}
export async function renderHelp(main, { api, esc, page = 'index', at = '' }) {
    if (!HELP_PAGES.some(([p]) => p === page))
        page = 'index';
    const title = HELP_PAGES.find(([p]) => p === page)[1];
    main.innerHTML = `<div class="thread home"><div class="help-page">
    <nav class="help-toc" aria-label="Guide">${HELP_PAGES.map(([p, t]) => `<a href="#help/${p}" data-help="${p}"${p === page ? ' class="on" aria-current="page"' : ''}>${esc(t)}</a>`).join('')}</nav>
    <article class="help-body"><p class="muted">Loading ${esc(title)}…</p></article></div></div>`;
    const body = main.querySelector('.help-body');
    main.querySelector('.help-toc a.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    try {
        const r = await api(`/api/help/${page}`);
        if (!body.isConnected)
            return;
        body.innerHTML = guideHtml(r.text, esc);
        const i = HELP_PAGES.findIndex(([p]) => p === page), next = HELP_PAGES[i + 1];
        if (next)
            body.insertAdjacentHTML('beforeend', `<a class="help-next" href="#help/${next[0]}" data-help="${next[0]}">Next: ${esc(next[1])} →</a>`);
        const target = at && body.querySelector(`#hp-${CSS.escape(at)}`);
        if (target)
            target.scrollIntoView();
        else
            main.querySelector('.thread').scrollTop = 0;
    }
    catch (e) {
        body.innerHTML = `<p class="muted">Couldn’t load this page: ${esc(e.message)}</p>`;
    }
}
