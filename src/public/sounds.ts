// Every sound Nimbus makes. They are played, not recorded: one soft bell, always in D major, so they belong together.
// Rising means something opens or starts, falling means it closes or ends, and a breath of air means looking or moving.
type Note = [hz: number, at: number, length: number, level: number];
interface Sound { group: Group; label: string; notes: Note[]; pad?: Note[]; air?: [from: number, to: number, at: number, length: number, level: number] }
export type Group = 'calls' | 'replies' | 'alerts' | 'touches';

const A3 = 220, D4 = 293.66, FS4 = 369.99, A4 = 440, B4 = 493.88, D5 = 587.33, E5 = 659.26, FS5 = 739.99, A5 = 880, B5 = 987.77, D6 = 1174.66, FS6 = 1479.98;
export const SOUNDS = {
  calling: { group: 'calls', label: 'Calling', notes: [[A4, 0, .7, .3], [D5, .2, .9, .26]], pad: [[D4, 0, 1.3, .1]] },
  'call-start': { group: 'calls', label: 'Call starts', notes: [[D5, 0, .6, .42], [FS5, .1, .7, .42], [A5, .2, 1.3, .46]], pad: [[D4, 0, 1.4, .16], [A4, .1, 1.3, .1]], air: [500, 2400, 0, .4, .05] },
  'call-end': { group: 'calls', label: 'Call ends', notes: [[A5, 0, .5, .38], [FS5, .12, .6, .36], [D5, .24, 1.3, .42]], pad: [[D4, .1, 1.3, .16]], air: [1800, 350, 0, .5, .045] },
  'call-lost': { group: 'calls', label: 'Call cut off', notes: [[FS5, 0, .4, .36], [E5, .18, .4, .36], [B4, .36, 1.1, .4]], pad: [[A3, .1, 1.2, .16]] },
  mute: { group: 'calls', label: 'Mute', notes: [[A4, 0, .2, .42], [D4, .07, .4, .5]] },
  unmute: { group: 'calls', label: 'Unmute', notes: [[D4, 0, .2, .46], [A4, .07, .5, .46]] },
  thinking: { group: 'calls', label: 'Thinking', notes: [[D5, 0, .6, .1], [E5, .24, .7, .08]], pad: [[D4, 0, 1, .05]] },
  'view-on': { group: 'calls', label: 'Camera or screen on', notes: [[FS5, .1, .3, .28], [B5, .19, .8, .3]], air: [600, 3200, 0, .36, .09] },
  'view-off': { group: 'calls', label: 'Camera or screen off', notes: [[B5, 0, .25, .24], [FS5, .09, .7, .28]], air: [2600, 450, .04, .36, .07] },
  'watch-on': { group: 'calls', label: 'Speak up on', notes: [[E5, 0, .2, .3], [E5, .11, .2, .26], [B5, .22, .7, .3]] },
  'watch-off': { group: 'calls', label: 'Speak up off', notes: [[B5, 0, .2, .26], [E5, .1, .6, .3]] },
  'task-start': { group: 'calls', label: 'Task handed over', notes: [[A4, 0, .25, .34], [D5, .08, .25, .34], [E5, .16, .8, .36]] },
  'task-done': { group: 'calls', label: 'Task finished', notes: [[E5, 0, .3, .36], [A5, .1, .4, .38], [D6, .2, 1.3, .38]], pad: [[A4, .1, 1.1, .08]] },
  'pc-look': { group: 'calls', label: 'Bot looks at your PC', notes: [[D6, .14, .5, .15], [FS6, .22, .6, .11]], air: [900, 4200, 0, .42, .1] },
  'pc-use': { group: 'calls', label: 'Bot takes control', notes: [[D4, .05, .4, .44], [A4, .15, .4, .4], [D5, .25, 1, .4]], pad: [[A3, 0, 1.2, .16]], air: [300, 2600, 0, .5, .11] },
  'pc-done': { group: 'calls', label: 'PC is yours again', notes: [[D5, 0, .35, .34], [A4, .11, .4, .36], [D4, .22, .9, .44]], air: [2200, 260, 0, .5, .08] },
  reply: { group: 'replies', label: 'Reply in the open chat', notes: [[A5, 0, .3, .24], [D6, .09, .8, .22]] },
  done: { group: 'replies', label: 'Finished in another chat', notes: [[D5, 0, .4, .36], [A5, .12, .5, .38], [FS5, .24, 1.2, .36]], pad: [[D4, .05, 1.2, .1]] },
  made: { group: 'replies', label: 'Picture, video or model ready', notes: [[FS5, 0, .3, .34], [A5, .09, .3, .34], [B5, .18, .3, .32], [D6, .27, 1.3, .36]], pad: [[D4, .1, 1.3, .1]] },
  ask: { group: 'alerts', label: 'A bot needs you', notes: [[B4, 0, .35, .46], [E5, .13, .6, .5], [B4, .52, .35, .4], [E5, .65, 1.1, .46]] },
  failed: { group: 'alerts', label: 'Something failed', notes: [[FS4, 0, .35, .5], [D4, .16, 1, .56]], pad: [[A3, .05, 1, .16]] },
  send: { group: 'touches', label: 'Message sent', notes: [[A4, 0, .12, .16], [E5, .05, .3, .15]], air: [900, 3000, 0, .14, .04] },
  'mic-on': { group: 'touches', label: 'Dictation on', notes: [[D5, 0, .16, .28], [A5, .07, .4, .26]] },
  'mic-off': { group: 'touches', label: 'Dictation off', notes: [[A5, 0, .16, .24], [D5, .07, .4, .28]] },
} satisfies Record<string, Sound>;
export type SoundName = keyof typeof SOUNDS;

// ---------- settings, for this device ----------
export interface SoundPrefs { on: boolean; volume: number; calls: boolean; replies: boolean; alerts: boolean; touches: boolean }
const PREFS: SoundPrefs = { on: true, volume: 60, calls: true, replies: true, alerts: true, touches: true };
export function soundPrefs(): SoundPrefs {
  try { const p = JSON.parse(localStorage.getItem('nimbus.sounds') || '{}'); return { ...PREFS, ...p, volume: Math.max(0, Math.min(100, Number(p.volume ?? PREFS.volume) || 0)) }; } catch { return { ...PREFS }; }
}
const keep = (p: SoundPrefs) => { try { localStorage.setItem('nimbus.sounds', JSON.stringify(p)); } catch { /* private window */ } };

// ---------- making them ----------
// Works on any audio context, so a test can listen to the result without a speaker.
let room: { ctx: BaseAudioContext; wet: AudioNode; noise: AudioBuffer } | null = null;
function space(ctx: BaseAudioContext, out: AudioNode) {
  if (room?.ctx === ctx) return room;
  // A small room: a second of noise that dies away. It ties the notes together.
  const n = Math.round(ctx.sampleRate * 1.1), echo = ctx.createBuffer(2, n, ctx.sampleRate), noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
  for (let c = 0; c < 2; c++) { const d = echo.getChannelData(c); for (let i = 0; i < n; i++) d[i] = rnd() * (1 - i / n) ** 3.2; }
  const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = rnd();
  const reverb = ctx.createConvolver(), soft = ctx.createBiquadFilter(), wet = ctx.createGain();
  reverb.buffer = echo; soft.type = 'lowpass'; soft.frequency.value = 3200; wet.gain.value = 0.22;
  wet.connect(reverb); reverb.connect(soft); soft.connect(out);
  return room = { ctx, wet, noise };
}
// Returns how long it sounds, in seconds.
export function render(ctx: BaseAudioContext, out: AudioNode, name: SoundName, level = 1, when = ctx.currentTime): number {
  const s: Sound = SOUNDS[name], r = space(ctx, out), bus = ctx.createGain(); bus.gain.value = level * 0.5; bus.connect(out); bus.connect(r.wet);
  let end = 0;
  const tone = (hz: number, at: number, len: number, peak: number, attack: number) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = when + at; o.frequency.value = hz;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(len, attack + 0.05)); g.gain.linearRampToValueAtTime(0, t + Math.max(len, attack + 0.05) + 0.01);
    o.connect(g); g.connect(bus); o.start(t); o.stop(t + Math.max(len, attack + 0.05) + 0.02); end = Math.max(end, at + len);
  };
  for (const [hz, at, len, peak] of s.notes) { // a soft mallet: the note, and two overtones that fade first
    tone(hz, at, len, peak, 0.006); tone(hz * 2, at, len * 0.45, peak * 0.2, 0.004); tone(hz * 3.98, at, Math.min(0.09, len * 0.3), peak * 0.09, 0.002);
  }
  for (const [hz, at, len, peak] of s.pad || []) { tone(hz, at, len, peak, len * 0.35); tone(hz * 1.004, at, len, peak * 0.7, len * 0.4); }
  if (s.air) {
    const [from, to, at, len, peak] = s.air, n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), t = when + at;
    n.buffer = r.noise; f.type = 'bandpass'; f.Q.value = 1.1; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + len * 0.45); g.gain.linearRampToValueAtTime(0, t + len);
    n.connect(f); f.connect(g); g.connect(bus); n.start(t); n.stop(t + len + 0.02); end = Math.max(end, at + len);
  }
  setTimeout(() => bus.disconnect(), (end + 1.5) * 1000 + Math.max(0, when - ctx.currentTime) * 1000);
  return end;
}

// ---------- playing them ----------
let ctx: AudioContext | null = null, out: AudioNode | null = null, rest: ReturnType<typeof setTimeout> | undefined, until = 0;
const last = new Map<string, number>();
export const sounding = () => performance.now() < until; // the microphone may be hearing one of these
function open() {
  if (ctx) return ctx;
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 8; limit.connect(ctx.destination); out = limit;
  return ctx;
}
// Browsers keep a page silent until you touch it. Called on the first touch, so later sounds can play by themselves.
export function initSounds() {
  const wake = () => { if (!soundPrefs().on) return; const c = open(); c.resume().then(() => { if (c.state !== 'running') return; for (const e of ['pointerdown', 'keydown']) removeEventListener(e, wake, true); sleepSoon(); }, () => {}); };
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, true);
}
function sleepSoon() { clearTimeout(rest); rest = setTimeout(() => { if (!sounding()) ctx?.suspend().catch(() => {}); }, 6000); } // no power used while it is quiet

// once: a name for what happened. Nimbus open in several tabs or panes then makes one sound, not several.
export function sound(name: SoundName, { level = 1, once = '', preview = false }: { level?: number; once?: string; preview?: boolean } = {}) {
  const p = soundPrefs(), s = SOUNDS[name];
  if (!preview && (!p.on || !p[s.group])) return;
  const now = performance.now(); if (!preview && now - (last.get(name) ?? -1e9) < 350) return; last.set(name, now);
  if (once) return void mine(once).then((ok) => { if (ok) play(name, level); });
  play(name, level);
}
async function mine(what: string): Promise<boolean> {
  if (!ctx && navigator.userActivation?.hasBeenActive === false) return false; // this page can't make sound yet: leave it to one that can
  if (!navigator.locks) { const k = 'nimbus.sound.last'; try { if (localStorage.getItem(k) === what) return false; localStorage.setItem(k, what); } catch { /* private window */ } return true; }
  return new Promise((done) => { navigator.locks.request('nimbus-sound:' + what, { ifAvailable: true }, async (lock) => { done(!!lock); if (lock) await new Promise((r) => setTimeout(r, 4000)); }).catch(() => done(true)); });
}
async function play(name: SoundName, level: number) {
  try {
    const c = open(), asked = performance.now(); clearTimeout(rest);
    if (c.state !== 'running') { await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 800))]); if ((c.state as string) !== 'running' || performance.now() - asked > 700) return; } // a late sound is worse than none
    const volume = (soundPrefs().volume / 100) ** 1.6 * 1.6;
    const len = render(c, out!, name, level * volume, c.currentTime + 0.01);
    until = Math.max(until, performance.now() + len * 1000 + 250); rest = setTimeout(() => { if (!sounding()) c.suspend().catch(() => {}); }, len * 1000 + 6000);
  } catch { /* no sound on this device */ }
}

// ---------- Settings → Sounds ----------
export function soundsPane(X: { modal: (html: string, opt?: object) => HTMLElement; ICON: Record<string, string> }) {
  const p = soundPrefs(), groups: [Group, string, string][] = [
    ['calls', 'Live calls', 'Starting and ending a call, mute, camera and screen, tasks, and a bot looking at or using your PC. The soft pulse means it’s thinking.'],
    ['replies', 'Finished replies', 'A light note in the chat you have open, a fuller one when another chat finishes. Only for things you asked for.'],
    ['alerts', 'Needs you', 'A bot waits for your approval or your help, or something you asked for failed.'],
    ['touches', 'Small touches', 'Sending a message, and dictation going on and off.']];
  const row = (id: string, name: string, text: string, on: boolean) => `<label class="toggle-row"><span class="m-text"><b>${name}</b><span>${text}</span></span><input type="checkbox" class="switch" data-snd="${id}" ${on ? 'checked' : ''}></label>`;
  const tries = (g: Group) => `<div class="snd-try" role="group" aria-label="Try these sounds">${Object.entries(SOUNDS as Record<string, Sound>).filter(([, s]) => s.group === g).map(([id, s]) => `<button class="btn small" data-snd-try="${id}">${s.label}</button>`).join('')}</div>`;
  const el = X.modal(`<div class="modal-head"><h2>Sounds</h2><button class="icon-btn" data-close aria-label="Close">${X.ICON.close}</button></div>
    <p class="muted">For this device. Press a name to hear it.</p>
    <div class="stack-list snd" style="gap:16px">
    ${row('on', 'Sounds', 'Everything on this page. A bot’s voice isn’t affected.', p.on)}
    <label class="field">Volume<input type="range" min="0" max="100" step="5" value="${p.volume}" data-snd-volume></label>
    ${groups.map(([g, name, text]) => `<div>${row(g, name, text, p[g])}${tries(g)}</div>`).join('')}
    </div>`, { wide: true });
  el.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement, k = t.dataset.snd as keyof SoundPrefs | undefined;
    if (k) { (p as unknown as Record<string, unknown>)[k] = t.checked; keep(p); if (t.checked) sound('unmute', { preview: true }); }
    if ('sndVolume' in t.dataset) { p.volume = Number(t.value); keep(p); sound('done', { preview: true }); }
  });
  el.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-snd-try]'); if (b) sound(b.dataset.sndTry as SoundName, { preview: true }); });
}
