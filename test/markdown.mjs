// Generated from src/test/markdown.mts by npm run build. Edit the TypeScript source.
import { md } from '../public/markdown.js';
let pass = 0;
const failed = [];
const t = (name, cond) => { if (cond) {
    pass++;
    console.log('  ok  ', name);
}
else {
    failed.push(name);
    console.log('  FAIL', name);
} };
console.log('Chat Markdown');
const h1 = md('Here they are:\n\n| Source | Year |\n|---|---:|\n| **Field** study | 2025 |\n| Guide | 2026 |\n\nDone.');
t('a table after a paragraph renders with its header, rows and alignment', h1.startsWith('<p>Here they are:</p><div class="md-table"><table><thead><tr><th>Source</th><th style="text-align:right">Year</th></tr></thead>')
    && h1.includes('<td><strong>Field</strong> study</td>') && (h1.match(/<tr>/g) || []).length === 3 && h1.endsWith('<p>Done.</p>'));
const h2 = md('Intro line\n| a | b | c |\n| :-- | :-: | --: |\n| x \\| y | 2 |\nafter text');
t('text just before and after a table in the same paragraph stays text', h2.startsWith('<p>Intro line</p><div class="md-table">') && h2.endsWith('<p>after text</p>'));
t('short dividers and centered columns', h2.includes('<th style="text-align:center">b</th>'));
t('an escaped pipe stays in its cell; a short row is padded', h2.includes('<td>x | y</td>') && (h2.match(/<td/g) || []).length === 3);
t('no divider: not a table', !md('a | b\nno divider').includes('<table'));
t('a divider with the wrong number of columns: not a table', !md('a | b | c\n---').includes('<table'));
t('a line over a horizontal rule: not a table', !md('title\n---').includes('<table'));
t('HTML in a cell is escaped', md('| a | b |\n|---|---|\n| <img src=x onerror=alert(1)> | 2 |').includes('<td>&lt;img'));
t('a table inside a code block stays code', !md('```\n| a | b |\n|---|---|\n```').includes('<table'));
t('lists are unchanged', md('- one\n- **two**') === '<ul><li>one</li><li><strong>two</strong></li></ul>');
t('paragraphs are unchanged', md('hello\nworld\n\nnext') === '<p>hello<br>world</p><p>next</p>');
console.log(`\n${pass} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
