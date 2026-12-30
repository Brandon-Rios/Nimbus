// Generated from src/redact.ts by npm run build. Edit the TypeScript source.
// Masks secrets (API keys, tokens, passwords) before chat text is saved or shown.
// It errs toward hiding: a false positive costs a [REDACTED] in the history, a miss leaks a credential.
const MASK = '[REDACTED]';
const KNOWN = [
    /sk-ant-[A-Za-z0-9_-]{10,}/g,
    /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
    /\bgl(?:pat|ptt|dt|rt|soat|cbt)-[A-Za-z0-9_.-]{16,}/g,
    /\blin_(?:api|oauth)_[A-Za-z0-9]{20,}/g,
    /\bAT(?:ATT|CTT|BB)[A-Za-z0-9_=-]{20,}/g,
    /\bAKIA[0-9A-Z]{16}\b/g,
    /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
    /\bAIza[0-9A-Za-z_-]{35}\b/g,
    /\bGOCSPX-[A-Za-z0-9_-]{10,}/g,
    /\bsk-[A-Za-z0-9_-]{32,}/g,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
];
// NAME=value / "name": "value" where the name says it's a secret. Skips sudoers' NOPASSWD:, paths and
// code expressions like randomBytes(32), which are not literal secrets.
const ASSIGN = /((?<!NO)(?:password|passwd|secret|token|api[_-]?key|client[_-]?secret|access[_-]?key)[A-Za-z0-9_]*\\?["']?\s*[:=]\s*\\?["']?)([^\s"'\\&,;]{6,})/gi;
const PVE = /(PVEAPIToken=[^=\s]+=)[0-9a-f-]{36}/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const CRED_WORDS = /\b(creds?|credentials?|secret|token|password|api key)\b/i;
// Values that aren't secrets: $VARS, placeholders like [REDACTED] or [your-token], paths under a system folder,
// and dotted code calls like crypto.randomBytes(.
const SKIP_VAL = /^\$|^\[[A-Za-z _-]*\]?$|^\/(?:usr|bin|sbin|etc|home|opt|var|tmp|lib|lib64|root|srv|mnt|dev|proc|run|sys|data|nix)(?:\/|$)|^[A-Za-z_$][\w$]*(?:\.[\w$]+)+\(/;
export function redact(text) {
    if (typeof text !== 'string' || !text)
        return text;
    let s = text;
    for (const re of KNOWN)
        s = s.replace(re, MASK);
    s = s.replace(PVE, `$1${MASK}`);
    s = s.replace(ASSIGN, (all, name, val) => (val === MASK || SKIP_VAL.test(val) ? all : name + MASK));
    // Bare UUIDs are usually harmless IDs, but next to words like "token" or "creds" they are likely a secret.
    if (CRED_WORDS.test(s))
        s = s.replace(UUID, MASK);
    return s;
}
