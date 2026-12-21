export interface ContextReport {
  model: string;
  used: number;
  total: number;
  categories: {name:string; tokens:number; pct:number}[];
  sections: {title:string; rows:{name:string; detail:string; tokens:number}[]}[];
}
// ---------- context breakdown ----------
// Claude Code's own /context report for a chat (where its context window goes: system prompt, tools,
// skills, messages, free space…). It's a local command, so it costs next to nothing and doesn't change
// the conversation. Returns { model, used, total, categories:[{name,tokens,pct}], sections:[{title,rows}] }.
const tokNum = (s: string) => { const m = String(s).replace(/[~,\s]/g, '').match(/^([\d.]+)([km]?)$/i); return m ? Math.round(parseFloat(m[1]) * (m[2].toLowerCase() === 'm' ? 1e6 : m[2].toLowerCase() === 'k' ? 1e3 : 1)) : null; };
export function parseContextReport(md: string) {
  const out: ContextReport = { model: '', used: 0, total: 0, categories: [], sections: [] };
  out.model = md.match(/\*\*Model:\*\*\s*(\S+)/)?.[1] || '';
  const t = md.match(/\*\*Tokens:\*\*\s*([\d.,]+[km]?)\s*\/\s*([\d.,]+[km]?)/i);
  if (t) { out.used = tokNum(t[1]) || 0; out.total = tokNum(t[2]) || 0; }
  for (const part of md.split(/^###\s+/m).slice(1)) {
    const title = part.split('\n')[0].trim();
    const lines = part.split('\n').filter((l) => /^\|/.test(l) && !/^\|\s*-/.test(l));
    if (lines.length < 2) continue;
    const head = lines[0].split('|').slice(1, -1).map((c) => c.trim().toLowerCase());
    const rows = lines.slice(1).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
    if (/categor/i.test(title)) {
      for (const r of rows) out.categories.push({ name: r[0], tokens: tokNum(r[1]) ?? 0, pct: parseFloat(r[2]) || 0 });
    } else {
      const ti = head.findIndex((h) => /token/.test(h));
      out.sections.push({ title, rows: rows.map((r) => ({ name: r[0], detail: r.filter((_, i) => i && i !== ti).join(' · '), tokens: ti >= 0 ? tokNum(r[ti]) ?? 0 : 0 })) });
    }
  }
  return out;
}
