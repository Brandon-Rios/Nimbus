// Generated from src/livereply.ts by npm run build. Edit the TypeScript source.
// The reply a bot is writing right now, word by word, for the apps that have its chat open. It is never saved:
// the finished reply is an ordinary message. Secrets are masked here too, so text that could still turn into one
// (a word that isn't finished, an open private key) waits until it is complete.
import { redact } from './redact.js';
export function readable(raw, done = false) {
    if (!done) {
        const key = raw.lastIndexOf('-----BEGIN ');
        if (key >= 0 && !/-----END [A-Z ]*-----/.test(raw.slice(key)))
            raw = raw.slice(0, key);
        raw = raw.replace(/[\x21-\x7e]+$/, ''); // languages without spaces aren't held back
    }
    return redact(raw);
}
const live = new Map();
export function createLiveReply({ run, bot, thread, send, every = 90 }) {
    let raw = '', sent = '', timer = null;
    const flush = (done = false) => {
        if (timer) {
            clearTimeout(timer);
            timer = null;
        }
        const text = readable(raw, done);
        if (text === sent)
            return;
        // `at` is where the new piece goes. Masking can change text already shown: then all of it goes again.
        const at = text.startsWith(sent) ? sent.length : 0;
        send({ run, bot, thread, at, text: text.slice(at) });
        sent = text;
    };
    live.set(run, { event: () => ({ run, bot, thread, at: 0, text: sent }) });
    return {
        // The first words go out at once; after that, pieces are gathered for a moment.
        add(piece) { raw += piece; if (!sent && !timer)
            flush();
        else
            timer ||= setTimeout(() => flush(), every); },
        // A piece of text is complete. The last word has nothing left to wait for.
        settle() { if (raw)
            flush(true); },
        // What was said led to a step: it moves into the step card, and the next text starts clean.
        clear() { raw = ''; flush(true); },
        end() { if (timer)
            clearTimeout(timer); timer = null; live.delete(run); if (sent)
            send({ run, bot, thread, at: 0, text: '', end: true }); sent = raw = ''; },
    };
}
// Replies under way in a chat, for an app that just opened it.
export const liveReplies = (thread) => [...live.values()].map((l) => l.event()).filter((e) => e.thread === thread && e.text);
