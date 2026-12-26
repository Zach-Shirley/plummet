// All sound is synthesised with Web Audio: no audio files.
// Music: an original driving synthwave loop. A rolling rumble follows the orb's speed.

let ctx: AudioContext | null = null;
let master: GainNode, sfxBus: GainNode, musicBus: GainNode;
let rollGain: GainNode, rollFilter: BiquadFilterNode;
const KEY = 'plummet';
// storage can be blocked by the browser: play on without saving
const isOn = (k: string) => { try { return localStorage.getItem(`${KEY}.${k}`) !== '0'; } catch { return true; } };
const remember = (k: string, on: boolean) => { try { localStorage.setItem(`${KEY}.${k}`, on ? '1' : '0'); } catch { /* not saved */ } };
const prefs = { music: isOn('music'), sfx: isOn('sfx') };
const MUSIC_VOL = 0.28;

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}

function ensure() {
  if (ctx) return ctx;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
  master = ctx.createGain(); master.gain.value = 0.85; master.connect(comp);
  sfxBus = ctx.createGain(); sfxBus.gain.value = prefs.sfx ? 0.8 : 0; sfxBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = prefs.music ? MUSIC_VOL : 0; musicBus.connect(master);
  // continuous roll: looping brown-ish noise through a lowpass
  const src = ctx.createBufferSource(); src.buffer = noise(ctx); src.loop = true;
  rollFilter = ctx.createBiquadFilter(); rollFilter.type = 'lowpass'; rollFilter.frequency.value = 200;
  rollGain = ctx.createGain(); rollGain.gain.value = 0;
  src.connect(rollFilter).connect(rollGain).connect(sfxBus); src.start();
  return ctx;
}

export function unlock() {
  const c = ensure();
  if (c && c.state === 'suspended') c.resume();
  if (c && !timer) startMusic();
}
export const getPrefs = () => ({ ...prefs });
export function setMusic(on: boolean) {
  prefs.music = on; remember('music', on);
  if (ctx) musicBus.gain.setTargetAtTime(on ? MUSIC_VOL : 0, ctx.currentTime, 0.1);
}
export function setSfx(on: boolean) {
  prefs.sfx = on; remember('sfx', on);
  if (ctx) sfxBus.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.05);
}

export function roll(speed: number, grounded: boolean, on: boolean) {
  if (!ctx) return;
  const t = ctx.currentTime;
  rollGain.gain.setTargetAtTime(on && grounded ? Math.min(0.22, 0.05 + speed * 0.005) : 0, t, 0.05);
  rollFilter.frequency.setTargetAtTime(150 + speed * 18, t, 0.1);
}

const mtof = (m: number) => 440 * 2 ** ((m - 69) / 12);
function tone(bus: AudioNode, t: number, f: number, vol: number, dur: number, type: OscillatorType = 'sine', f2?: number) {
  const c = ctx!;
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.05);
}
function burst(bus: AudioNode, t: number, vol: number, dur: number, freq: number, type: BiquadFilterType = 'bandpass', q = 1) {
  const c = ctx!;
  const n = c.createBufferSource(); n.buffer = noise(c);
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(f).connect(g).connect(bus); n.start(t, Math.random()); n.stop(t + dur + 0.05);
}
function saw(bus: AudioNode, t: number, f: number, vol: number, dur: number, cutoff: number) {
  const c = ctx!;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6;
  lp.frequency.setValueAtTime(cutoff * 3, t); lp.frequency.exponentialRampToValueAtTime(cutoff, t + dur * 0.8);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  for (const det of [-7, 7]) {
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
    o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
  }
  lp.connect(g).connect(bus);
}

export type Sfx = 'jump' | 'land' | 'gem' | 'launch' | 'crash' | 'fall' | 'finish' | 'click' | 'zone' | 'go';
let gemStep = 0;
export function sfx(kind: Sfx) {
  const c = ensure(); if (!c || !prefs.sfx) return;
  const t = c.currentTime + 0.005;
  switch (kind) {
    case 'jump': tone(sfxBus, t, 300, 0.14, 0.2, 'triangle', 700); break;
    case 'land': tone(sfxBus, t, 120, 0.25, 0.15, 'sine', 50); burst(sfxBus, t, 0.08, 0.08, 800); break;
    case 'gem': { const notes = [76, 79, 83, 86, 88]; tone(sfxBus, t, mtof(notes[gemStep++ % 5]), 0.1, 0.25, 'square'); tone(sfxBus, t + 0.05, mtof(notes[gemStep % 5] + 12), 0.05, 0.2, 'sine'); break; }
    case 'launch': tone(sfxBus, t, 200, 0.18, 0.5, 'sawtooth', 1200); burst(sfxBus, t, 0.12, 0.4, 2000, 'highpass'); break;
    case 'crash': burst(sfxBus, t, 0.5, 0.6, 1200, 'lowpass'); tone(sfxBus, t, 900, 0.15, 0.4, 'square', 60); [0, 0.07, 0.15].forEach(d => tone(sfxBus, t + d, 2000 + Math.random() * 2000, 0.06, 0.2, 'sine')); break;
    case 'fall': tone(sfxBus, t, 600, 0.16, 1.1, 'triangle', 60); break;
    case 'finish': [72, 76, 79, 84, 88].forEach((m, i) => tone(sfxBus, t + i * 0.09, mtof(m), 0.12, 0.6, 'square')); break;
    case 'zone': [79, 86, 91].forEach((m, i) => tone(sfxBus, t + i * 0.08, mtof(m), 0.08, 0.5, 'triangle')); break;
    case 'go': tone(sfxBus, t, 880, 0.12, 0.3, 'square'); break;
    case 'click': tone(sfxBus, t, 1200, 0.05, 0.06, 'square'); break;
  }
}

// ---- music ----
let timer = 0, step = 0, next = 0;
const BPM = 112;
const S16 = 60 / BPM / 4;
// Em – C – G – D, one bar each
const BASS = [40, 36, 43, 38];
const ARP = [[64, 67, 71, 76], [60, 64, 67, 72], [67, 71, 74, 79], [62, 66, 69, 74]];
const HOOK = [-1, 79, -1, 76, 78, -1, 79, -1, 83, -1, 81, -1, 79, 78, -1, 76];

function scheduleStep(t: number, s: number) {
  const bar = Math.floor(s / 16) % 4;
  const pos = s % 16;
  const section = Math.floor(s / 64) % 4; // 0 intro, 1-3 full
  // kick on the beat, snare on 2 and 4
  if (pos % 4 === 0) tone(musicBus, t, 150, 0.7, 0.22, 'sine', 45);
  if (section > 0 && (pos === 4 || pos === 12)) burst(musicBus, t, 0.25, 0.16, 1800, 'bandpass', 0.7);
  if (pos % 2 === 1) burst(musicBus, t, 0.05, 0.04, 9000, 'highpass');
  // offbeat bass
  if (pos % 4 === 2 || pos % 4 === 3) saw(musicBus, t, mtof(BASS[bar]), 0.16, S16 * 0.9, 300);
  if (pos === 0) saw(musicBus, t, mtof(BASS[bar] - 12), 0.12, S16 * 2, 200);
  // arpeggio
  saw(musicBus, t, mtof(ARP[bar][pos % 4] + (pos >= 8 ? 12 : 0)), 0.035, S16 * 0.8, 1400);
  // hook in the second half of the loop
  if (section >= 2 && HOOK[pos] > 0) tone(musicBus, t, mtof(HOOK[pos] - (bar === 1 ? 4 : bar === 3 ? 2 : 0)), 0.06, S16 * 1.8, 'square');
}

function startMusic() {
  const c = ctx!;
  next = c.currentTime + 0.1;
  timer = window.setInterval(() => {
    if (c.state !== 'running') return;
    while (next < c.currentTime + 0.25) { scheduleStep(next, step++); next += S16; }
  }, 40);
}
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else { ctx.resume(); next = ctx.currentTime + 0.1; }
});
