// Generated from src/test/mentions.mts by npm run build. Edit the TypeScript source.
import assert from 'node:assert/strict';
import { findMentions } from '../mentions.js';
const bots = ['Ann', 'Anna', 'Ann Lee', 'Sam West', 'Sam East', '李 明', 'C++'].map((name, id) => ({ id, name }));
const names = (text, sender) => findMentions(text, bots, sender).map(b => b.name);
assert.deepEqual(names('a@ann.com @annabelle @anna-dev'), []);
assert.deepEqual(names('(@ANNA), @Anna and @Ann Lee!'), ['Anna', 'Ann Lee']);
assert.deepEqual(names('@Ann Lee', 2), []);
assert.deepEqual(names('@Ann, @Sam'), ['Ann']);
assert.deepEqual(names('@Sam West and @Sam East'), ['Sam West', 'Sam East']);
assert.deepEqual(names('@李，@C++!'), ['李 明', 'C++']);
console.log('Mention routing passed');
