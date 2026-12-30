// Generated from src/public/live-rules.ts by npm run build. Edit the TypeScript source.
// The rules live mode listens by. No page code in here, so tests can run them with made-up sound.
export const loudness = (d) => { let s = 0; for (let i = 0; i < d.length; i += 4)
    s += d[i] * d[i]; return Math.sqrt(s / Math.max(1, d.length / 4)); };
// Hears when someone starts and stops talking. It follows the noise in the room, and while the bot is speaking it takes
// more to count as talking, because some of the bot's voice always gets back into the microphone.
const START_MS = 90, PAUSE_MS = 550, LONGEST_MS = 60_000;
export class Ear {
    talking = false;
    floor = 0.004;
    over = 0;
    under = 0;
    length = 0;
    feed(level, ms, botSpeaking = false) {
        const need = Math.min(0.06, Math.max(0.01, this.floor * 3.2)) * (botSpeaking ? 2.2 : 1);
        if (!this.talking) {
            if (!botSpeaking)
                this.floor += (level - this.floor) * (level < this.floor ? 0.2 : 0.01);
            this.floor = Math.min(0.02, Math.max(0.0005, this.floor));
            this.over = level > need ? this.over + ms : 0;
            if (this.over < START_MS)
                return null;
            this.talking = true;
            this.under = this.over = this.length = 0;
            return 'start';
        }
        this.length += ms;
        this.under = level < need * 0.6 ? this.under + ms : 0;
        if (this.under < PAUSE_MS && this.length < LONGEST_MS)
            return null;
        this.talking = false;
        return 'end';
    }
}
const words = (t) => t.toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) || [];
const NOD = /^(?:m+|h?m+h?m*|mhm|uh|huh|uhhuh|yeah|yes|yep|yup|ok|okay|right|sure|cool|nice|wow|oh|ah|great|good|got|it|i|see)$/;
const HUM = /^(?!home$|human$)(?=.*m)(?=.*h)[mhuaeon]{2,8}$/; // how the speech engine may spell an "mm-hm"
const COMMAND = /\b(?:stop|wait|no|hold|pause|cancel|quiet|enough|but|actually)\b/i;
// What was said while the bot was talking: its own voice coming back, a nod ("mm-hm"), or a real interruption.
// spoken: what the bot has just been saying. asked: it was asking something, so "yeah" is an answer. guess: they are still
// talking, and one word heard so far is often wrong ("mm-hm" starts out as "am").
export function interruption(heard, spoken, asked = false, guess = false) {
    const h = words(heard);
    if (!h.length)
        return 'nothing';
    const s = new Set(words(spoken)), same = h.filter((w) => s.has(w)).length / h.length;
    if (same >= (h.length < 3 ? 1 : 0.75))
        return 'echo';
    if (COMMAND.test(heard))
        return 'real';
    if (guess && h.length < 2)
        return 'nothing';
    return !asked && h.length <= 3 && h.every((w) => NOD.test(w) || HUM.test(w)) ? 'nod' : 'real';
}
// Two small gray pictures of the same size: how different they are, 0 to 1.
export function difference(a, b) {
    if (!a || a.length !== b.length)
        return 1;
    let moved = 0;
    for (let i = 0; i < b.length; i++)
        if (Math.abs(a[i] - b[i]) > 24)
            moved++;
    return moved / b.length;
}
// When to show the bot the picture by itself: it changed since last time, has settled down, and it wasn't just now.
export function worthALook(sinceShown, sinceLast, msSince) { return sinceShown > 0.12 && sinceLast < 0.04 && msSince > 10_000; }
