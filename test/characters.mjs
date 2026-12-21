// Generated from src/test/characters.mts by npm run build. Edit the TypeScript source.
import assert from 'node:assert/strict';
import { characters, critter, outfit, lookShape, LOOK_PARTS } from '../public/characters.js';
assert.equal(lookShape(outfit({ shape: 'cap/specs' })), 'cap/specs/cloud/smile/none');
assert.equal(lookShape(outfit({ shape: 'none/none/box/wink/scarf' })), 'none/none/box/wink/scarf');
assert.equal(lookShape(outfit({ shape: 'unknown' })), 'none/none/cloud/smile/none');
assert.equal(Object.keys(characters).length, 15);
const sprites = new Set();
for (const [body, [, color, face]] of Object.entries(characters)) {
    const base = { body, face, hat: 'none', glasses: 'none', extra: 'none' };
    sprites.add(critter('#c7e3ff', { ...base, face: 'smile' }));
    assert.ok(critter(color, base).includes(color));
    for (const [part, choices] of LOOK_PARTS) {
        if (part === 'body')
            continue;
        for (const choice of choices) {
            const look = { ...base, [part]: choice };
            assert.deepEqual(outfit({ shape: lookShape(look) }), look);
            const svg = critter(color, look);
            assert.doesNotMatch(svg, /undefined|NaN/);
            assert.equal(svg.match(/<g[ >]/g)?.length, svg.match(/<\/g>/g)?.length);
            if (choice !== base[part])
                assert.notEqual(svg, critter(color, base));
        }
    }
}
assert.equal(sprites.size, 15);
console.log('Character rendering and saved looks passed');
