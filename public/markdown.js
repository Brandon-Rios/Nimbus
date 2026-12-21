// Generated from src/public/markdown.ts by npm run build. Edit the TypeScript source.
import { esc, highlight, langOf, LANG_NAME } from './hl.js';
export function linkify(h) {
    return h.split(/(<a\b[^>]*>[\s\S]*?<\/a>)/).map((seg, i) => i % 2 ? seg : seg.replace(/(^|[\s(\[>*_]|&quot;|&#39;|&lt;)((?:https?:\/\/|www\.)[^\s<]+)/g, (all, pre, url) => {
        let tail = '';
        for (;;) {
            const m = url.match(/(?:[.,;:!?*_\]]|&quot;|&#39;|&gt;|\)(?![^(]*\())$/);
            if (!m || (m[0] === ')' && (url.match(/\(/g) || []).length >= (url.match(/\)/g) || []).length))
                break;
            tail = m[0] + tail;
            url = url.slice(0, -m[0].length);
        }
        if (!/[\w/)]/.test(url.slice(-1)))
            return all;
        const href = url.startsWith('www.') ? 'https://' + url : url;
        return `${pre}<a href="${href}" target="_blank" rel="noopener">${url}</a>${tail}`;
    })).join('');
}
export function md(src) {
    const blocks = String(src ?? '').split(/```/);
    return blocks.map((part, i) => {
        if (i % 2) {
            const tag = (part.match(/^([\w+#.-]*)\n/) || [, ''])[1] ?? '', code = part.slice(tag.length).replace(/^\n/, '').replace(/\n$/, ''), lang = langOf(tag, code);
            return `<div class="codeblk"><div class="cb-head"><span>${esc(LANG_NAME[lang] || tag || 'Code')}</span>${['sh', 'ps'].includes(lang) ? '<button class="cb-copy cb-run" data-run-code title="Run in this task’s terminal">▷ Run</button>' : ''}<button class="cb-copy" data-copy-code title="Copy code">Copy</button></div><pre><code class="hl no-i18n">${highlight(code, lang)}</code></pre></div>`;
        }
        return part.trim().split(/\n{2,}/).map(mdBlock).join('');
    }).join('');
}
// Inline formatting: code spans, bold, links, @mentions and bare URLs. Used for paragraphs, list items and table cells.
function mdInline(text) {
    const h = esc(text)
        .replace(/`([^`]+)`/g, (a, c) => `<code${/^[~.\w-]*\/[\w./-]+$|^[\w-]+\.(?:js|mjs|ts|py|sh|json|md|css|html|ya?ml|conf|txt|sql|ps1|cs|java|go|rs)$/.test(c) ? ' class="path" data-copy-path title="Click to copy"' : ''}>${c}</code>`)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
        .replace(/(^|\s)@([A-Z][\w]*(?: [A-Z][\w]*)?)/g, '$1<strong class="mention">@$2</strong>');
    return linkify(h);
}
// Markdown tables: a header row, a divider (|---|:---:|), then rows. Text just before or after it in the same
// paragraph stays a paragraph. The table scrolls sideways on its own when it is wider than the chat.
const TABLE_DIV = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const tableCells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
function mdTable(head, divider, rows) {
    const align = tableCells(divider).map((c) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : ''));
    const cols = tableCells(head).length;
    const cell = (tag, c, i) => `<${tag}${align[i] ? ` style="text-align:${align[i]}"` : ''}>${mdInline(c ?? '')}</${tag}>`;
    return `<div class="md-table"><table><thead><tr>${tableCells(head).map((c, i) => cell('th', c, i)).join('')}</tr></thead>`
        + `<tbody>${rows.map((r) => { const cs = tableCells(r); return `<tr>${Array.from({ length: cols }, (_, i) => cell('td', cs[i], i)).join('')}</tr>`; }).join('')}</tbody></table></div>`;
}
function mdBlock(para) {
    const lines = para.split('\n');
    const at = lines.findIndex((l, i) => l.includes('|') && TABLE_DIV.test(lines[i + 1] || '') && tableCells(l).length >= 2 && tableCells(lines[i + 1]).length === tableCells(l).length);
    if (at >= 0) {
        let end = at + 2;
        while (end < lines.length && lines[end].includes('|'))
            end++;
        const before = lines.slice(0, at).join('\n'), after = lines.slice(end).join('\n');
        return (before.trim() ? mdBlock(before) : '') + mdTable(lines[at], lines[at + 1], lines.slice(at + 2, end)) + (after.trim() ? mdBlock(after) : '');
    }
    const h = mdInline(para);
    if (/^\s*[-*] /m.test(para) && para.split('\n').every((l) => /^\s*[-*] /.test(l) || !l.trim())) {
        return '<ul>' + h.split('\n').filter((l) => l.trim()).map((l) => `<li>${l.replace(/^\s*[-*] /, '')}</li>`).join('') + '</ul>';
    }
    return `<p>${h.replace(/\n/g, '<br>')}</p>`;
}
