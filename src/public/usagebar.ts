// The usage strip along the bottom of every screen: how much of the Claude plan is left, and when it resets.
// It keeps its own space (usagebar.css shortens everything else by --ub), so it never covers content.
export type PlanWindow = { label: string; used: number; resets?: string };
export type PlanUsage = { ok: boolean; plan?: string; windows?: PlanWindow[]; error?: string; note?: string; asOf?: number };
export type UsageBarInfo = { model: string; provider: string; localOnly: boolean };

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const SHORT: Record<string, string> = { '5-hour limit': '5-hour', 'Weekly limit': 'Weekly' };
let good: { at: number; data: PlanUsage } | null = null; // last numbers that worked, kept through a failed check
let shown = '';

export function resetsIn(iso: string) {
  const m = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  if (m < 60) return `${m}m`;
  if (m < 48 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  return new Date(iso).toLocaleDateString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

// Height of the page above the strip; menus use it so they don't open underneath.
export const viewHeight = () => innerHeight - (document.getElementById('usage-bar')?.offsetHeight || 0);

function windowHtml(w: PlanWindow, other = '') {
  const used = Math.min(100, Math.max(0, w.used)), left = 100 - Math.round(used);
  const reset = w.resets ? resetsIn(w.resets) : '', level = used >= 90 ? 'hot' : used >= 70 ? 'warm' : '';
  const own = /^Weekly ./.test(w.label) && w.label !== 'Weekly limit';
  // Another service gets one short entry (its tightest limit); its reset time shows once it runs out.
  return `<span class="ub-win ${level} ${own || other ? 'ub-family' : ''} ${other ? 'ub-other' : ''}" title="${esc(`${other ? other + ', ' : ''}${w.label}: ${Math.round(used)}% used${reset ? `, resets ${/^\d/.test(reset) ? 'in ' : ''}${reset}` : ''}`)}">
    <span class="ub-name">${esc(other || SHORT[w.label] || w.label)}</span>${other ? '' : `<span class="ub-track" aria-hidden="true"><i style="width:${used}%"></i></span>`}
    <span class="ub-used">${Math.round(used)}% used<i> ·</i></span><b>${left}%<span class="ub-left"> left</span></b>${reset && (!other || used >= 90) ? `<span class="ub-reset">resets ${/^\d/.test(reset) ? 'in ' : ''}${esc(reset)}</span>` : ''}</span>`;
}
const NAMES: Record<string, string> = { claude: 'Claude', openai: 'ChatGPT', gemini: 'Gemini', grok: 'Grok' };
const tightest = (ws: PlanWindow[]) => ws.reduce((a, b) => (b.used > a.used ? b : a));

// How old the numbers are, once that matters.
function ageNote(at: number, why: string, failed = false) {
  const age = Math.round((Date.now() - at) / 60000);
  if (age < 10 && !failed) return '';
  const text = age < 60 ? `${Math.max(1, age)}m` : age < 48 * 60 ? `${Math.round(age / 60)}h` : `${Math.round(age / 1440)}d`;
  return `<span class="ub-note" title="${esc(why || 'When these numbers were last read')}">${text} ago</span>`;
}

// p is the newest /api/plan-usage answer, or null before the first one arrives.
export function drawUsageBar(p: PlanUsage | null, info: UsageBarInfo, onOpen: () => void, ai: Record<string, PlanUsage> | null = null) {
  let bar = document.getElementById('usage-bar') as HTMLButtonElement | null;
  if (!bar) {
    bar = document.createElement('button');
    bar.id = 'usage-bar'; bar.type = 'button';
    // Details open in the shared window, so leave a window you already have open (maybe half filled in) alone.
    bar.addEventListener('click', () => { if (!document.querySelector('#modal-root .scrim')) onOpen(); });
    document.body.append(bar);
    document.documentElement.classList.add('has-ub');
  }
  if (p?.ok && good?.data !== p) good = { at: p.asOf ? p.asOf * 1000 : Date.now(), data: p };
  let body: string;
  const lead = ['openai', 'gemini', 'grok'].includes(info.provider) ? info.provider : 'claude'; // the open chat's service comes first
  const others = (['claude', 'openai', 'gemini']).filter((id) => id !== lead).map((id) => {
    const ws = (id === 'claude' ? good?.data : ai?.[id]?.ok ? ai[id] : null)?.windows;
    return ws?.length ? windowHtml(tightest(ws), NAMES[id]) : '';
  }).join('');
  if (info.localOnly) body = '<span class="ub-note">Local models only: no plan limits</span>';
  else if (lead === 'grok') body = '<span class="ub-note" title="Grok’s command-line tool can’t report plan limits yet">Plan limits not available</span>' + others;
  else if (lead !== 'claude') {
    const u = ai?.[lead];
    body = (u?.ok ? (u.windows || []).map((w) => windowHtml(w)).join('') + ageNote(u.asOf ? u.asOf * 1000 : Date.now(), '')
      : `<span class="ub-note" title="${esc(u?.error || '')}">${u ? `${NAMES[lead]} usage unavailable` : 'Checking usage…'}</span>`) + others;
  } else if (good) {
    // In a chat, a per-model weekly limit only matters when it is that chat's model.
    const windows = (good.data.windows || []).filter((w) => {
      const family = w.label.match(/^Weekly (Opus|Sonnet)$/)?.[1];
      return !family || !info.model || !/opus|sonnet|haiku|fable/i.test(info.model) || info.model.toLowerCase().includes(family.toLowerCase());
    });
    body = windows.map((w) => windowHtml(w)).join('') + ageNote(good.at, p?.error || p?.note || '', !!p && !p.ok) + others;
  } else body = `<span class="ub-note" title="${esc(p?.error || '')}">${p ? 'Claude usage unavailable' : 'Checking usage…'}</span>` + others;
  const local = info.provider === 'local' && !info.localOnly;
  const html = `<span class="ub-model ${lead === 'claude' ? '' : 'ub-named'}"${local ? ' title="This chat’s model runs on your own host and uses no plan"' : ''}>${lead === 'claude' ? esc(info.model || NAMES.claude) : `<b>${NAMES[lead]}</b>${info.model ? `<span class="ub-m"> · ${esc(info.model)}</span>` : ''}`}${local ? ' · uses no plan' : ''}</span>${body}`;
  if (html !== shown) { shown = html; bar.innerHTML = html; }
}
