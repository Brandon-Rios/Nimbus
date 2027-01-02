// Generated from src/test/provider-models.mts by npm run build. Edit the TypeScript source.
// providers.js: reading each plan's model list from its CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCodexModels, parseAgyModels, parseGrokModels } from '../providers.js';
test('Codex models: listed ones only, in its own order', () => {
    const out = parseCodexModels(JSON.stringify({ models: [
            { slug: 'b', display_name: 'B', priority: 2, visibility: 'list' },
            { slug: 'hidden', priority: 0, visibility: 'hide' },
            { slug: 'a', display_name: 'A', priority: 1, visibility: 'list', description: 'best' },
        ] }));
    assert.deepEqual(out, [{ id: 'a', name: 'A', description: 'best' }, { id: 'b', name: 'B', description: '' }]);
});
test('Gemini models: reads agy models output, adds Auto', () => {
    const out = 'Fetching available models...\ngemini-helium-high\tGemini Helium (High)\ngemini-4-hydrogen-low\tGemini Hydrogen (Low)\n';
    assert.deepEqual(parseAgyModels(out).map((m) => m.id), ['auto', 'gemini-helium-high', 'gemini-4-hydrogen-low']);
    assert.equal(parseAgyModels(out)[1].name, 'Gemini Helium (High)');
    assert.deepEqual(parseAgyModels('Error: Please sign in'), []);
});
test('Grok models: listed when signed in; signed out it lists some too, which don’t count', () => {
    const list = '\n\nDefault model: grok-4.6\n\nAvailable models:\n  * grok-4.6 (default)\n  - grok-4.5\n';
    assert.deepEqual(parseGrokModels('You are logged in with grok.com.' + list), { signedIn: true, models: [{ id: 'grok-4.6', name: 'grok-4.6' }, { id: 'grok-4.5', name: 'grok-4.5' }] });
    assert.deepEqual(parseGrokModels('You are not authenticated.' + list), { signedIn: false, models: [] });
    assert.equal(parseGrokModels('').signedIn, false);
});
