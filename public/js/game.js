// Dodge Run: game simulation + scene drawing.
import { mat4, hex } from './engine.js';

export const LANES = [-2.4, 0, 2.4];
const GRAVITY = 32;
const JUMP_V = 11.5;        // peak ~2.1 m
const SUPER_JUMP_V = 15.5;  // peak ~3.75 m: high enough to land on trams
const SLIDE_TIME = 0.75;
const MAX_SPEED = 40;
const STEP = 1 / 120;
const RAMP_LEN = 7;
const POD_H = 2.9;
const JET_Y = 6.6;
const PLAYER = { w: 0.8, d: 0.6, h: 1.8, hSlide: 0.8 };

const C = {
  navy: hex('#0F1D30'), navy2: hex('#172a45'), navy3: hex('#22406a'), ink: hex('#0a1422'),
  gold: hex('#C9A55C'), goldHi: hex('#E8C987'), white: hex('#F4F1EA'), red: hex('#E63946'),
  cyan: hex('#5CE1E6'), blue: hex('#4EA8DE'), lime: hex('#9BE564'), orange: hex('#FF9F1C'),
  asphalt: hex('#3a3d45'), paving: hex('#8e8a84'), curb: hex('#b9b4ab'), steel: hex('#9aa3ad'),
  dark: hex('#15171c'), leaf: hex('#3f6b3a'), trunk: hex('#5a3d2b'), shadow: hex('#000000'),
  hair: hex('#1b120c'), pants: hex('#1a2230'), amber: hex('#FFB347'), purple: hex('#B388FF'),
};
const sc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

const BUILDING_TONES = ['#b8ad9e', '#8a4b3a', '#c9a87a', '#3d5a80', '#1d2f4a', '#d9d4c7', '#6b6f78', '#a35d3d'].map(hex);
const TRAM_STYLES = [
  { body: hex('#1d3557'), stripe: C.gold },
  { body: hex('#e9e4d8'), stripe: C.red },
  { body: hex('#2a9d8f'), stripe: C.white },
  { body: hex('#C9A55C'), stripe: C.navy },
];

export const POWERUPS = {
  magnet: { color: C.red, label: 'Magnet', icon: '🧲' },
  shield: { color: C.blue, label: 'Shield', icon: '🛡️' },
  multiplier: { color: C.lime, label: '2x Score', icon: '✖2' },
  jetpack: { color: C.orange, label: 'Jetpack', icon: '🚀' },
  sneakers: { color: C.purple, label: 'Super Jump', icon: '👟' },
};

const ENV = {
  sun: norm3([-0.38, 0.3, 0.87]),
  sunColor: [2.0, 1.4, 0.88],
  sky: [0.26, 0.3, 0.5],
  ground: [0.2, 0.13, 0.11],
  fog: [0.5, 0.31, 0.25],
  fogDensity: 1 / 160,
};

const TUTORIAL = [
  { row: 0, text: 'Swipe UP to jump', key: '↑', need: 'jump' },
  { row: 1, text: 'Swipe DOWN to slide', key: '↓', need: 'slide' },
  { row: 2, text: 'Swipe LEFT or RIGHT to dodge', key: '← →', need: 'lane' },
  { row: 3, text: 'Run up the ramp to the rooftops!', key: '★', need: null },
];

function norm3(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const ease = (t) => t * t * (3 - 2 * t);

export class Game {
  constructor(renderer, hooks = {}) {
    this.r = renderer;
    this.hooks = hooks;
    this.skin = { body: C.navy, accent: C.gold, skin: hex('#C68B59') };
    this.durations = { magnet: 8, shield: 8, multiplier: 8, jetpack: 8, sneakers: 8 };
    this.quality = 'high';
    this.time = 0;
    this.tex = renderer && renderer.texture && typeof document !== 'undefined' ? makeTextures(renderer) : {};
    this.reset();
    this.state = 'menu';
  }

  // Re-render the billboard textures (e.g. once web fonts have loaded).
  refreshTextures() { if (this.r && this.r.texture && typeof document !== 'undefined') this.tex = makeTextures(this.r); }

  setSkin(colors) { this.skin = { body: hex(colors.body), accent: hex(colors.accent), skin: hex(colors.skin) }; }

  reset() {
    this.rand = rng((Math.random() * 2 ** 31) | 0);
    this.distance = 0; this.speed = 15;
    this.lane = 1; this.prevLane = 1;
    this.x = 0; this.y = 0; this.vy = 0; this.grounded = true;
    this.slide = 0; this.slideQueued = false; this.jetWas = false;
    this.phase = 0;
    this.score = 0; this.coins = 0; this.diamonds = 0;
    this.power = { magnet: 0, shield: 0, multiplier: 0, jetpack: 0, sneakers: 0 };
    this.invincible = 0; this.stumble = 0; this.shake = 0;
    this.obstacles = []; this.coinsList = []; this.gems = []; this.pickups = []; this.particles = []; this.lines = [];
    this.nextRow = 45; this.rowIndex = 0; this._lastRowEnd = 20;
    this.nextGem = 300 + this.rand() * 250;
    this.nextPower = 140 + this.rand() * 100;
    this.revives = 0;
    this.camX = 0; this.camY = 0;
    this.countdown = 0; this.timeScale = 1;
    this.tutorial = false; this.tutStep = 0; this.hint = null; this.hintTimer = 0;
    this.stats = { jumps: 0, slides: 0, dodges: 0, roofs: 0 };
  }

  start({ tutorial = false } = {}) {
    this.reset();
    this.tutorial = tutorial;
    this.state = 'countdown';
    this.countdown = 3;
    this._lastCount = 4;
  }

  get z() { return this.distance; }
  get multiplier() { return this.power.multiplier > 0 ? 2 : 1; }

  // ---------- input ----------
  action(a) {
    if (this.state !== 'running') return;
    const jet = this.power.jetpack > 0;
    // The camera looks down +z, so screen-left is world +x (higher lane index).
    if (a === 'left' && this.lane < 2) { this.prevLane = this.lane; this.lane++; this.stats.dodges++; this._tutorialAction('lane'); }
    else if (a === 'right' && this.lane > 0) { this.prevLane = this.lane; this.lane--; this.stats.dodges++; this._tutorialAction('lane'); }
    else if (a === 'jump' && !jet && this.grounded) {
      this.vy = this.power.sneakers > 0 ? SUPER_JUMP_V : JUMP_V;
      this.grounded = false; this.slide = 0; this.stats.jumps++;
      this.hooks.onJump?.();
      this._tutorialAction('jump');
    } else if (a === 'slide' && !jet) {
      if (!this.grounded) { this.vy = -28; this.slideQueued = true; }
      else { this.slide = SLIDE_TIME; }
      this.stats.slides++;
      this.hooks.onSlide?.();
      this._tutorialAction('slide');
    }
  }

  // ---------- simulation ----------
  update(dt) {
    this.time += dt;
    this._updateParticles(dt);
    if (this.state === 'menu') { this.phase += dt; return; }
    if (this.state === 'countdown') {
      this.countdown -= dt;
      this.phase += dt;
      const n = Math.ceil(this.countdown);
      if (n !== this._lastCount && n > 0) { this._lastCount = n; this.hooks.onCount?.(n); }
      if (this.countdown <= 0) { this.state = 'running'; this.hooks.onCount?.(0); }
      return;
    }
    if (this.state !== 'running') return;
    if (this.hint && !this.hint.need) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this._finishHint();
    }
    // Ease the time scale toward its target (slow motion for tutorial hints).
    const target = this.hint && this.hint.need ? 0.12 : 1;
    this.timeScale += (target - this.timeScale) * Math.min(1, dt * 8);
    let left = Math.min(dt, 0.1) * this.timeScale;
    while (left > 1e-6) {
      const h = Math.min(STEP, left);
      this._step(h);
      left -= h;
      if (this.state !== 'running') break;
    }
  }

  _step(dt) {
    this.speed = Math.min(MAX_SPEED, 15 + 25 * (1 - Math.exp(-this.distance / 2600)));
    if (this.tutorial && this.tutStep < TUTORIAL.length) this.speed = Math.min(this.speed, 16);
    const move = this.speed * dt;
    this.distance += move;
    this.score += move * this.multiplier;
    this.phase += dt * (5 + this.speed * 0.3);

    this.x += (LANES[this.lane] - this.x) * Math.min(1, dt * 17);

    const g = this._groundAt(this.x, this.z);
    if (this.power.jetpack > 0) {
      this.y += (JET_Y - this.y) * Math.min(1, dt * 3);
      this.vy = 0; this.grounded = false; this.slide = 0; this.jetWas = true;
      if (Math.random() < 0.5) this._emit(this.x, this.y + 0.7, this.z - 0.45, C.orange, 1, 'flame');
    } else {
      if (this.jetWas) { this.jetWas = false; this.invincible = Math.max(this.invincible, 1.6); this.vy = 0; }
      if (this.grounded) {
        if (g >= this.y - 0.05) this.y = g;
        else this.grounded = false; // ran off an edge
      }
      if (!this.grounded) {
        this.vy -= GRAVITY * dt;
        this.y += this.vy * dt;
        if (this.vy <= 0 && this.y <= g && (g - this.y < 0.8 || this.y <= 0)) {
          const impact = -this.vy;
          this.y = g; this.vy = 0; this.grounded = true;
          if (g > 0.5) this.stats.roofs++;
          if (this.slideQueued) { this.slide = SLIDE_TIME; this.slideQueued = false; }
          if (impact > 6) { this._emit(this.x, this.y + 0.05, this.z, C.paving, 8, 'dust'); this.hooks.onLand?.(); }
        }
        if (this.y < 0) { this.y = 0; this.vy = 0; this.grounded = true; }
      }
    }
    if (this.slide > 0) this.slide -= dt;
    for (const k in this.power) if (this.power[k] > 0) this.power[k] = Math.max(0, this.power[k] - dt);
    if (this.invincible > 0) this.invincible -= dt;
    if (this.stumble > 0) this.stumble -= dt;
    if (this.shake > 0) this.shake -= dt;

    if (this.tutorial) this._tutorialCheck();
    this._collide();
    this._collect(dt);
    this._spawn();
    this._cull();
    this._speedLines();
  }

  // Height of the surface under the player: road, ramp or tram roof.
  _groundAt(x, z) {
    let g = 0;
    for (const o of this.obstacles) {
      if (o.type !== 'pod' || o.dead) continue;
      if (z > o.z + o.d + 0.3 || z < o.z - (o.ramp ? RAMP_LEN : 0.3)) continue;
      if (Math.abs(x - LANES[o.lane]) > 1.0) continue;
      if (z >= o.z - 0.3) g = Math.max(g, POD_H);
      else g = Math.max(g, ((z - (o.z - RAMP_LEN)) / RAMP_LEN) * POD_H);
    }
    return g;
  }

  _playerBox() {
    const h = this.slide > 0 ? PLAYER.hSlide : PLAYER.h;
    return { x0: this.x - PLAYER.w / 2, x1: this.x + PLAYER.w / 2, y0: this.y, y1: this.y + h, z0: this.z - PLAYER.d / 2, z1: this.z + PLAYER.d / 2 };
  }

  _collide() {
    if (this.invincible > 0 || this.power.jetpack > 0) return;
    const p = this._playerBox();
    for (const o of this.obstacles) {
      if (o.dead || o.z > p.z1 + 0.1 || o.z + o.d < p.z0) continue;
      if (o.type === 'pod' && p.y0 >= POD_H - 0.45) continue; // running on the roof
      const ox = LANES[o.lane];
      if (p.x1 <= ox - o.w / 2 || p.x0 >= ox + o.w / 2 || p.y1 <= o.y0 || p.y0 >= o.y0 + o.h) continue;
      if (Math.abs(this.x - ox) > 0.65 && this.prevLane !== this.lane) {
        this.lane = this.prevLane;
        this.shake = 0.3;
        if (this.stumble > 0) return this._crash(o);
        this.stumble = 4;
        this.hooks.onStumble?.();
        return;
      }
      return this._crash(o);
    }
  }

  _crash(o) {
    if (this.power.shield > 0 || (this.tutorial && this.tutStep < TUTORIAL.length)) {
      if (this.power.shield > 0) this.power.shield = 0;
      o.dead = true;
      this.invincible = 1;
      this.shake = 0.35;
      this._emit(LANES[o.lane], 1.2, o.z, C.blue, 26, 'spark');
      this.hooks.onShieldBreak?.();
      return;
    }
    this.state = 'dead';
    this.shake = 0.6;
    this._emit(this.x, 1, this.z + 0.5, C.gold, 30, 'spark');
    this._emit(this.x, 0.5, this.z + 0.5, C.paving, 14, 'dust');
    this.hooks.onCrash?.();
  }

  revive() {
    for (const o of this.obstacles) if (o.z < this.z + 45 && o.z + o.d > this.z - 3) o.dead = true;
    this.invincible = 2.5;
    this.stumble = 0; this.slide = 0; this.vy = 0;
    this.y = this._groundAt(LANES[this.lane], this.z); this.grounded = true;
    this.x = LANES[this.lane];
    this.revives++;
    this.state = 'running';
  }

  _collect(dt) {
    const pcy = this.y + (this.slide > 0 ? 0.4 : 0.9);
    const mag = this.power.magnet > 0;
    for (const c of this.coinsList) {
      if (c.taken) continue;
      const dz = c.z - this.z;
      if (dz > 16) break; // sorted roughly by z
      if (mag && dz > -1 && dz < 15) {
        const k = Math.min(1, dt * 11);
        c.x += (this.x - c.x) * k; c.y += (pcy - c.y) * k; c.z += (this.z - c.z) * k * 0.6;
      }
      if (Math.abs(c.z - this.z) < 0.9 && Math.abs(c.x - this.x) < 0.95 && Math.abs(c.y - pcy) < 1.3) {
        c.taken = true;
        this.coins++;
        this.score += 5 * this.multiplier;
        this._emit(c.x, c.y, c.z, C.goldHi, 3, 'spark');
        this.hooks.onCoin?.();
      }
    }
    for (const g of this.gems) {
      if (g.taken) continue;
      if (Math.abs(g.z - this.z) < 1 && Math.abs(g.x - this.x) < 1 && Math.abs(g.y - pcy) < 1.5) {
        g.taken = true;
        this.diamonds++;
        this._emit(g.x, g.y, g.z, C.cyan, 16, 'spark');
        this.hooks.onDiamond?.(g);
      }
    }
    for (const u of this.pickups) {
      if (u.taken) continue;
      if (Math.abs(u.z - this.z) < 1.1 && Math.abs(u.x - this.x) < 1 && Math.abs(u.y - pcy) < 1.5) {
        u.taken = true;
        const dur = this.durations[u.kind] || 8;
        this.power[u.kind] = dur;
        if (u.kind === 'jetpack') { this.invincible = Math.max(this.invincible, 0.6); this._skyCoins(dur); }
        this._emit(u.x, u.y, u.z, POWERUPS[u.kind].color, 18, 'spark');
        this.hooks.onPowerup?.(u.kind, u);
      }
    }
  }

  // A trail of coins in the sky for the jetpack ride.
  _skyCoins(dur) {
    let lane = this.lane;
    const end = this.z + this.speed * dur * 0.85;
    for (let z = this.z + 14, i = 0; z < end; z += 3, i++) {
      if (i % 12 === 11) lane = Math.max(0, Math.min(2, lane + (this.rand() < 0.5 ? -1 : 1)));
      this.coinsList.push({ x: LANES[lane], y: JET_Y + 0.9, z });
    }
    this.coinsList.sort((a, b) => a.z - b.z);
  }

  // ---------- tutorial ----------
  _tutorialCheck() {
    if (this.hint || this.tutStep >= TUTORIAL.length) return;
    const step = TUTORIAL[this.tutStep];
    const o = this.obstacles.find((q) => q.tutRow === step.row && !q.dead && (step.need !== 'lane' || q.lane === this.lane));
    if (!o) {
      // Player already dodged the tutorial pod's lane: count it as done.
      if (step.need === 'lane' && this.obstacles.some((q) => q.tutRow === step.row && q.z < this.z + 30)) { this.tutStep++; }
      return;
    }
    if (o.z - this.z < (step.need ? 9 : 14)) {
      this.hint = step;
      this.hintTimer = 2.2;
      this.hooks.onHint?.(step);
    }
  }

  _tutorialAction(kind) {
    if (this.hint && this.hint.need === kind) this._finishHint();
  }

  _finishHint() {
    this.hint = null;
    this.tutStep++;
    this.hooks.onHint?.(null);
    if (this.tutStep >= TUTORIAL.length) { this.tutorial = false; this.hooks.onTutorialDone?.(); }
  }

  // ---------- level generation ----------
  _spawn() {
    const horizon = this.z + 170;
    while (this.nextRow < horizon) this._row();
  }

  _row() {
    const R = this.rand;
    const z = this.nextRow;
    const diff = Math.min(1, z / 5000);
    const row = this.rowIndex++;
    let types;
    let ramps = [false, false, false];
    if (this.tutorial && row < 4) {
      types = [['low', 'low', 'low'], ['high', 'high', 'high'], ['empty', 'pod', 'empty'], ['pod', 'pod', 'pod']][row];
      if (row === 3) ramps = [true, true, true];
    } else {
      const w = { empty: 0.42 - 0.18 * diff, low: 0.2, high: 0.17 + 0.04 * diff, pod: 0.21 + 0.2 * diff };
      const pick = () => {
        let r = R() * (w.empty + w.low + w.high + w.pod);
        for (const k of ['empty', 'low', 'high', 'pod']) if ((r -= w[k]) < 0) return k;
        return 'empty';
      };
      types = [pick(), pick(), pick()];
      if (types.every((t) => t === 'pod')) {
        // A full wall of trams is fine as long as at least one has a ramp.
        if (R() < 0.5) types[(R() * 3) | 0] = R() < 0.5 ? 'empty' : 'low';
        else ramps[(R() * 3) | 0] = true;
      }
      if (types.every((t) => t === 'empty')) types[(R() * 3) | 0] = R() < 0.5 ? 'low' : 'high';
      types.forEach((t, i) => { if (t === 'pod' && R() < 0.38) ramps[i] = true; });
    }

    let rowEnd = z + 0.5;
    types.forEach((t, lane) => {
      const base = { lane, z, tutRow: this.tutorial ? row : -1 };
      if (t === 'low') this.obstacles.push({ ...base, type: 'low', d: 0.5, w: 2.0, y0: 0, h: 0.95 });
      if (t === 'high') this.obstacles.push({ ...base, type: 'high', d: 0.5, w: 2.0, y0: 1.15, h: 1.7 });
      if (t === 'pod') {
        const len = this.tutorial && row < 4 ? 14 : 8 + R() * (6 + 10 * diff);
        const o = { ...base, type: 'pod', d: len, w: 2.1, y0: 0, h: POD_H, style: (R() * TRAM_STYLES.length) | 0, ramp: ramps[lane], seed: R() * 100 };
        this.obstacles.push(o);
        rowEnd = Math.max(rowEnd, z + len);
        if (o.ramp && R() < 0.75) {
          for (let k = 1; k <= 2; k++) this.coinsList.push({ x: LANES[lane], y: (k / 3) * POD_H + 1, z: z - RAMP_LEN + (k / 3) * RAMP_LEN });
          for (let cz = z + 1; cz < z + len - 0.5; cz += 3) this.coinsList.push({ x: LANES[lane], y: POD_H + 1, z: cz });
        }
      }
    });

    const gapMul = this.tutorial && row < 4 ? 1.6 : 1;
    const gap = Math.max(15, this.speed * (1.45 - 0.6 * diff)) * gapMul;
    const prevEnd = this._lastRowEnd;
    const free = types.map((t, i) => (t !== 'pod' ? i : -1)).filter((i) => i >= 0);
    const freeLane = () => (free.length ? free[(R() * free.length) | 0] : 1);

    if (free.length && R() < 0.8) {
      const lane = freeLane();
      const x = LANES[lane];
      for (let cz = prevEnd + 3; cz < z - 3; cz += 3) this.coinsList.push({ x, y: 1, z: cz });
      if (types[lane] === 'low') for (let k = -2; k <= 2; k++) this.coinsList.push({ x, y: 2.3 - k * k * 0.22, z: z + k * 1.6 });
      else if (types[lane] === 'high') for (let k = -1; k <= 1; k++) this.coinsList.push({ x, y: 0.5, z: z + k * 1.4 });
    }

    const mid = (prevEnd + z) / 2;
    if (free.length && z - prevEnd > 8 && !(this.tutorial && row < 4)) {
      if (mid > this.nextGem) {
        this.gems.push({ x: LANES[freeLane()], y: 1.2, z: mid });
        this.nextGem = mid + 320 + R() * 300;
      } else if (mid > this.nextPower) {
        const kinds = ['magnet', 'magnet', 'shield', 'multiplier', 'multiplier', 'jetpack', 'sneakers'];
        this.pickups.push({ kind: kinds[(R() * kinds.length) | 0], x: LANES[freeLane()], y: 1.2, z: mid });
        this.nextPower = mid + 190 + R() * 170;
      }
    }

    this._lastRowEnd = rowEnd;
    this.nextRow = rowEnd + gap;
    this.coinsList.sort((a, b) => a.z - b.z);
  }

  _cull() {
    if ((this._cullTick = (this._cullTick || 0) + 1) % 30 !== 0) return;
    const zc = this.z - 14;
    const keep = (a) => a.filter((o) => o.z + (o.d || 0) > zc && !(o.taken && o.z < this.z + 1));
    this.obstacles = keep(this.obstacles);
    this.coinsList = keep(this.coinsList);
    this.gems = keep(this.gems);
    this.pickups = keep(this.pickups);
    this.lines = this.lines.filter((l) => l.z > this.z - 6);
  }

  _speedLines() {
    const fast = this.power.jetpack > 0 || this.speed > 27;
    if (!fast || this.lines.length > 36 || Math.random() > 0.35) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.lines.push({ x: side * (1.5 + Math.random() * 4), y: 0.6 + Math.random() * (this.power.jetpack > 0 ? 9 : 4.5), z: this.z + 18 + Math.random() * 20, len: 2 + Math.random() * 3 });
  }

  // ---------- particles ----------
  _emit(x, y, z, color, n, kind) {
    for (let i = 0; i < n && this.particles.length < 160; i++) {
      const a = Math.random() * Math.PI * 2, s = kind === 'dust' ? 1 + Math.random() * 2 : 2 + Math.random() * 5;
      const up = kind === 'dust' ? Math.random() * 1.5 : kind === 'flame' ? -3 - Math.random() * 3 : 2 + Math.random() * 5;
      this.particles.push({
        x, y, z, kind, color,
        vx: Math.cos(a) * s * (kind === 'flame' ? 0.15 : 1), vy: up,
        vz: Math.sin(a) * s * (kind === 'flame' ? 0.15 : 1) + (kind === 'flame' ? 0 : this.speed * 0.55),
        life: kind === 'flame' ? 0.25 : 0.45 + Math.random() * 0.35, max: 0.8,
      });
    }
  }
  _updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.vy -= (p.kind === 'dust' ? 3 : p.kind === 'flame' ? 0 : 16) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.kind === 'flame') p.z += this.speed * dt * 0.9;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  // ---------- drawing ----------
  render() {
    const r = this.r;
    const z = this.z;
    const c = r.canvas;
    const portrait = Math.max(0, Math.min(1, (1 - c.clientWidth / Math.max(1, c.clientHeight)) * 1.6));
    const jet = this.power.jetpack > 0 ? 1 : 0;
    // Frame-rate independent camera smoothing.
    const fdt = Math.min(0.1, Math.max(0, this.time - (this._lastRender ?? this.time)));
    this._lastRender = this.time;
    this.camX += (this.x * 0.55 - this.camX) * (1 - Math.exp(-fdt * 8));
    this.camY += (this.y - this.camY) * (1 - Math.exp(-fdt * (jet ? 3.5 : 6)));
    let sx = 0, sy = 0;
    if (this.shake > 0) { sx = (Math.random() - 0.5) * this.shake; sy = (Math.random() - 0.5) * this.shake; }

    const land = c.clientWidth / Math.max(1, c.clientHeight) > 1.15;
    const camH = 3.6 + portrait * 1.5, camBack = 6.6 + portrait * 1.8 + jet * 1.2;
    const runEye = [this.camX + sx, camH + this.camY * 0.82 + sy, z - camBack];
    const runTarget = [this.camX * 0.8, 1.3 + this.camY * 0.8, z + 9];
    // Menu: camera in front of the runner, slowly orbiting. Landscape puts the runner
    // to the right of the logo; portrait puts it below the logo.
    const orbit = Math.sin(this.time * 0.35) * 0.6;
    const menuEye = land ? [this.x - 0.4 + orbit, 1.6, z + 5.4] : [this.x + 0.8 + orbit, 1.55, z + 4.6 + portrait * 0.6];
    const menuTarget = land ? [this.x - 1.9, 1.25, z] : [this.x + 0.1, 1.35 + portrait * 0.55, z];
    let eye = runEye, target = runTarget;
    if (this.state === 'menu') { eye = menuEye; target = menuTarget; }
    else if (this.state === 'countdown') {
      const k = ease(Math.min(1, Math.max(0, (3 - this.countdown) / 2.2)));
      eye = lerp3(menuEye, runEye, k); target = lerp3(menuTarget, runTarget, k);
    }
    const fov = 1.0 + Math.max(0, this.speed - 15) / 25 * 0.12 + jet * 0.08;
    r.begin({ eye, target, fov, env: ENV, time: this.time });

    this._drawTrack(z);
    this._drawCity(z);
    this._drawObstacles(z);
    this._drawPickups(z);
    this._drawPlayer();
    this._drawFx();
    r.end();
  }

  _drawTrack(z) {
    const r = this.r;
    const start = Math.floor((z - 20) / 40) * 40;
    const far = z + 200;
    for (let k = start; k < far; k += 40) {
      r.draw('box', 0, -0.25, k + 20, 7.6, 0.5, 40.02, C.asphalt, ROAD);
      for (const s of [-1, 1]) {
        r.draw('box', s * 5.55, 0.05, k + 20, 3.5, 0.3, 40.02, C.paving, PAVE);
        r.draw('box', s * 3.85, 0.1, k + 20, 0.22, 0.32, 40.02, C.curb, { spec: 0.15 });
      }
    }
  }

  _drawCity(z) {
    const r = this.r;
    const hi = this.quality === 'high';
    const i0 = Math.floor((z - 25) / 14);
    for (let i = i0; i < i0 + 16; i++) {
      const bz = i * 14 + 7;
      for (const s of [-1, 1]) {
        const id = i * 2 + (s > 0 ? 1 : 0);
        const hs = hash(id);
        const h = 9 + hs * 26, w = 6 + hash(id + 0.5) * 4, dep = 12.6;
        const x = s * (7.4 + w / 2);
        const tone = BUILDING_TONES[Math.floor(hash(id + 9) * BUILDING_TONES.length)];
        r.draw('box', x, h / 2, bz, w, h, dep, tone, { mat: 2, seed: id % 97, spec: 0.1 });
        // cornice + roof
        r.draw('box', x, h + 0.15, bz, w + 0.4, 0.3, dep + 0.2, sc(tone, 0.7), { spec: 0.1 });
        // street-level awning
        if (hash(id + 3) > 0.45) {
          const aw = [C.red, C.navy3, hex('#2a9d8f'), C.gold][Math.floor(hash(id + 4) * 4)];
          r.draw('box', s * 7.0, 2.6, bz, 0.9, 0.12, 8, aw, { spec: 0.3 }, 0, 0, s * 0.25);
        }
        if (!hi) continue;
        const roof = hash(id + 7);
        if (roof > 0.72) {
          r.draw('cylinder', x, h + 1.4, bz + 2, 1.6, 2.2, 1.6, hex('#6b4f3a'), { spec: 0.1 });
          r.draw('box', x, h + 2.6, bz + 2, 1.7, 0.15, 1.7, C.dark);
        } else if (roof > 0.45) {
          r.draw('cylinder', x, h + 2.5, bz, 0.08, 5, 0.08, C.steel);
          if (Math.sin(this.time * 3 + id) > 0) r.glow(x, h + 5, bz, 0.9, [1, 0.15, 0.1], 1.4);
        }
      }
    }
    // Street lamps and trees on the pavements.
    const l0 = Math.floor((z - 10) / 25);
    for (let i = l0; i < l0 + 8; i++) {
      const lz = i * 25;
      for (const s of [-1, 1]) {
        const lx = s * 4.4;
        r.draw('cylinder', lx, 3, lz, 0.14, 6, 0.14, C.dark, { spec: 0.6 });
        r.draw('box', lx - s * 0.6, 5.95, lz, 1.3, 0.1, 0.14, C.dark, { spec: 0.6 });
        r.draw('box', lx - s * 1.15, 5.85, lz, 0.45, 0.12, 0.3, C.goldHi, { em: [1, 0.85, 0.6] });
        r.glow(lx - s * 1.15, 5.7, lz, 3.2, [1, 0.72, 0.4], 0.65);
        if (hi) {
          const tz = lz + 12.5, tx = s * 5.9;
          r.draw('cylinder', tx, 1.2, tz, 0.22, 2.4, 0.22, C.trunk);
          r.draw('sphere', tx, 3.1, tz, 2.2, 2.0, 2.2, C.leaf, FOLIAGE);
          r.draw('sphere', tx + s * 0.3, 3.9, tz + 0.4, 1.5, 1.4, 1.5, sc(C.leaf, 1.15), FOLIAGE);
          r.draw('box', tx, 0.35, tz, 1.3, 0.5, 1.3, C.curb);
        }
      }
    }
    // Roadside billboards (Sayf & Co. brands).
    const b0 = Math.floor((z - 10) / 160);
    for (let i = b0; i < b0 + 3; i++) {
      const bz = i * 160 + 80;
      if (bz < z - 10) continue;
      const s = i % 2 ? 1 : -1;
      const tex = this.tex.boards ? this.tex.boards[((i % 3) + 3) % 3] : null;
      const bx = s * 6.1;
      r.draw('cylinder', bx, 3.6, bz + 0.3, 0.25, 7.2, 0.25, C.dark, { spec: 0.6 });
      r.draw('box', bx, 8.4, bz + 0.15, 8.4, 4.4, 0.3, C.dark, { spec: 0.4 }, 0, s * 0.45, 0);
      r.draw('quad', bx, 8.4, bz, 8, 4, 1, C.white, { mat: tex ? 4 : 0, tex, spec: 0.3 }, 0, s * 0.45, 0);
      r.glow(bx - s * 1.2, 8.4, bz - 1, 6, [1, 0.8, 0.5], 0.25);
    }
    // Gold gateway arch every 400 m.
    const a0 = Math.ceil((z - 10) / 400) * 400 + 200;
    for (let az = a0 - 400; az < z + 200; az += 400) {
      if (az < z - 10) continue;
      for (const s of [-1, 1]) r.draw('rbox', s * 4.6, 3.6, az, 0.8, 7.2, 0.8, C.gold, { spec: 0.9 });
      r.draw('rbox', 0, 7.5, az, 10, 1.2, 0.9, C.gold, { spec: 0.9 });
      if (this.tex.arch) r.draw('quad', 0, 7.5, az - 0.47, 7.5, 1.0, 1, C.white, { mat: 4, tex: this.tex.arch });
      for (const s of [-1, 1]) r.glow(s * 4.6, 7.3, az - 0.6, 3, [1, 0.8, 0.45], 0.6);
    }
  }

  _drawObstacles(z) {
    const r = this.r;
    for (const o of this.obstacles) {
      if (o.dead || o.z > z + 190 || o.z + o.d < z - 12) continue;
      const x = LANES[o.lane];
      if (o.type === 'low') {
        const bz = o.z + 0.25;
        for (const sx of [-0.78, 0.78]) {
          r.draw('box', x + sx, 0.4, bz, 0.1, 0.8, 0.1, C.steel, { spec: 0.6 });
          r.draw('box', x + sx, 0.03, bz, 0.12, 0.06, 0.6, C.dark);
        }
        r.draw('rbox', x, 0.68, bz, 1.95, 0.42, 0.12, C.white, { spec: 0.5 });
        for (let k = -2; k <= 2; k++) r.draw('box', x + k * 0.38, 0.68, bz - 0.065, 0.17, 0.4, 0.01, C.red, { spec: 0.5 }, 0, 0, 0.6);
        const blink = Math.sin(this.time * 8 + o.z) > 0;
        r.draw('sphere', x + 0.78, 0.98, bz, 0.16, 0.16, 0.16, C.amber, { em: blink ? [1, 0.6, 0.1] : [0.2, 0.1, 0] });
        if (blink) r.glow(x + 0.78, 0.98, bz - 0.1, 1.3, [1, 0.55, 0.1], 0.9);
      } else if (o.type === 'high') {
        const bz = o.z + 0.25;
        for (const sx of [-1, 1]) r.draw('rbox', x + sx * 1.0, 1.45, bz, 0.16, 2.9, 0.16, C.steel, { spec: 0.6 });
        r.draw('rbox', x, 1.85, bz, 2.1, 0.75, 0.22, C.dark, { spec: 0.4 });
        for (let k = -2; k <= 2; k++) r.draw('box', x + k * 0.38, 1.85, bz - 0.12, 0.13, 0.55, 0.01, C.amber, { em: [0.8, 0.5, 0.05] }, 0, 0, 0.6);
        r.glow(x, 1.85, bz - 0.3, 2.2, [1, 0.6, 0.15], 0.25);
      } else {
        this._drawTram(o, x);
      }
    }
  }

  _drawTram(o, x) {
    const r = this.r;
    const st = TRAM_STYLES[o.style];
    const cz = o.z + o.d / 2, len = o.d;
    // soft contact shadow
    r.draw('box', x, 0.012, cz, 2.5, 0.01, len + 0.6, C.shadow, { alpha: 0.45 });
    r.draw('box', x, 0.35, cz, 1.8, 0.45, len - 0.8, C.dark, { spec: 0.2 });
    for (const wz of [o.z + 1.4, o.z + len - 1.4]) for (const s of [-1, 1]) {
      r.draw('cylinder', x + s * 0.8, 0.36, wz, 0.62, 0.18, 0.62, C.steel, { spec: 0.8 }, 0, 0, Math.PI / 2);
    }
    r.draw('rbox', x, 1.65, cz, 2.0, 2.5, len, st.body, { mat: 5, spec: 0.8, rim: 0.3 });
    r.draw('box', x, 2.05, cz + 0.1, 2.03, 0.7, len - 1.4, C.dark, { mat: 7, seed: o.seed });
    r.draw('box', x, 1.15, cz, 2.03, 0.12, len - 0.3, st.stripe, { spec: 0.8, em: sc(st.stripe, 0.15) });
    r.draw('rbox', x, POD_H + 0.02, cz, 1.6, 0.12, len - 0.6, C.steel, { spec: 0.7 });
    // front: windscreen, destination sign and lights
    r.draw('box', x, 2.05, o.z - 0.01, 1.6, 0.8, 0.06, C.dark, { mat: 7, seed: o.seed + 3 });
    r.draw('box', x, 2.62, o.z - 0.02, 1.2, 0.2, 0.05, C.ink, { em: [1, 0.6, 0.15] });
    for (const s of [-0.68, 0.68]) {
      r.draw('sphere', x + s, 0.85, o.z - 0.02, 0.24, 0.24, 0.1, C.white, { em: [1.1, 1, 0.85] });
      r.glow(x + s, 0.85, o.z - 0.25, 2.4, [1, 0.92, 0.75], 0.7);
    }
    if (o.ramp) {
      const rz = o.z - RAMP_LEN / 2;
      r.draw('ramp', x, 0, rz, 1.9, POD_H, RAMP_LEN, hex('#4a4f58'), { mat: 5, spec: 0.5 });
      for (const s of [-1, 1]) r.draw('box', x + s * 0.98, POD_H / 2, rz, 0.08, 0.08, RAMP_LEN * 1.07, C.amber, { em: [0.6, 0.35, 0.05] }, Math.atan2(-POD_H, RAMP_LEN));
    }
  }

  _drawPickups(z) {
    const r = this.r, t = this.time;
    for (const c of this.coinsList) {
      if (c.taken) continue;
      if (c.z > z + 130) break;
      if (c.z < z - 4) continue;
      r.draw('coin', c.x, c.y, c.z, 0.72, 0.13, 0.72, C.gold, { spec: 1.2, em: [0.25, 0.17, 0.04], rim: 0.6 }, Math.PI / 2, t * 4 + c.z * 0.3, 0);
      if (c.z < z + 60) r.glow(c.x, c.y, c.z, 1.1, [1, 0.75, 0.3], 0.18);
    }
    for (const g of this.gems) {
      if (g.taken || g.z > z + 170) continue;
      const y = g.y + Math.sin(t * 3) * 0.15;
      r.draw('gem', g.x, y, g.z, 0.95, 0.95, 0.95, C.cyan, { spec: 1.6, em: [0.05, 0.35, 0.4], rim: 1 }, 0, t * 2.2, 0);
      r.glow(g.x, y, g.z, 2.6, [0.35, 0.95, 1], 0.7);
    }
    for (const u of this.pickups) {
      if (u.taken || u.z > z + 170) continue;
      const col = POWERUPS[u.kind].color;
      const y = u.y + Math.sin(t * 3 + 1) * 0.15;
      r.draw('sphere', u.x, y, u.z, 0.95, 0.95, 0.95, col, { spec: 1.2, em: sc(col, 0.35), alpha: 0.55, rim: 1 });
      this._icon(u.kind, u.x, y, u.z, t);
      r.draw('cylinder', u.x, y, u.z, 1.35, 0.05, 1.35, C.white, { em: [0.6, 0.6, 0.6] }, t * 2, t * 3, 0);
      r.glow(u.x, y, u.z, 2.8, col, 0.8);
    }
  }

  _icon(kind, x, y, z, t) {
    const r = this.r, w = C.white, o = { em: [0.5, 0.5, 0.5], spec: 1 };
    if (kind === 'magnet') {
      r.draw('box', x - 0.15, y, z, 0.1, 0.4, 0.1, C.red, o, 0, t, 0); r.draw('box', x + 0.15, y, z, 0.1, 0.4, 0.1, C.red, o, 0, t, 0);
      r.draw('box', x, y - 0.18, z, 0.4, 0.1, 0.1, C.red, o, 0, t, 0);
    } else if (kind === 'shield') r.draw('octahedron', x, y, z, 0.45, 0.45, 0.45, w, o, 0, t, 0);
    else if (kind === 'multiplier') r.draw('rbox', x, y, z, 0.35, 0.35, 0.35, w, o, t, t, 0);
    else if (kind === 'jetpack') { r.draw('capsule', x - 0.12, y, z, 0.18, 0.5, 0.18, w, o); r.draw('capsule', x + 0.12, y, z, 0.18, 0.5, 0.18, w, o); }
    else if (kind === 'sneakers') r.draw('rbox', x, y, z, 0.25, 0.18, 0.45, w, o, 0, t, 0);
  }

  _drawFx() {
    const r = this.r;
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.max);
      if (p.kind === 'dust') r.draw('sphere', p.x, p.y, p.z, 0.35 * (1.6 - a), 0.25, 0.35 * (1.6 - a), C.paving, { alpha: a * 0.5 });
      else if (p.kind === 'flame') r.glow(p.x, p.y, p.z, 0.55, [1, 0.45, 0.1], a * 0.7);
      else r.glow(p.x, p.y, p.z, 0.45 * (0.5 + a), p.color, 0.9 * a);
    }
    for (const l of this.lines) r.draw('box', l.x, l.y, l.z, 0.03, 0.03, l.len, C.white, { em: [1, 1, 1], alpha: 0.35 });
  }

  _drawPlayer() {
    const r = this.r;
    const running = this.state === 'running';
    if (this.invincible > 0 && running && Math.floor(this.time * 12) % 2 === 0) return;
    const S = this.skin;
    const menu = this.state === 'menu' || this.state === 'countdown';
    const dead = this.state === 'dead' || this.state === 'over';
    const jet = this.power.jetpack > 0;
    const air = !this.grounded && !jet;
    const sl = this.slide > 0 ? Math.min(1, (SLIDE_TIME - this.slide) * 8, this.slide * 8) : 0;
    const ph = this.phase * (menu ? 1 : 1);
    const run = !menu && !dead;
    const sw = run ? Math.sin(ph) : 0;
    const bob = run && !air && !jet ? Math.abs(Math.cos(ph)) * 0.07 : menu ? Math.sin(this.time * 2) * 0.015 : 0;
    const lean = (LANES[this.lane] - this.x) * -0.12;

    let pitch = run ? 0.12 : 0, rootY = this.y + bob;
    if (sl) pitch = -1.25 * sl;
    if (dead) { pitch = -1.45; rootY = this.y + 0.15; }
    const root = mat4.compose(mat4.create(), this.x, rootY, this.z, pitch, menu ? Math.sin(this.time * 0.6) * 0.25 : 0, lean);

    const T = mat4.create();
    const node = (parent, x, y, z, rx = 0, ry = 0, rz = 0) => mat4.multiply(mat4.create(), parent, mat4.compose(T, x, y, z, rx, ry, rz));
    const part = (parent, mesh, x, y, z, sx, sy, sz, color, o = BODY, rx = 0, ry = 0, rz = 0) =>
      r.drawM(mesh, mat4.multiply(mat4.create(), parent, mat4.compose(T, x, y, z, rx, ry, rz, sx, sy, sz)), color, o);

    // pose
    let thighL, thighR, kneeL, kneeR, armL, armR, elbow = -1.35, armOut = 0.12;
    if (menu) {
      thighL = thighR = 0; kneeL = kneeR = 0.06; armL = armR = 0.05 + Math.sin(this.time * 2) * 0.03; elbow = -0.25; armOut = 0.18;
    } else if (dead) {
      thighL = -0.4; thighR = 0.2; kneeL = 0.6; kneeR = 0.3; armL = -2.4; armR = -2.0; elbow = -0.4; armOut = 0.6;
    } else if (jet) {
      thighL = -0.25; thighR = 0.15; kneeL = 0.7; kneeR = 0.5; armL = armR = -0.35; elbow = -0.9;
    } else if (air) {
      const up = this.vy > 0;
      thighL = up ? -1.25 : -0.6; thighR = up ? -0.2 : -0.1; kneeL = up ? 1.7 : 0.6; kneeR = up ? 0.9 : 0.4;
      armL = -2.6; armR = -0.6; elbow = -0.6; armOut = 0.35;
    } else if (sl) {
      thighL = thighR = -1.1; kneeL = kneeR = 0.25; armL = armR = -0.6; elbow = -0.6;
    } else {
      thighL = -sw * 0.95; thighR = sw * 0.95;
      kneeL = 0.2 + Math.max(0, Math.sin(ph + 1.5)) * 1.7;
      kneeR = 0.2 + Math.max(0, Math.sin(ph + 1.5 + Math.PI)) * 1.7;
      armL = sw * 0.9; armR = -sw * 0.9;
    }

    const hips = node(root, 0, 0.95, 0, run ? 0.08 : 0);
    const pants = sc(S.body, 0.55);
    // legs
    for (const [side, thigh, knee] of [[-1, thighL, kneeL], [1, thighR, kneeR]]) {
      const hip = node(hips, side * 0.15, 0, 0, thigh);
      part(hip, 'capsule', 0, -0.22, 0, 0.22, 0.5, 0.22, pants);
      const kn = node(hip, 0, -0.44, 0, knee);
      part(kn, 'capsule', 0, -0.22, 0, 0.19, 0.5, 0.19, pants);
      const shoeCol = this.power.sneakers > 0 ? C.purple : S.accent;
      part(kn, 'rbox', 0, -0.47, 0.07, 0.21, 0.15, 0.36, shoeCol, { spec: 0.6, rim: 0.6, em: this.power.sneakers > 0 ? sc(C.purple, 0.5) : undefined });
      part(kn, 'box', 0, -0.545, 0.07, 0.215, 0.03, 0.37, C.white, { spec: 0.2 });
    }
    // torso (hoodie) + details
    const chest = node(hips, 0, 0.0, 0, run ? 0.1 : 0);
    part(chest, 'capsule', 0, 0.36, 0, 0.6, 0.78, 0.38, S.body);
    part(chest, 'rbox', 0, 0.36, -0.185, 0.46, 0.08, 0.03, S.accent, { spec: 0.5, em: sc(S.accent, 0.25) });
    part(chest, 'rbox', 0, 0.36, 0.185, 0.2, 0.2, 0.03, S.accent, { spec: 0.5, em: sc(S.accent, 0.2) });
    if (jet) {
      for (const s of [-1, 1]) {
        part(chest, 'capsule', s * 0.15, 0.45, -0.3, 0.2, 0.55, 0.2, C.steel, { spec: 1 });
        r.glow(...worldPos(chest, s * 0.15, 0.05, -0.32), 0.9, [1, 0.5, 0.12], 0.7);
      }
    } else {
      part(chest, 'rbox', 0, 0.42, -0.25, 0.42, 0.48, 0.16, sc(S.accent, 0.6), { spec: 0.3 });
    }
    // head
    const head = node(chest, 0, 0.88, 0);
    part(head, 'sphere', 0, 0, 0, 0.44, 0.47, 0.44, S.skin, { spec: 0.35, rim: 0.8 });
    part(head, 'sphere', 0, 0.07, -0.03, 0.47, 0.38, 0.46, C.hair, { spec: 0.4 });
    part(head, 'sphere', 0, 0.13, 0, 0.48, 0.3, 0.48, S.accent, { spec: 0.5 });
    part(head, 'rbox', 0, 0.12, 0.22, 0.36, 0.05, 0.24, S.accent, { spec: 0.5 }, -0.1);
    for (const s of [-1, 1]) part(head, 'sphere', s * 0.09, -0.01, 0.2, 0.07, 0.08, 0.04, C.ink, { spec: 1 });
    part(head, 'sphere', 0, -0.11, 0.2, 0.1, 0.03, 0.03, sc(S.skin, 0.6));
    // arms
    for (const [side, arm] of [[-1, armL], [1, armR]]) {
      const sh = node(chest, side * 0.36, 0.64, 0, arm, 0, side * armOut);
      part(sh, 'capsule', 0, -0.17, 0, 0.18, 0.42, 0.18, S.body);
      const el = node(sh, 0, -0.34, 0, elbow);
      part(el, 'capsule', 0, -0.15, 0, 0.15, 0.36, 0.15, S.body);
      part(el, 'sphere', 0, -0.34, 0, 0.15, 0.15, 0.15, S.skin, { spec: 0.3 });
    }

    // shadow on whatever surface is below
    const g = this._groundAt(this.x, this.z);
    const hgt = Math.max(0, this.y - g);
    const s = Math.max(0.3, 1 - hgt * 0.18);
    r.draw('cylinder', this.x, g + 0.02, this.z, 1.0 * s, 0.01, 1.1 * s, C.shadow, { alpha: 0.5 * s });
    if (this.power.shield > 0) {
      r.draw('sphere', this.x, this.y + 1, this.z, 2.3, 2.5, 2.3, C.blue, { em: sc(C.blue, 0.4), alpha: 0.18, spec: 1.5, rim: 2 });
      r.glow(this.x, this.y + 1, this.z, 3.2, [0.3, 0.6, 1], 0.25);
    }
    if (this.power.magnet > 0) r.glow(this.x, this.y + 1, this.z, 2.4 + Math.sin(this.time * 10) * 0.2, [1, 0.25, 0.2], 0.3);
  }
}

const ROAD = { mat: 1, spec: 0.3 };
const PAVE = { mat: 3, spec: 0.1 };
const FOLIAGE = { mat: 6, spec: 0.05 };
const BODY = { spec: 0.25, rim: 0.9 };

function lerp3(a, b, k) { return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
function worldPos(m, x, y, z) { return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; }

// ---------- canvas textures (brand billboards) ----------
function makeTextures(r) {
  const board = (draw) => {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    draw(g, c.width, c.height);
    return r.texture(c);
  };
  const frame = (g, w, h, bg) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, bg[0]); grd.addColorStop(1, bg[1]);
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#C9A55C'; g.lineWidth = 10; g.strokeRect(5, 5, w - 10, h - 10);
  };
  const font = (wgt, px) => `${wgt} ${px}px Poppins, "Segoe UI", Arial, sans-serif`;
  const boards = [
    board((g, w, h) => {
      frame(g, w, h, ['#0F1D30', '#1d3557']);
      g.fillStyle = '#F4F1EA'; g.font = font(800, 74); g.textAlign = 'center';
      g.fillText('SAYF', w / 2 - 70, 112); g.fillStyle = '#C9A55C'; g.fillText('&', w / 2 + 52, 112);
      g.fillStyle = '#F4F1EA'; g.fillText('CO.', w / 2 + 128, 112);
      g.font = font(600, 26); g.fillStyle = '#E8C987';
      g.fillText('Digital presence for ambitious brands', w / 2, 160);
      g.font = font(700, 30); g.fillStyle = '#F4F1EA'; g.fillText('sayfandco.com', w / 2, 212);
    }),
    board((g, w, h) => {
      frame(g, w, h, ['#C9A55C', '#E8C987']);
      g.fillStyle = '#0F1D30'; g.textAlign = 'center';
      g.font = font(800, 40); g.fillText('SAYF & CO. ACADEMY', w / 2, 92);
      g.font = font(600, 30); g.fillText('Free marketing courses', w / 2, 142);
      g.fillText('+ certificates', w / 2, 180);
      g.font = font(700, 24); g.fillText('academy.sayfandco.com', w / 2, 226);
    }),
    board((g, w, h) => {
      frame(g, w, h, ['#1d3557', '#0F1D30']);
      g.textAlign = 'center';
      g.fillStyle = '#C9A55C'; g.font = font(800, 92); g.fillText('260+', w / 2, 112);
      g.fillStyle = '#F4F1EA'; g.font = font(700, 32); g.fillText('FREE ONLINE TOOLS', w / 2, 158);
      g.font = font(600, 24); g.fillStyle = '#E8C987'; g.fillText('tools.sayfandco.com', w / 2, 212);
    }),
  ];
  const ac = document.createElement('canvas');
  ac.width = 1024; ac.height = 136;
  const g = ac.getContext('2d');
  g.fillStyle = '#0F1D30'; g.fillRect(0, 0, ac.width, ac.height);
  g.textAlign = 'center'; g.font = font(800, 84);
  g.fillStyle = '#F4F1EA'; g.fillText('DODGE', 330, 100);
  g.fillStyle = '#C9A55C'; g.fillText('RUN', 610, 100);
  g.font = font(600, 30); g.fillStyle = '#E8C987'; g.fillText('by Sayf & Co.', 850, 96);
  return { boards, arch: r.texture(ac) };
}
