// Generated from src/mentions.ts by npm run build. Edit the TypeScript source.
// Resolve full names before first names, including the sender in ambiguity checks.
export function findMentions(text, bots, excludeId = null) {
    const aliases = new Map();
    for (const bot of bots) {
        const name = bot.name.trim().toLowerCase();
        if (!name)
            continue;
        const first = name.split(/\s+/)[0];
        const group = aliases.get(first) ?? [];
        group.push(bot);
        aliases.set(first, group);
    }
    const full = new Map();
    for (const bot of bots) {
        const name = bot.name.trim().toLowerCase();
        if (name)
            full.set(name, full.has(name) ? null : bot);
    }
    const names = [...full.keys()].sort((a, b) => b.length - a.length);
    const lower = text.toLowerCase();
    const ids = new Set();
    for (const match of lower.matchAll(/(?<![\p{L}\p{M}\p{N}_.+@-])@/gu)) {
        const rest = lower.slice(match.index + 1);
        const fits = (name) => rest.startsWith(name) && !/^[\p{L}\p{M}\p{N}_-]/u.test(rest.slice(name.length));
        const name = names.find(fits);
        const alias = name ? undefined : [...aliases.keys()].find(fits);
        const candidates = name ? [full.get(name)] : alias ? aliases.get(alias) : undefined;
        if (candidates?.length === 1 && candidates[0])
            ids.add(candidates[0].id);
    }
    return bots.filter(bot => bot.id !== excludeId && ids.has(bot.id));
}
