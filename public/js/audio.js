// Synthesised sound effects and a procedural music loop (Web Audio). No audio files.
const store = {
  get(k, d) { try { const v = localStorage.getItem('dodgerun.' + k); return v == null ? d : v === '1'; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dodgerun.' + k, v ? '1' : '0'); } catch { /* ignore */ } },
};

let ctx = null, sfxBus = null, musicBus = null, noiseBuf = null;
let sfxOn = store.get('sfx', true);
let musicOn = store.get('music', true);

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 0.9; sfxBus.connect(comp);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', vol = 0.15, slide = 0, when = 0, bus) {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + when;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(bus || sfxBus);
  o.start(t);
  o.stop(t + dur + 0.05);
}

function noise(dur, vol, freq = 4000, when = 0, bus, type = 'highpass') {
  const c = ac();
  if (!c) return;
  const t = c.currentTime + when;
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = type; f.frequency.value = freq;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(bus || sfxBus);
  s.start(t);
  s.stop(t + dur + 0.02);
}

const play = (fn) => (...a) => { if (sfxOn) fn(...a); };

// ---------- music ----------
const BPM = 116;
const STEP = 60 / BPM / 4;
// A-minor groove: i - VI - III - VII
const BASS = [45, 45, 57, 45, 41, 41, 53, 41, 48, 48, 60, 48, 43, 43, 55, 43];
const ARP = [69, 72, 76, 72, 65, 69, 72, 69, 67, 72, 76, 72, 67, 71, 74, 71];
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
let timer = null, nextTime = 0, step = 0, intensity = 0;

function schedule() {
  const c = ctx;
  while (nextTime < c.currentTime + 0.12) {
    const when = nextTime - c.currentTime;
    const s = step % 16, bar = Math.floor(step / 16) % 4;
    if (s % 4 === 0) { tone(120, 0.22, 'sine', 0.55, -80, when, musicBus); }
    if (s === 4 || s === 12) noise(0.14, 0.22, 1800, when, musicBus, 'bandpass');
    if (s % 2 === 1) noise(0.04, intensity > 0.3 ? 0.09 : 0.05, 7000, when, musicBus);
    if (s % 2 === 0) tone(midi(BASS[bar * 4 + (s >> 2)] - 12), STEP * 1.8, 'sawtooth', 0.09, 0, when, musicBus);
    if (intensity > 0.15 && s % 2 === 0) tone(midi(ARP[(bar * 4 + (s >> 2)) % 16] + (s % 4 ? 12 : 0)), STEP * 1.4, 'triangle', 0.045, 0, when, musicBus);
    nextTime += STEP;
    step++;
  }
}

export const sfx = {
  unlock: () => ac(),
  get muted() { return !sfxOn; },
  get sfxOn() { return sfxOn; },
  get musicOn() { return musicOn; },
  setSfx(v) { sfxOn = v; store.set('sfx', v); },
  setMusic(v) { musicOn = v; store.set('music', v); if (!v) this.stopMusic(); },
  toggle() { this.setSfx(!sfxOn); return !sfxOn; },

  startMusic(level = 0) {
    intensity = level;
    if (!musicOn) return;
    const c = ac();
    if (!c) return;
    musicBus.gain.cancelScheduledValues(c.currentTime);
    musicBus.gain.linearRampToValueAtTime(0.32, c.currentTime + 0.6);
    if (timer) return;
    nextTime = c.currentTime + 0.05; step = 0;
    timer = setInterval(schedule, 25);
  },
  setIntensity(v) { intensity = v; },
  stopMusic() {
    if (!ctx || !timer) return;
    musicBus.gain.cancelScheduledValues(ctx.currentTime);
    musicBus.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.4);
    const t = timer; timer = null;
    setTimeout(() => clearInterval(t), 450);
  },
  duckMusic(v) { if (ctx && musicBus && timer) musicBus.gain.linearRampToValueAtTime(v, ctx.currentTime + 0.2); },

  coin: play(() => { tone(1568, 0.07, 'square', 0.035); tone(2093, 0.12, 'square', 0.03, 0, 0.05); }),
  diamond: play(() => [1047, 1319, 1568, 2093, 2637].forEach((f, i) => tone(f, 0.18, 'triangle', 0.07, 0, i * 0.05))),
  power: play(() => { tone(330, 0.4, 'sawtooth', 0.06, 990); tone(660, 0.3, 'triangle', 0.05, 660, 0.08); }),
  jump: play(() => { tone(300, 0.16, 'triangle', 0.08, 420); noise(0.08, 0.04, 2500); }),
  slide: play(() => noise(0.25, 0.08, 900, 0, null, 'lowpass')),
  land: play(() => { tone(90, 0.12, 'sine', 0.18, -40); noise(0.08, 0.05, 600, 0, null, 'lowpass'); }),
  stumble: play(() => { tone(140, 0.2, 'square', 0.08, -60); noise(0.12, 0.08, 700, 0, null, 'lowpass'); }),
  shield: play(() => { tone(900, 0.35, 'sine', 0.1, -600); noise(0.2, 0.06, 3000); }),
  crash: play(() => { tone(110, 0.6, 'sawtooth', 0.14, -70); noise(0.5, 0.18, 500, 0, null, 'lowpass'); }),
  click: play(() => tone(700, 0.05, 'triangle', 0.05)),
  count: play((n) => tone(n ? 660 : 1320, n ? 0.12 : 0.35, 'triangle', 0.1)),
  whoosh: play(() => noise(0.3, 0.07, 1200, 0, null, 'bandpass')),
  reward: play(() => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.08, 0, i * 0.08))),
};
