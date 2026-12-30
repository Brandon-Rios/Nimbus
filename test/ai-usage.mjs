// Generated from src/test/ai-usage.mts by npm run build. Edit the TypeScript source.
// ChatGPT and Google plan usage (aiusage.js), from recorded answers and stand-in tools. No network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-aiusage-'));
process.env.NIMBUS_DATA = path.join(tmp, 'data');
const LIMITS = { rateLimits: { primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: 1798277102 }, secondary: { usedPercent: 16, windowDurationMins: 10080, resetsAt: 1798863902 }, planType: 'plus' } };
const codex = path.join(tmp, 'codex');
process.env.CODEX_BIN = codex;
process.env.GEMINI_BIN = path.join(tmp, 'missing');
fs.writeFileSync(codex, `#!${process.execPath}
let b = ''; process.stdin.on('data', (d) => { b += d; if (b.includes('rateLimits/read')) console.log('noise\\n' + JSON.stringify({ id: 1, result: {} }) + '\\n' + JSON.stringify({ id: 2, result: ${JSON.stringify(LIMITS)} })); });
`, { mode: 0o755 });
const { parseCodexLimits, parseAgyUsage, getAiUsage } = await import('../aiusage.js');
let pass = 0, bad = 0;
const t = async (name, fn) => { try {
    await fn();
    pass++;
    console.log('  ok  ', name);
}
catch (e) {
    bad++;
    console.log('  FAIL', name, '-', e.message);
} };
const eq = (a, b) => { if (a !== b)
    throw new Error(`expected ${b}, got ${a}`); };
console.log('ChatGPT and Google usage');
await t('Codex limits: both windows, named by length', () => {
    const u = parseCodexLimits(LIMITS);
    eq(u.windows.map((w) => `${w.label}=${w.used}`).join(), '5-hour limit=100,Weekly limit=16');
    eq(u.plan, 'plus');
    eq(u.windows[0].resets, new Date(1798277102000).toISOString());
});
await t('Google limits: what is left becomes what is used', () => {
    const u = parseAgyUsage({ command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.25, reset_time: '2026-12-28T03:18:11Z' }] }] } } });
    eq(u.windows[0].label, 'Weekly limit');
    eq(u.windows[0].used, 75);
});
await t('answers without limits are reported, not shown as empty', () => { eq(parseCodexLimits({}).ok, false); eq(parseAgyUsage({}).ok, false); });
await t('one tool missing does not hide the other', async () => {
    const u = await getAiUsage();
    eq(u.openai.windows[0].used, 100);
    eq(u.gemini.ok, false);
    eq(u.gemini.error, 'Not installed on the server');
});
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${pass} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
