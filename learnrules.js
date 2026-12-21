// Generated from src/learnrules.ts by npm run build. Edit the TypeScript source.
// Rules for automatic learning (autolearn.js), all local and free: which finished runs are worth a skill draft,
// which user messages may hold a lasting fact about the user, parsing Haiku's answers, merging duplicate facts,
// keeping secrets out, and the compact "About the user" text every bot gets. No database, no Claude here.
import { words } from './skill-match.js';
import { redact } from './redact.js';
export const MANY_STEPS = 8;
// The user telling the bot it got something wrong (the message after a reply). "No problem" and "no rush" don't count.
const CORRECT_START = /^\s*(no|nope|nah|wrong|incorrect|not quite|not that|stop|undo|revert)\b(?!\s+(problem|worries|rush|need|thanks|hurry))/i;
const CORRECT_ANY = /\b(that'?s (wrong|not (right|it|what))|not what i (asked|meant|wanted)|you (should|shouldn'?t) have|why did you|i (said|told you|asked for)|instead( of)?|don'?t do that|do not do that|didn'?t work|still (broken|wrong|failing)|you (broke|missed|forgot))\b/i;
export const isCorrection = (text) => { const t = String(text || '').slice(0, 2000); return CORRECT_START.test(t) || CORRECT_ANY.test(t); };
const calls = (events) => (events || []).filter((e) => e.type === 'tool_call');
const runDone = (events) => (events || []).some((e) => e.type === 'run_end' && e.status === 'done');
// A tool failed and later the same tool worked: the bot found the fix on its own.
export function failedThenFixed(events) {
    const res = (events || []).filter((e) => e.type === 'tool_result');
    return res.some((r, i) => r.error && res.slice(i + 1).some((x) => !x.error && x.tool === r.tool));
}
// Why this run is worth a skill draft, or null: 'many-steps' (8+ tool calls), 'corrected' (the user's message
// corrected the bot and this run then went well), 'fixed' (failed, then fixed). Only finished, successful runs.
export function candidateReason({ events, prompt }) {
    if (!runDone(events))
        return null;
    const n = calls(events).length;
    if (n >= MANY_STEPS)
        return 'many-steps';
    if (n >= 2 && isCorrection(prompt))
        return 'corrected';
    if (n >= 3 && failedThenFixed(events))
        return 'fixed';
    return null;
}
// Skills a run used: the hint Nimbus injected (trajectory 'skill_hint'), the Skill tool, or a /skill-name prompt.
export function skillsUsed(events, prompt = '') {
    const out = new Set();
    for (const e of events || []) {
        if (e.type === 'skill_hint')
            for (const s of e.skills || [])
                out.add(String(s));
        if (e.type === 'tool_call' && e.tool === 'Skill') {
            try {
                const s = JSON.parse(e.input).skill;
                if (s)
                    out.add(String(s));
            }
            catch { }
        }
    }
    const slash = String(prompt).trim().match(/^\/([a-z0-9][a-z0-9-]{1,48})\b/);
    if (slash && !['compact', 'clear'].includes(slash[1]))
        out.add(slash[1]);
    return [...out];
}
// The tool steps in a few lines for Haiku: "Bash: <command>", errors marked. Small on purpose.
export function compressSteps(events, max = 25) {
    const res = new Map((events || []).filter((e) => e.type === 'tool_result').map((e) => [e.id, e]));
    const lines = calls(events).map((c) => `${c.tool}: ${redact(String(c.input || '')).replace(/\s+/g, ' ').slice(0, 160)}${res.get(c.id)?.error ? '  [failed]' : ''}`);
    return lines.length > max ? [...lines.slice(0, max - 5), `… ${lines.length - max + 5} more steps …`, ...lines.slice(-4)] : lines;
}
export const okSkillName = (n) => /^[a-z0-9][a-z0-9-]{1,48}$/.test(n);
// Haiku's answer: NONE, or a SKILL.md (front matter name + description, then the steps). Null when unusable.
export function parseSkill(text) {
    let t = String(text || '').trim().replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/i, '$1').trim();
    if (!t || /^NONE\b/i.test(t))
        return null;
    const fm = t.match(/^---\n([\s\S]*?)\n---\n?/);
    if (!fm)
        return null;
    const name = (fm[1].match(/^name:\s*(.+)$/m)?.[1] || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
    const description = (fm[1].match(/^description:\s*(.+)$/m)?.[1] || '').trim().slice(0, 300);
    const body = t.slice(fm[0].length).trim().slice(0, 8000);
    if (!okSkillName(name) || !description || body.length < 20 || !/^\s*1[.)]/m.test(body))
        return null;
    return { name, description, body };
}
// An existing skill that covers the same ground (same name, or 3+ shared words in name and description).
export function similarSkill(draft, skills) {
    const mine = new Set(words(`${draft.name.replace(/-/g, ' ')} ${draft.description}`));
    let best = null;
    for (const s of skills || []) {
        if (s.name === draft.name)
            return s;
        const hits = words(`${s.name.replace(/-/g, ' ')} ${s.description}`).filter((w) => mine.has(w)).length;
        if (hits >= 3 && (!best || hits > best.hits))
            best = { ...s, hits };
    }
    return best;
}
// ---------- the user model ----------
export const CATEGORIES = ['preference', 'style', 'rule', 'context', 'personal'];
// Messages that may say something lasting about the user. Most messages don't, and they cost nothing.
const FACT_HINT = /\b(i (prefer|like|love|hate|dislike|want|need|always|never|usually|use|run|have|own|work|live|am)|i'm|i'd rather|my (\w+ )?(is|are|server|homelab|setup|wife|kids|job|name|style|favorite)|please (always|never|don'?t)|from now on|in (the )?future|going forward|always|never|don'?t (ever )?|stop (doing|using|adding)|call me|remember (that|this)|keep it|too (long|short|wordy|verbose))\b/i;
export const factPrefilter = (text) => { const t = String(text || ''); return t.length >= 8 && t.length <= 6000 && (FACT_HINT.test(t) || isCorrection(t)); };
// Text that looks like (or talks about) a credential is never stored.
const SECRET_WORDS = /\b(passwords?|passwd|passphrase|tokens?|api[ _-]?keys?|secrets?|private key|ssh key|credentials?|pin code|2fa|otp|recovery code)\b/i;
export function looksSecret(text) {
    const t = String(text || '');
    if (redact(t) !== t || SECRET_WORDS.test(t))
        return true;
    return (t.match(/[A-Za-z0-9+/_=-]{24,}/g) || []).some((w) => /\d/.test(w) && /[a-z]/i.test(w));
}
// Haiku's answer: {"facts":[{"text","category"}]} → clean, short, secret-free facts.
export function parseFacts(text) {
    const m = String(text || '').match(/\{[\s\S]*\}/);
    let d;
    try {
        d = JSON.parse(m[0]);
    }
    catch {
        return [];
    }
    return (Array.isArray(d.facts) ? d.facts : []).slice(0, 5).map((f) => ({
        text: String(f?.text || '').replace(/\s+/g, ' ').trim().slice(0, 200),
        category: CATEGORIES.includes(String(f?.category).toLowerCase()) ? String(f.category).toLowerCase() : 'preference',
    })).filter((f) => f.text.length >= 6 && !looksSecret(f.text));
}
// Same fact in other words? Word overlap (Jaccard) of 0.6 or more, or one contained in the other.
export function sameFact(a, b) {
    if (conflictingFacts(a, b))
        return false;
    const x = new Set(words(a)), y = new Set(words(b));
    if (!x.size || !y.size)
        return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
    const both = [...x].filter((w) => y.has(w)).length;
    return both / (x.size + y.size - both) >= 0.6 || (both === Math.min(x.size, y.size) && both >= 3);
}
// "About the user" for bot prompts: confirmed facts, most used first, within the character cap.
export function aboutUserText(rows, cap = 1500) {
    const sorted = [...(rows || [])].sort((a, b) => (b.hits || 0) - (a.hits || 0) || (b.last_seen || 0) - (a.last_seen || 0));
    let out = '';
    for (const r of sorted) {
        const line = `- ${r.text}\n`;
        if (out.length + line.length > cap)
            break;
        out += line;
    }
    return out.trimEnd();
}
// Conservative English preference pairs. Compare the remaining subject exactly.
export function preferenceKeys(text) {
    const normalized = text.toLowerCase().replace(/[’]/g, "'").replace(/\b(?:do|does)n't\b/g, 'not')
        .replace(/\b(?:the user|i|user|please|do|does|prefer[s]?|want[s]?|like[s]?)\b/g, ' ')
        .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/);
    const keys = [];
    for (const [positive, negative] of [
        ['always with', 'never not without avoid avoids no'], ['short brief concise', 'long detailed verbose'],
        ['dark', 'light'], ['metric', 'imperial'], ['enable enabled', 'disable disabled'],
    ]) {
        const a = positive.split(' '), b = negative.split(' ');
        const subject = normalized.filter(w => !a.includes(w) && !b.includes(w)).join(' ');
        const yes = normalized.some(w => a.includes(w)), no = normalized.some(w => b.includes(w));
        if (subject && !(yes && no) && (yes || no || positive === 'always with'))
            keys.push({ key: positive + ':' + subject, negative: no });
    }
    return keys;
}
export function conflictingFacts(a, b) {
    const other = preferenceKeys(b);
    return preferenceKeys(a).some(x => other.some(y => x.key === y.key && x.negative !== y.negative));
}
