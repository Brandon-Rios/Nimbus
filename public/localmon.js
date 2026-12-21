// Generated from src/public/localmon.ts by npm run build. Edit the TypeScript source.
// Live monitor for the local model host (e.g. PolyStrata), inside Settings → Local model host.
// Polls GET /api/local-models/metrics every 2 s while shown (the server fetches the host's /metrics with the key).
// mountMonitor(el, { api, esc }) → stop()
const STATE = { idle: ['Idle', 'ok'], reading: ['Reading', 'busy'], prefill: ['Reading', 'busy'], generating: ['Generating', 'busy'], decode: ['Generating', 'busy'],
    queued: ['Queued', 'warn'], loading: ['Loading', 'warn'], unloaded: ['Unloaded', 'off'], error: ['Error', 'bad'] };
const gib = (b) => (b / 1073741824).toFixed(1);
const num = (n, d = 0) => (n == null || Number.isNaN(Number(n)) ? '–' : Number(n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d }));
function spark(values, max, cls) {
    const v = (values || []).map((x) => (x == null ? 0 : Number(x)));
    if (v.length < 2)
        return '';
    const top = max || Math.max(1, ...v), w = 120, h = 28;
    const pts = v.map((x, i) => `${(i / (v.length - 1) * w).toFixed(1)},${(h - Math.min(1, x / top) * (h - 2) - 1).toFixed(1)}`).join(' ');
    return `<svg class="lmm-spark ${cls || ''}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}
export function mountMonitor(el, { api, esc }) {
    let timer = 0, stopped = false;
    el.innerHTML = '<p class="muted small">Loading the live monitor…</p>';
    async function tick() {
        let m;
        try {
            m = await api('/api/local-models/metrics');
        }
        catch (e) {
            m = { ok: false, error: e.message };
        }
        if (stopped || !el.isConnected)
            return;
        if (!m.ok) {
            el.innerHTML = `<p class="muted small">Live monitor: ${esc(m.error || 'not available')}.</p>`;
        }
        else
            draw(m);
        timer = window.setTimeout(tick, document.hidden ? 8000 : 2000);
    }
    function card(label, value, unit, sub, sparkHtml) {
        return `<div class="lmm-card"><span class="lmm-label">${label}</span><b>${value}<small>${unit || ''}</small></b><span class="lmm-sub">${sub || ''}</span>${sparkHtml || ''}</div>`;
    }
    function draw(m) {
        const L = m.live, H = m.hardware, S = m.hardware_static, E = m.engine, T = m.totals, hist = m.history;
        const [stLabel, stCls] = STATE[String(L.state || '').toLowerCase()] || [L.state || 'Unknown', 'off'];
        const busy = stCls === 'busy';
        const ctxUsed = L.prompt_total ? Math.min(100, Math.round(((L.prompt_total || 0) + (L.generated || 0)) / (E.context || 1) * 100)) : 0;
        const decodeAvg = T.decode_ms ? T.output_tokens / (T.decode_ms / 1000) : null, prefillAvg = T.prompt_ms ? (T.prompt_tokens - (T.reused || 0)) / (T.prompt_ms / 1000) : null;
        el.innerHTML = `
      <div class="lmm-head"><span class="lmm-state ${stCls}">${esc(stLabel)}</span>
        <span class="lmm-summary">${esc(m.bottleneck.summary || '')}${L.queued ? ` · ${L.queued} queued` : ''}</span>
        <a class="lmm-open" href="${esc(m.url)}/" target="_blank" rel="noopener">Full monitor ↗</a></div>
      ${busy ? `<div class="lmm-progress"><span>${esc(L.phase || stLabel)}${L.prompt_total ? ` · prompt ${num(L.prompt_read)} / ${num(L.prompt_total)}` : ''}${L.generated != null ? ` · ${num(L.generated)} written` : ''}${L.elapsed_s != null ? ` · ${num(L.elapsed_s, 1)} s` : ''}</span>
        <i style="width:${ctxUsed}%"></i></div>` : ''}
      <div class="lmm-grid">
        ${card('Model', `<span class="lmm-model">${esc(E.model || '–')}</span>`, '', `${num((E.context || 0) / 1024)}K context · engine ${esc(E.version || '?')}`)}
        ${card('Speed', num(busy ? L.tok_s : decodeAvg, 1), ' tok/s', `${busy ? 'now' : 'average'} · reading ${num(prefillAvg, 0)} tok/s`, spark(hist.tok_s, 0, 'a'))}
        ${card('GPU', num(H.gpu_util), '%', esc(S.gpu_name || ''), spark(hist.gpu_util, 100, 'b'))}
        ${card('VRAM', gib(H.gpu_mem_used || 0), ` / ${gib(H.gpu_mem_total || 0)} GB`, `${num(E.expert_slots)} experts cached`, spark(hist.gpu_mem_used, H.gpu_mem_total, 'c'))}
        ${card('GPU temp', num(H.gpu_temp), ' °C', H.gpu_power != null ? `${num(H.gpu_power)} W of ${num(H.gpu_power_limit)} W` : `limit ${num(H.gpu_power_limit)} W`, spark(hist.gpu_temp, 95, 'd'))}
        ${card('CPU', num(H.cpu), '%', `${S.cores || '?'} cores · ${S.threads || '?'} threads`, spark(hist.cpu, 100, 'b'))}
        ${card('RAM', gib(H.ram_used || 0), ` / ${gib(H.ram_total || 0)} GB`, H.swap_used ? `swap ${gib(H.swap_used)} GB` : '', spark(hist.ram_used, H.ram_total, 'c'))}
        ${card('Since start', num(T.requests), ' requests', `${num(T.prompt_tokens)} read · ${num(T.reused)} reused · ${num(T.output_tokens)} written`)}
      </div>
      ${m.requests.length ? `<table class="lmm-reqs"><thead><tr><th>Time</th><th>Finish</th><th>Prompt</th><th>Reused</th><th>Output</th><th>Duration</th></tr></thead><tbody>
        ${m.requests.map((q) => `<tr><td>${q.time ? new Date(q.time * 1000).toLocaleTimeString() : '–'}</td><td>${esc(q.finish || '–')}</td><td>${num(q.prompt_tokens)}</td>
          <td>${q.prompt_tokens ? Math.round((q.reused || 0) / q.prompt_tokens * 100) + '%' : '–'}</td><td>${num(q.output_tokens)}</td><td>${num(q.duration_s, 1)} s</td></tr>`).join('')}
        </tbody></table>` : ''}`;
    }
    tick();
    return () => { stopped = true; clearTimeout(timer); };
}
