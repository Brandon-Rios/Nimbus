// Generated from src/planusage.ts by npm run build. Edit the TypeScript source.
// Claude plan usage: the same numbers as Claude Code's /usage (% of the 5-hour and weekly limits used),
// from Anthropic's OAuth usage endpoint with the login Claude Code keeps in ~/.claude/.credentials.json.
// The endpoint isn't a documented API, so callers treat failures as "unknown".
import { isCloudModel, localKey } from './localhost.js';
import { getSetting, localOnly, setSetting } from './db.js';
import { claudeToken } from './claudeauth.js';
import { hasUsageLogin, usageLogin } from './usagelogin.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
let planCache = null; // { at, data }
// A pasted token (`claude setup-token`) may run bots but not read the usage endpoint. Claude also reports the plan's
// limits in the headers of every model reply, so claudeproxy.js hands those over here: no extra calls.
const SEEN = [['5h', '5-hour limit'], ['7d', 'Weekly limit'], ['7d_opus', 'Weekly Opus'], ['7d_sonnet', 'Weekly Sonnet']];
const readSeen = () => { try {
    return JSON.parse(getSetting('plan_seen') || '{}');
}
catch {
    return {};
} };
export function notePlanHeaders(headers) {
    const now = Math.floor(Date.now() / 1000), seen = readSeen();
    let found = false;
    for (const [key, label] of SEEN) {
        const raw = headers[`anthropic-ratelimit-unified-${key}-utilization`], used = Number(raw);
        if (raw == null || raw === '' || !Number.isFinite(used))
            continue;
        seen[label] = { used: used * 100, resets: Number(headers[`anthropic-ratelimit-unified-${key}-reset`]) || 0, at: now };
        found = true;
    }
    if (found)
        setSetting('plan_seen', JSON.stringify(seen));
}
function seenUsage() {
    const now = Date.now() / 1000, since = Number(getSetting('claude_token_at')) || 0, seen = readSeen();
    const rows = SEEN.map(([, label]) => ({ label, ...seen[label] })).filter((w) => w.at && w.at >= since); // older numbers belong to the previous account
    if (!rows.length)
        return { ok: false, error: 'No usage numbers yet; they arrive with the next bot reply' };
    // A window whose reset time has passed starts again from zero.
    return { ok: true, plan: '', asOf: Math.max(...rows.map((w) => w.at)), windows: rows.map((w) => w.resets && w.resets <= now
            ? { label: w.label, used: 0, resets: null } : { label: w.label, used: w.used, resets: w.resets ? new Date(w.resets * 1000).toISOString() : null }) };
}
async function fetchUsage(cred) {
    const r = await fetch('https://api.anthropic.com/api/oauth/usage', {
        headers: { authorization: `Bearer ${cred.accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', 'user-agent': 'claude-code/2 (nimbus)' },
        signal: AbortSignal.timeout(8000)
    });
    if (!r.ok)
        throw new Error(`Usage check failed (${r.status})`);
    const u = await r.json();
    const win = (w, label) => (w && typeof w.utilization === 'number' ? { label, used: w.utilization, resets: w.resets_at } : null);
    return { ok: true, plan: cred.subscriptionType || '', asOf: Math.floor(Date.now() / 1000), windows: [win(u.five_hour, '5-hour limit'), win(u.seven_day, 'Weekly limit'),
            win(u.seven_day_opus, 'Weekly Opus'), win(u.seven_day_sonnet, 'Weekly Sonnet')].filter(Boolean),
        // For Settings → Usage: whether paid usage credits are on, and which Claude apps used this week's share.
        credits: typeof u.extra_usage?.is_enabled === 'boolean' ? u.extra_usage.is_enabled : null,
        breakdown: (u.seven_day_breakdown?.rows || []).filter((r) => r.percent_of_limit > 0).map((r) => ({ name: String(r.display_name), used: Number(r.percent_of_limit) })) };
}
// Live numbers from the usage-only sign-in (usagelogin.js). When a check fails: the newest numbers known, with their age.
let live = null, liveNext = 0, liveBusy = null, liveError = '';
export const forgetLiveUsage = () => { live = null; liveNext = 0; liveError = ''; };
async function liveUsage() {
    if (Date.now() >= liveNext) {
        liveBusy ||= (async () => {
            try {
                const cred = await usageLogin();
                if (!cred)
                    throw new Error('Not signed in for live usage');
                live = await fetchUsage(cred);
                liveError = '';
                liveNext = Date.now() + 50_000;
            }
            catch (e) {
                liveError = e.message;
                liveNext = Date.now() + 5 * 60_000;
            } // ease off, e.g. when Anthropic limits checks
        })().finally(() => { liveBusy = null; });
        await liveBusy;
    }
    if (live && !liveError)
        return live;
    const seen = seenUsage();
    const best = live && (!seen.ok || live.asOf >= seen.asOf) ? live : seen;
    return best.ok ? { ...best, note: liveError } : { ok: false, error: liveError };
}
export async function getPlanUsage() {
    if (localOnly())
        return { ok: false, error: 'Local models only is on' };
    if (hasUsageLogin())
        return liveUsage();
    if (claudeToken())
        return seenUsage(); // the token wins over the server's own login, as in claudeauth.js
    if (planCache && Date.now() - planCache.at < 60_000)
        return planCache.data;
    let data;
    try {
        const home = process.env.HOME || os.homedir();
        const cred = JSON.parse(fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8')).claudeAiOauth || {};
        if (!cred.accessToken)
            throw new Error('Claude Code isn’t logged in with a Claude plan');
        if (cred.expiresAt && cred.expiresAt < Date.now())
            throw new Error('Claude login token expired; it refreshes on the next bot run');
        data = await fetchUsage(cred);
    }
    catch (e) {
        data = { ok: false, error: e.message };
    }
    planCache = { at: Date.now(), data };
    return data;
}
// Models the Claude login can use (the same OAuth token works with /v1/models), for the bot model picker.
const modelCaches = new Map(); // token (or '') -> { at, data }
// With a local model host set (Settings → Claude account), the picker lists that host's models instead (e.g. PolyStrata).
async function localModels(url) {
    try {
        const r = await fetch(`${url}/v1/models?limit=100`, { headers: { 'x-api-key': localKey(), authorization: `Bearer ${localKey()}`, 'anthropic-version': '2023-06-01' }, signal: AbortSignal.timeout(8000) });
        if (!r.ok)
            throw new Error(`Local model list failed (${r.status})`);
        const u = await r.json();
        return { ok: true, models: (u.data || []).filter((m) => !localOnly() || !isCloudModel(m.id)).map((m) => ({ id: m.id, name: m.display_name || m.id })) };
    }
    catch (e) {
        return { ok: false, error: e.message, models: [] };
    }
}
export async function getModels(token = null, localUrl = '') {
    if (localUrl)
        return localModels(localUrl);
    if (localOnly())
        return { ok: false, error: 'Local models only is on', models: [] };
    const key = token || '';
    const hit = modelCaches.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000)
        return hit.data;
    let data;
    try {
        const home = process.env.HOME || os.homedir();
        const accessToken = token || JSON.parse(fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8')).claudeAiOauth?.accessToken;
        if (!accessToken)
            throw new Error('Claude Code isn’t logged in with a Claude plan');
        const r = await fetch('https://api.anthropic.com/v1/models?limit=100', {
            headers: { authorization: `Bearer ${accessToken}`, 'anthropic-beta': 'oauth-2025-04-20', 'anthropic-version': '2023-06-01', 'user-agent': 'claude-code/2 (nimbus)' },
            signal: AbortSignal.timeout(8000)
        });
        if (!r.ok)
            throw new Error(`Model list failed (${r.status})`);
        const u = await r.json();
        data = { ok: true, models: (u.data || []).map((m) => ({ id: m.id, name: m.display_name || m.id })) };
    }
    catch (e) {
        data = { ok: false, error: e.message, models: [] };
    }
    if (data.ok)
        modelCaches.set(key, { at: Date.now(), data });
    return data;
}
