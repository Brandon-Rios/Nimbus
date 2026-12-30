// Generated from src/test/steps.mts by npm run build. Edit the TypeScript source.
// How a run's steps read in the chat (public/steps.js): chapters, merged repeats, names for 3D tools.
// Run: node test/steps.mjs   (part of npm test; no browser, no server)
import { chaptersOf, rowsOf, sayTitle, studioLabel, tally, resultOf } from '../public/steps.js';
import { studioStep } from '../studioapps.js';
import { createStreamReader } from '../stream.js';
let pass = 0;
const failed = [];
const t = (name, fn) => { try {
    fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    failed.push(name);
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const U = 'mcp__unreal__call_tool', PY = { toolset_name: 'editor_toolset.toolsets.python_scripting.PythonScriptingTools', tool_name: 'execute_python', arguments: { script: { language: 'Python', content: 'import unreal\nprint(1)' } } };
const py = (state = 'done', say) => ({ tool: U, text: '', state, act: 'execute_python', ...(say ? { say } : {}) });
console.log('Steps');
t('a title is the plan, not the finding before it', () => eq(sayTitle('The bug is still there. Next, a **read-only** look at the bones.'), 'A read-only look at the bones'));
t('I’ll and Now are dropped', () => eq(sayTitle("Clean from all sides. Now I'll measure the same bones."), 'Measure the same bones'));
t('one word names nothing', () => eq(sayTitle('Let me look.'), ''));
t('long titles are cut at a word', () => { const s = sayTitle('I will ' + 'rebuild the lamp '.repeat(12)); if (s.length > 90 || !s.endsWith('…'))
    throw new Error(s); });
t('what the bot said starts a chapter; repeats share a row', () => {
    const steps = [py('done', 'Let me check the scene.'), py(), py(), { ...py(), act: 'CaptureEditorImage' }, py('running', 'Now I’ll fix the hands.')], ch = chaptersOf(steps);
    eq(ch.map((c) => [c.title, c.steps.length, c.state]), [['Check the scene', 4, 'done'], ['Fix the hands', 1, 'running']]);
    eq(rowsOf(ch[0], steps, (s) => studioLabel(s)).map((r) => [r.label, r.n]), [['Ran a script in Unreal', 3], ['Took a picture of Unreal', 1]]);
});
t('a failure that later worked is a retry; one that didn’t is a problem', () => {
    eq(tally(chaptersOf([py('error'), py()])), { retried: 1, problems: 0 });
    eq(tally(chaptersOf([py(), py('error')])), { retried: 0, problems: 1 });
    eq(chaptersOf([py(), py('error')])[0].state, 'problem');
});
t('waiting for approval and rejected steps keep their own row', () => { const s = [py(), py('rejected'), py(), py('waiting')], c = chaptersOf(s)[0]; eq(c.state, 'waiting'); eq(rowsOf(c, s, () => 'x').map((r) => [r.state, r.n]), [['done', 2], ['rejected', 1], ['waiting', 1]]); });
t('quiet runs group by kind, and no step is lost', () => { const s = [...Array(5).fill({ tool: 'Read', text: '', state: 'done' }), ...Array(6).fill(py())], c = chaptersOf(s); eq(c.map((x) => x.title), ['Looked things up', 'Worked in Unreal Engine']); eq(c.reduce((n, x) => n + x.steps.length, 0), 11); });
t('runs saved before this still get a name', () => eq(studioLabel({ tool: U, state: 'done', text: `${U}({"toolset_name":"EditorToolset.EditorAppToolset","tool_name":"CaptureEditorImage"})` }), 'Took a picture of Unreal'));
t('the tool behind call_tool, with its script', () => eq(studioStep(U, PY), { act: 'execute_python', args: 'import unreal\nprint(1)' }));
t('the result is the last picture with its other angles, not the ones before a change', () => {
    const shot = (n) => ({ ...py(), act: 'CaptureEditorImage', shot: { id: n, name: n } }), cam = { ...py(), act: 'SetCameraTransform' };
    eq(resultOf([shot('a'), py(), shot('b'), cam, shot('c')]), { shots: [4, 2], total: 3, after: 0 });
    eq(resultOf([shot('a'), py(), cam, py('error')]), { shots: [0], total: 1, after: 1 });
    eq(resultOf([py(), { tool: 'Read', state: 'done' }]), null);
});
t('Blender’s own tools', () => eq([studioStep('mcp__blender__execute_blender_code', { code: 'import bpy\nx=1' })?.act, studioStep('Bash', {})], ['execute_blender_code', null]));
t('the stream keeps the words, but not a helper’s', () => {
    const trace = { steps: [] }, r = createStreamReader(trace), say = (text, parent) => r.feed(JSON.stringify({ type: 'assistant', parent_tool_use_id: parent, message: { content: [{ type: 'text', text }] } }) + '\n'), use = (id) => r.feed(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Read', input: {} }] } }) + '\n');
    say('Checking the scene first.');
    use('a');
    use('b');
    say('helper talk', 'a');
    use('c');
    r.feed(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'b', is_error: true, content: 'No such file' }] } }) + '\n');
    eq(trace.steps.map((s) => [s.say ?? null, s.err ?? null]), [['Checking the scene first.', null], [null, 'No such file'], [null, null]]);
});
console.log(`\n${pass} passed, ${failed.length} failed${failed.length ? ': ' + failed.join(', ') : ''}`);
process.exit(failed.length ? 1 : 0);
