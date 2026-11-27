// Synthesised sound effects (Web Audio), no audio files needed.
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('dodgerun.muted') === '1'; } catch { /* ignore */ }

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, dur, type = 'sine', vol = 0.15, slide = 0) {
  if (muted) return;
  const c = ac();
  if (!c) return;
  const t = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  unlock: () => ac(),
  get muted() { return muted; },
  toggle() {
    muted = !muted;
    try { localStorage.setItem('dodgerun.muted', muted ? '1' : '0'); } catch { /* ignore */ }
    return muted;
  },
  coin: () => { tone(1320, 0.08, 'square', 0.05); setTimeout(() => tone(1760, 0.1, 'square', 0.04), 45); },
  diamond: () => { [880, 1175, 1568, 2093].forEach((f, i) => setTimeout(() => tone(f, 0.12, 'triangle', 0.08), i * 55)); },
  power: () => tone(440, 0.35, 'sawtooth', 0.07, 660),
  jump: () => tone(320, 0.18, 'triangle', 0.08, 380),
  slide: () => tone(220, 0.2, 'triangle', 0.06, -120),
  stumble: () => tone(150, 0.18, 'square', 0.08, -60),
  shield: () => tone(600, 0.3, 'sine', 0.1, -400),
  crash: () => { tone(110, 0.5, 'sawtooth', 0.14, -70); tone(70, 0.6, 'square', 0.08, -30); },
  click: () => tone(660, 0.05, 'triangle', 0.05),
  reward: () => { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.16, 'triangle', 0.08), i * 80)); },
};
