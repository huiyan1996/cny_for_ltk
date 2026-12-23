/**
 * Small synthesized sound effects (WebAudio oscillators, no files):
 * firecracker pops, the falling tube, the launch, lock-on chime, brush, open, close, scatter / gather.
 *
 * Browsers only allow audio after a user gesture: unlock() is called on the first pointer / key
 * press. The on/off choice is remembered in localStorage.
 */
import { ref, watch } from 'vue';

const KEY = 'wishtree.sfx';
const SPARKLE_NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66];

function stored() {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Reactive on/off switch for the UI. */
export const sfxOn = ref(stored());
watch(sfxOn, (on) => {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch { /* private mode */ }
});

let ctx = null;
let out = null;
let lastSparkle = 0;
let lastLock = 0;

function ensure() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);
    // soft echo
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.36;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.38;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1450;
    delay.connect(lp);
    lp.connect(feedback);
    feedback.connect(delay);
    lp.connect(master);
    out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(master);
    out.connect(delay);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return true;
}

const ready = () => sfxOn.value && ensure() && ctx.state !== 'closed';

/** For sounds that were not started by a click: never queue them while audio is still blocked. */
const running = () => sfxOn.value && ctx?.state === 'running';

function chime(freq, at, dur, gain) {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, at);
  const g = ctx.createGain();
  g.gain.setValueAtTime(1e-4, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.018);
  g.gain.exponentialRampToValueAtTime(1e-4, at + dur);
  o.connect(g);
  g.connect(out);
  o.start(at);
  o.stop(at + dur + 0.05);
}

function piano(freq, at, dur, gain) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(1e-4, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.042);
  g.gain.exponentialRampToValueAtTime(gain * 0.45, at + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(1e-4, at + dur + 0.9);
  const h = ctx.createGain();
  h.gain.setValueAtTime(1e-4, at);
  h.gain.linearRampToValueAtTime(gain * 0.14, at + 0.03);
  h.gain.exponentialRampToValueAtTime(1e-4, at + dur * 0.4);
  const end = at + dur + 1;
  for (const [f, dest] of [[freq, g], [freq * 1.0018, g], [freq * 2, h]]) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f, at);
    o.connect(dest);
    o.start(at);
    o.stop(end);
  }
  g.connect(out);
  h.connect(out);
}

let noiseBuf = null;
/** A burst of filtered noise (the body of every bang). Goes past the echo unless `wet`. */
function noise(at, dur, gain, freq, type = 'bandpass', q = 0.7, wet = false) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = ctx.createBufferSource();
  s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(1e-4, at + dur);
  s.connect(f);
  f.connect(g);
  g.connect(wet ? out : ctx.destination);
  s.start(at, Math.random() * 0.5, dur + 0.05);
}
/** A pitch that slides from `from` to `to`. */
function slide(from, to, at, dur, gain, type = 'sine') {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(1e-4, at);
  g.gain.linearRampToValueAtTime(gain, at + Math.min(0.02, dur / 4));
  g.gain.exponentialRampToValueAtTime(1e-4, at + dur);
  o.connect(g);
  g.connect(out);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export const sfx = {
  /** One firecracker. */
  pop() {
    if (!running()) return;
    const t = ctx.currentTime + Math.random() * 0.02, k = 0.7 + Math.random() * 0.6;
    noise(t, 0.07, 0.2 * k, 1500 + Math.random() * 2200);
    noise(t, 0.035, 0.12 * k, 5200, 'highpass');
  },
  /** The last cracker drops … */
  fall() {
    if (running()) slide(1250, 240, ctx.currentTime, 0.82, 0.1);
  },
  /** … and lands as the tube. */
  land() {
    if (!running()) return;
    const t = ctx.currentTime;
    slide(150, 52, t, 0.26, 0.75);
    noise(t, 0.12, 0.16, 420, 'lowpass');
    noise(t + 0.2, 0.6, 0.035, 5600, 'highpass'); // the fuse hisses
  },
  /** The firework goes off: boom, whistle, crackle. */
  launch() {
    if (!running()) return;
    const t = ctx.currentTime;
    slide(120, 34, t, 0.8, 0.95);
    noise(t, 0.5, 0.3, 700, 'lowpass', 0.7, true);
    slide(420, 1900, t + 0.05, 0.75, 0.06);
    for (let i = 0; i < 16; i++) noise(t + 0.6 + Math.random() * 1.5, 0.05, 0.03 + Math.random() * 0.05, 2600 + Math.random() * 3600, 'bandpass', 2, true);
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => piano(f, t + 0.75 + i * 0.09, 1.1, 0.07));
  },
  /** Call from a user gesture (first click / key) so later sounds may play. */
  unlock() {
    if (sfxOn.value) ensure();
  },
  /** Soft two-note chime when the brush locks onto a polaroid. */
  lockOn() {
    if (!ready()) return;
    const now = performance.now();
    if (now - lastLock < 200) return;
    lastLock = now;
    const t = ctx.currentTime;
    chime(659.25, t, 0.32, 0.1);
    chime(987.77, t + 0.06, 0.48, 0.11);
  },
  /** Random high note while the brush moves fast (rate-limited). */
  sparkle(speed = 1) {
    if (!sfxOn.value || !ctx || ctx.state !== 'running') return;
    const now = performance.now();
    if (now - lastSparkle < Math.max(130, 260 - speed * 22)) return;
    lastSparkle = now;
    chime(SPARKLE_NOTES[Math.floor(Math.random() * SPARKLE_NOTES.length)], ctx.currentTime, 0.45, Math.min(0.075, 0.03 + speed * 0.009));
  },
  /** A polaroid flies out to be read. */
  open() {
    if (!ready()) return;
    const t = ctx.currentTime;
    [493.88, 587.33, 783.99].forEach((f, i) => piano(f, t + i * 0.07, 0.55, 0.1));
    [987.77, 1174.66].forEach((f, i) => piano(f, t + 0.32 + i * 0.065, 0.9, 0.07));
  },
  /** The letter closes and the polaroid goes back. */
  close() {
    if (!ready()) return;
    const t = ctx.currentTime;
    chime(659.25, t, 0.35, 0.08);
    chime(493.88, t + 0.08, 0.45, 0.09);
  },
  /** Sweep up (spread over the sky) or down (gather back). */
  scatter(on = true) {
    if (!ready()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(on ? 140 : 380, t);
    o.frequency.exponentialRampToValueAtTime(on ? 392 : 130, t + 0.85);
    const g = ctx.createGain();
    g.gain.setValueAtTime(1e-3, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.16);
    g.gain.exponentialRampToValueAtTime(1e-3, t + 0.92);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + 0.96);
    (on ? [392, 493.88, 587.33, 739.99, 987.77] : [987.77, 739.99, 587.33, 493.88, 392]).forEach((f, i) => piano(f, t + 0.05 + i * 0.08, 1.4, 0.1));
  },
};
