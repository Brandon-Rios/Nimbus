// Generated from src/test/provider-models.mts by npm run build. Edit the TypeScript source.
// providers.js: reading each plan's model list from its CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCodexModels, parseGeminiModels } from '../providers.js';
test('Codex models: listed ones only, in its own order', () => {
    const out = parseCodexModels(JSON.stringify({ models: [
            { slug: 'b', display_name: 'B', priority: 2, visibility: 'list' },
            { slug: 'hidden', priority: 0, visibility: 'hide' },
            { slug: 'a', display_name: 'A', priority: 1, visibility: 'list', description: 'best' },
        ] }));
    assert.deepEqual(out, [{ id: 'a', name: 'A', description: 'best' }, { id: 'b', name: 'B', description: '' }]);
});
test('Gemini models: resolves names, drops "none" and repeats, adds Auto', () => {
    const src = ['var PRO = "gemini-3.1-pro-preview";', 'var FLASH = "gemini-3.5-flash";', 'var DEF_FLASH = FLASH;', 'var OFF = "none";',
        'var VALID_GEMINI_MODELS = /* @__PURE__ */ new Set([', '  PRO,', '  DEF_FLASH,', '  FLASH,', '  OFF', ']);'].join('\n');
    assert.deepEqual(parseGeminiModels(src).map((m) => m.id), ['auto', 'gemini-3.5-flash', 'gemini-3.1-pro-preview']);
    assert.deepEqual(parseGeminiModels('nothing here'), []);
});
