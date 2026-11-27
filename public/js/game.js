// Dodge Run game simulation + scene drawing.
import { mat4, hex } from './engine.js';

export const LANES = [-2.4, 0, 2.4];
const GRAVITY = 30;
const JUMP_V = 11;
const SLIDE_TIME = 0.75;
const MAX_SPEED = 40;
const PLAYER = { w: 0.8, d: 0.6, h: 1.8, hSlide: 0.8 };
const STEP = 1 / 120;

const C = {
  navy: hex('#0F1D30'), navy2: hex('#172a45'), navy3: hex('#22406a'), ink: hex('#0a1422'),
  gold: hex('#C9A55C'), goldHi: hex('#E8C987'), white: hex('#F4F1EA'), red: hex('#E63946'),
  cyan: hex('#5CE1E6'), blue: hex('#4EA8DE'), lime: hex('#9BE564'), shadow: hex('#05080d'),
};
const scale = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

export const POWERUPS = {
  magnet: { color: C.red, label: 'Magnet' },
  shield: { color: C.blue, label: 'Shield' },
  multiplier: { color: C.lime, label: '2x' },
};

const ENV = {
  clear: hex('#16243b'),
  fog: hex('#16243b'),
  fogRange: [45, 175],
  light: normalize([0.35, 0.8, -0.45]),
  sky: hex('#7b8fb5'),
  ground: hex('#2a2440'),
};

function normalize(v) { const l = Math.hypot(...v); return v.map((x) => x / l); }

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

export class Game {
  constructor(renderer, hooks = {}) {
    this.r = renderer;
    this.hooks = hooks; // onCoin, onDiamond, onPowerup, onCrash, onStumble, onJump, onSlide
    this.skin = { body: C.navy, accent: C.gold, skin: hex('#C68B59') };
    this.durations = { magnet: 8, shield: 8, multiplier: 8 };
    this.reset();
    this.state = 'menu';
    this.time = 0;
  }

  setSkin(colors) { this.skin = { body: hex(colors.body), accent: hex(colors.accent), skin: hex(colors.skin) }; }

  reset() {
    this.rand = rng((Math.random() * 2 ** 31) | 0);
    this.distance = 0;
    this.speed = 15;
    this.lane = 1; this.prevLane = 1;
    this.x = 0; this.y = 0; this.vy = 0;
    this.slide = 0; this.slideQueued = false;
    this.phase = 0;
    this.score = 0; this.coins = 0; this.diamonds = 0;
    this.power = { magnet: 0, shield: 0, multiplier: 0 };
    this.invincible = 0;
    this.stumble = 0; // seconds left in which a 2nd stumble crashes
    this.shake = 0;
    this.obstacles = []; this.coinsList = []; this.gems = []; this.pickups = []; this.particles = [];
    this.nextRow = 45;
    this.nextGem = 300 + this.rand() * 250;
    this.nextPower = 160 + this.rand() * 120;
    this.revives = 0;
    this.camX = 0; this.camY = 0;
  }

  start() { this.reset(); this.state = 'running'; }
  get z() { return this.distance; }
  get multiplier() { return this.power.multiplier > 0 ? 2 : 1; }

  // ---------- input ----------
  action(a) {
    if (this.state !== 'running') return;
    // The camera looks down +z, so screen-left is world +x (higher lane index).
    if (a === 'left' && this.lane < 2) { this.prevLane = this.lane; this.lane++; }
    else if (a === 'right' && this.lane > 0) { this.prevLane = this.lane; this.lane--; }
    else if (a === 'jump' && this.y <= 0.001) {
      this.vy = JUMP_V; this.slide = 0; this.hooks.onJump?.();
    } else if (a === 'slide') {
      if (this.y > 0.001) { this.vy = -26; this.slideQueued = true; }
      else { this.slide = SLIDE_TIME; }
      this.hooks.onSlide?.();
    }
  }

  // ---------- simulation ----------
  update(dt) {
    this.time += dt;
    this._updateParticles(dt);
    if (this.state === 'menu') { this.phase += dt * 6; this.distance += dt * 4; this._spawnScenery(); return; }
    if (this.state !== 'running') return;
    let left = Math.min(dt, 0.1);
    while (left > 0) {
      const h = Math.min(STEP, left);
      this._step(h);
      left -= h;
      if (this.state !== 'running') break;
    }
  }

  _step(dt) {
    const d = this.distance;
    this.speed = Math.min(MAX_SPEED, 15 + 25 * (1 - Math.exp(-d / 2600)));
    const move = this.speed * dt;
    this.distance += move;
    this.score += move * this.multiplier;
    this.phase += dt * (6 + this.speed * 0.28);

    const tx = LANES[this.lane];
    this.x += (tx - this.x) * Math.min(1, dt * 16);

    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) {
        this.y = 0; this.vy = 0;
        if (this.slideQueued) { this.slide = SLIDE_TIME; this.slideQueued = false; }
      }
    }
    if (this.slide > 0) this.slide -= dt;
    for (const k in this.power) if (this.power[k] > 0) this.power[k] = Math.max(0, this.power[k] - dt);
    if (this.invincible > 0) this.invincible -= dt;
    if (this.stumble > 0) this.stumble -= dt;
    if (this.shake > 0) this.shake -= dt;

    this._collide();
    this._collect(dt);
    this._spawn();
    this._cull();
  }

  _playerBox() {
    const h = this.slide > 0 ? PLAYER.hSlide : PLAYER.h;
    return { x0: this.x - PLAYER.w / 2, x1: this.x + PLAYER.w / 2, y0: this.y, y1: this.y + h, z0: this.z - PLAYER.d / 2, z1: this.z + PLAYER.d / 2 };
  }

  _collide() {
    if (this.invincible > 0) return;
    const p = this._playerBox();
    for (const o of this.obstacles) {
      if (o.dead || o.z > p.z1 + 0.1 || o.z + o.d < p.z0) continue;
      const ox = LANES[o.lane];
      if (p.x1 <= ox - o.w / 2 || p.x0 >= ox + o.w / 2 || p.y1 <= o.y0 || p.y0 >= o.y0 + o.h) continue;
      // Hit. Side hit (mid lane change) bounces back; front hit crashes.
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
    if (this.power.shield > 0) {
      this.power.shield = 0;
      o.dead = true;
      this.invincible = 1;
      this.shake = 0.35;
      this._burst(LANES[o.lane], 1, o.z, C.blue, 24);
      this.hooks.onShieldBreak?.();
      return;
    }
    this.state = 'dead';
    this.shake = 0.5;
    this._burst(this.x, 1, this.z + 0.5, C.gold, 30);
    this.hooks.onCrash?.();
  }

  revive() {
    for (const o of this.obstacles) if (o.z < this.z + 45 && o.z + o.d > this.z - 3) o.dead = true;
    this.invincible = 2.5;
    this.stumble = 0;
    this.slide = 0; this.y = 0; this.vy = 0;
    this.lane = Math.round(this.lane); this.x = LANES[this.lane];
    this.revives++;
    this.state = 'running';
  }

  _collect(dt) {
    const pcy = this.y + (this.slide > 0 ? 0.4 : 0.9);
    const mag = this.power.magnet > 0;
    for (const c of this.coinsList) {
      if (c.taken) continue;
      const dz = c.z - this.z;
      if (mag && dz > -1 && dz < 14) {
        const k = Math.min(1, dt * 12);
        c.x += (this.x - c.x) * k; c.y += (pcy - c.y) * k; c.z += (this.z - c.z) * k * 0.5;
      }
      if (Math.abs(c.z - this.z) < 0.9 && Math.abs(c.x - this.x) < 0.95 && Math.abs(c.y - pcy) < 1.3) {
        c.taken = true;
        this.coins++;
        this.score += 5 * this.multiplier;
        this._burst(c.x, c.y, c.z, C.goldHi, 4);
        this.hooks.onCoin?.();
      }
    }
    for (const g of this.gems) {
      if (g.taken) continue;
      if (Math.abs(g.z - this.z) < 1 && Math.abs(g.x - this.x) < 1 && Math.abs(g.y - pcy) < 1.4) {
        g.taken = true;
        this.diamonds++;
        this._burst(g.x, g.y, g.z, C.cyan, 14);
        this.hooks.onDiamond?.();
      }
    }
    for (const u of this.pickups) {
      if (u.taken) continue;
      if (Math.abs(u.z - this.z) < 1 && Math.abs(u.x - this.x) < 1 && Math.abs(u.y - pcy) < 1.4) {
        u.taken = true;
        this.power[u.kind] = this.durations[u.kind] || 8;
        this._burst(u.x, u.y, u.z, POWERUPS[u.kind].color, 16);
        this.hooks.onPowerup?.(u.kind);
      }
    }
  }

  // ---------- level generation ----------
  _spawn() {
    const horizon = this.z + 150;
    while (this.nextRow < horizon) this._row();
  }

  _spawnScenery() { /* scenery is procedural; nothing to spawn in menu */ }

  _row() {
    const R = this.rand;
    const z = this.nextRow;
    const diff = Math.min(1, z / 5000);
    const types = [];
    const w = { empty: 0.45 - 0.2 * diff, low: 0.2, high: 0.18 + 0.04 * diff, wall: 0.17 + 0.2 * diff };
    const pick = () => {
      let r = R() * (w.empty + w.low + w.high + w.wall);
      for (const k of ['empty', 'low', 'high', 'wall']) { if ((r -= w[k]) < 0) return k; }
      return 'empty';
    };
    for (let i = 0; i < 3; i++) types.push(pick());
    if (types.every((t) => t === 'wall')) types[(R() * 3) | 0] = R() < 0.5 ? 'empty' : 'low';
    if (types.every((t) => t === 'empty')) types[(R() * 3) | 0] = R() < 0.5 ? 'low' : 'high';

    let rowEnd = z + 0.5;
    types.forEach((t, lane) => {
      if (t === 'low') this.obstacles.push({ type: 'low', lane, z, d: 0.5, w: 2.0, y0: 0, h: 0.95 });
      if (t === 'high') this.obstacles.push({ type: 'high', lane, z, d: 0.5, w: 2.0, y0: 1.15, h: 1.7 });
      if (t === 'wall') {
        const len = 7 + R() * (6 + 8 * diff);
        this.obstacles.push({ type: 'wall', lane, z, d: len, w: 2.1, y0: 0, h: 2.9, hue: R() });
        rowEnd = Math.max(rowEnd, z + len);
      }
    });

    const gap = Math.max(15, this.speed * (1.45 - 0.6 * diff));
    const prevEnd = this._lastRowEnd ?? 20;

    // Coin trail in the run-up to this row, plus an arc over / line under the obstacle.
    if (R() < 0.8) {
      const free = types.map((t, i) => (t !== 'wall' ? i : -1)).filter((i) => i >= 0);
      const lane = free[(R() * free.length) | 0];
      const x = LANES[lane];
      for (let cz = prevEnd + 3; cz < z - 3; cz += 3) this.coinsList.push({ x, y: 1, z: cz });
      if (types[lane] === 'low') {
        for (let k = -2; k <= 2; k++) this.coinsList.push({ x, y: 2.3 - k * k * 0.22, z: z + k * 1.6 });
      } else if (types[lane] === 'high') {
        for (let k = -1; k <= 1; k++) this.coinsList.push({ x, y: 0.5, z: z + k * 1.4 });
      }
    }

    const mid = (prevEnd + z) / 2;
    const freeLane = () => { const f = types.map((t, i) => (t !== 'wall' ? i : -1)).filter((i) => i >= 0); return f[(R() * f.length) | 0]; };
    if (mid > this.nextGem && z - prevEnd > 8) {
      this.gems.push({ x: LANES[freeLane()], y: 1.1, z: mid });
      this.nextGem = mid + 320 + R() * 300;
    } else if (mid > this.nextPower && z - prevEnd > 8) {
      const kinds = ['magnet', 'magnet', 'shield', 'multiplier', 'multiplier'];
      this.pickups.push({ kind: kinds[(R() * kinds.length) | 0], x: LANES[freeLane()], y: 1.1, z: mid });
      this.nextPower = mid + 200 + R() * 180;
    }

    this._lastRowEnd = rowEnd;
    this.nextRow = rowEnd + gap;
  }

  _cull() {
    const zc = this.z - 12;
    const keep = (a) => a.filter((o) => (o.z + (o.d || 0)) > zc && !(o.taken && o.z < this.z + 1));
    if ((this._cullTick = (this._cullTick || 0) + 1) % 30 !== 0) return;
    this.obstacles = keep(this.obstacles);
    this.coinsList = keep(this.coinsList);
    this.gems = keep(this.gems);
    this.pickups = keep(this.pickups);
  }

  // ---------- particles ----------
  _burst(x, y, z, color, n) {
    for (let i = 0; i < n && this.particles.length < 120; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 5;
      this.particles.push({ x, y, z, vx: Math.cos(a) * s, vy: 2 + Math.random() * 5, vz: Math.sin(a) * s + this.speed * 0.6, life: 0.5 + Math.random() * 0.3, color });
    }
  }
  _updateParticles(dt) {
    for (const p of this.particles) { p.life -= dt; p.vy -= 18 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  // ---------- drawing ----------
  render() {
    const r = this.r;
    const z = this.z;
    this.camX += (this.x * 0.55 - this.camX) * 0.12;
    this.camY += (this.y * 0.35 - this.camY) * 0.1;
    let sx = 0, sy = 0;
    if (this.shake > 0) { sx = (Math.random() - 0.5) * this.shake * 0.8; sy = (Math.random() - 0.5) * this.shake * 0.8; }
    const menu = this.state === 'menu';
    // Portrait screens get a higher, further-back camera so lanes and obstacles fit.
    const c = r.canvas;
    const portrait = Math.max(0, Math.min(1, (1 - c.clientWidth / Math.max(1, c.clientHeight)) * 1.6));
    const camH = 3.7 + portrait * 1.6, camBack = 6.8 + portrait * 1.8;
    const eye = menu ? [Math.sin(this.time * 0.3) * 3, 3.2 + portrait, z - 6.5 - portrait] : [this.camX + sx, camH + this.camY + sy, z - camBack];
    const target = menu ? [0, 1.3, z + 2] : [this.camX * 0.8, 1.2 + this.camY * 0.6, z + 9];
    r.begin({ eye, target, fov: 1.0, env: ENV });

    this._drawTrack(z);
    this._drawScenery(z);
    this._drawObstacles(z);
    this._drawPickups(z);
    this._drawPlayer();
    for (const p of this.particles) r.draw('box', p.x, p.y, p.z, 0.14, 0.14, 0.14, p.color, scale(p.color, 0.6));
    r.end();
  }

  _drawTrack(z) {
    const r = this.r;
    const start = Math.floor((z - 20) / 10) * 10;
    for (let k = start; k < z + 180; k += 10) {
      r.draw('box', 0, -0.25, k + 5, 7.6, 0.5, 10.02, C.navy2);
      for (const lx of [-1.2, 1.2]) r.draw('box', lx, 0.01, k + 2.5, 0.08, 0.02, 5, C.gold, scale(C.gold, 0.5));
      for (const lx of LANES) r.draw('box', lx, 0.005, k + 5, 0.06, 0.01, 10, C.navy3);
      // sidewalks + curbs
      for (const s of [-1, 1]) {
        r.draw('box', s * 5.3, 0.05, k + 5, 3, 0.3, 10.02, C.navy3);
        r.draw('box', s * 3.85, 0.12, k + 5, 0.15, 0.24, 10.02, C.gold, scale(C.gold, 0.25));
      }
    }
  }

  _drawScenery(z) {
    const r = this.r;
    const i0 = Math.floor((z - 20) / 12);
    for (let i = i0; i < i0 + 17; i++) {
      const bz = i * 12 + 6;
      for (const s of [-1, 1]) {
        const hsh = hash(i * 2 + (s > 0 ? 1 : 0));
        const h = 7 + hsh * 22, w = 5 + hash(i + 99 * s) * 3;
        const x = s * (7.3 + w / 2);
        const tone = hsh < 0.33 ? C.navy : hsh < 0.66 ? C.navy2 : C.ink;
        r.draw('box', x, h / 2, bz, w, h, 10.5, tone);
        // lit window bands facing the track
        const fx = s * 7.25;
        const bands = 1 + Math.floor(hsh * 4);
        for (let b = 0; b < bands; b++) {
          const by = 2.5 + b * (h - 3) / Math.max(1, bands);
          const lit = hash(i * 7 + b * 13 + s) > 0.35;
          r.draw('box', fx, by, bz, 0.1, 0.7, 8, lit ? C.goldHi : C.navy3, lit ? scale(C.gold, 0.55) : undefined);
        }
        // roof light
        if (hsh > 0.7) r.draw('box', x, h + 0.5, bz, 0.3, 1, 0.3, C.red, scale(C.red, 0.8));
      }
    }
    // Gold arches every 250 m, the Sayf & Co. gateway.
    const a0 = Math.ceil((z - 10) / 250) * 250;
    for (let az = a0; az < z + 180; az += 250) {
      for (const s of [-1, 1]) r.draw('box', s * 4.3, 3.2, az, 0.6, 6.4, 0.6, C.gold, scale(C.gold, 0.25));
      r.draw('box', 0, 6.6, az, 9.2, 0.7, 0.7, C.gold, scale(C.gold, 0.35));
      r.draw('box', 0, 6.6, az - 0.36, 3.2, 0.36, 0.05, C.navy, scale(C.goldHi, 0.2));
    }
  }

  _drawObstacles(z) {
    const r = this.r;
    for (const o of this.obstacles) {
      if (o.dead || o.z > z + 175 || o.z + o.d < z - 10) continue;
      const x = LANES[o.lane];
      if (o.type === 'low') {
        r.draw('box', x, 0.62, o.z + 0.25, 1.9, 0.55, 0.3, C.white);
        for (const sx of [-0.55, 0, 0.55]) r.draw('box', x + sx, 0.62, o.z + 0.25 - 0.16, 0.25, 0.56, 0.02, C.red);
        for (const sx of [-0.8, 0.8]) r.draw('box', x + sx, 0.2, o.z + 0.25, 0.14, 0.4, 0.4, C.navy3);
      } else if (o.type === 'high') {
        for (const sx of [-0.95, 0.95]) r.draw('box', x + sx, 1.4, o.z + 0.25, 0.14, 2.8, 0.14, C.navy3);
        r.draw('box', x, 1.65, o.z + 0.25, 1.95, 0.9, 0.3, C.gold, scale(C.gold, 0.15));
        r.draw('box', x, 1.65, o.z + 0.25 - 0.16, 1.4, 0.3, 0.02, C.navy, scale(C.red, 0.4));
      } else {
        const body = o.hue < 0.5 ? C.navy3 : hex('#2c3e63');
        const cz = o.z + o.d / 2;
        r.draw('box', x, 1.55, cz, 2.0, 2.6, o.d, body);
        r.draw('box', x, 0.2, cz, 1.8, 0.4, o.d - 0.4, C.ink);
        for (const s of [-1, 1]) r.draw('box', x + s * 1.005, 1.6, cz, 0.02, 0.25, o.d - 0.6, C.gold, scale(C.gold, 0.4));
        // front face: windscreen + lights
        r.draw('box', x, 2.1, o.z - 0.01, 1.5, 0.7, 0.04, C.ink, scale(C.cyan, 0.12));
        for (const s of [-0.65, 0.65]) r.draw('box', x + s, 0.75, o.z - 0.02, 0.3, 0.18, 0.05, C.white, [1, 0.95, 0.75]);
        r.draw('box', x, 2.88, cz, 1.6, 0.06, o.d - 1, C.gold, scale(C.gold, 0.2));
      }
    }
  }

  _drawPickups(z) {
    const r = this.r, t = this.time;
    for (const c of this.coinsList) {
      if (c.taken || c.z > z + 120 || c.z < z - 5) continue;
      r.draw('cylinder', c.x, c.y, c.z, 0.62, 0.12, 0.62, C.gold, scale(C.gold, 0.45), Math.PI / 2, t * 4 + c.z * 0.3, 0);
    }
    for (const g of this.gems) {
      if (g.taken || g.z > z + 150) continue;
      r.draw('octahedron', g.x, g.y + Math.sin(t * 3) * 0.15, g.z, 0.65, 0.65, 0.65, C.cyan, scale(C.cyan, 0.5), 0, t * 2.5, 0);
    }
    for (const u of this.pickups) {
      if (u.taken || u.z > z + 150) continue;
      const col = POWERUPS[u.kind].color;
      const y = u.y + Math.sin(t * 3 + 1) * 0.15;
      r.draw('sphere', u.x, y, u.z, 0.7, 0.7, 0.7, col, scale(col, 0.55));
      r.draw('cylinder', u.x, y, u.z, 1.25, 0.06, 1.25, C.white, scale(C.white, 0.4), t * 2, t * 3, 0);
    }
  }

  _drawPlayer() {
    const r = this.r;
    if (this.invincible > 0 && Math.floor(this.time * 12) % 2 === 0 && this.state === 'running') return;
    const sl = this.slide > 0 ? Math.min(1, (SLIDE_TIME - this.slide) * 8, this.slide * 8) : 0;
    const dead = this.state === 'dead';
    const lean = (LANES[this.lane] - this.x) * -0.12;
    const root = mat4.compose(mat4.create(), this.x, this.y + sl * 0.15, this.z, -sl * 1.15 + (dead ? -1.4 : 0), 0, lean);
    const air = this.y > 0.01;
    const sw = air ? 0.4 : Math.sin(this.phase) * 0.9;
    const S = this.skin;
    const part = (px, py, pz, rx, ox, oy, oz, sx, sy, sz, mesh, color, em) => {
      const a = mat4.compose(mat4.create(), px, py, pz, rx);
      const b = mat4.compose(mat4.create(), ox, oy, oz, 0, 0, 0, sx, sy, sz);
      const m = mat4.multiply(a, root, mat4.multiply(a, a, b));
      r.drawM(mesh, m, color, em);
    };
    // legs
    part(-0.17, 0.85, 0, air ? -0.9 : sw, 0, -0.4, 0, 0.24, 0.85, 0.26, 'box', S.body);
    part(0.17, 0.85, 0, air ? 0.3 : -sw, 0, -0.4, 0, 0.24, 0.85, 0.26, 'box', S.body);
    part(-0.17, 0.85, 0, air ? -0.9 : sw, 0, -0.82, 0.06, 0.26, 0.14, 0.36, 'box', S.accent);
    part(0.17, 0.85, 0, air ? 0.3 : -sw, 0, -0.82, 0.06, 0.26, 0.14, 0.36, 'box', S.accent);
    // torso
    part(0, 1.22, 0, 0.08, 0, 0, 0, 0.62, 0.72, 0.36, 'box', S.body);
    part(0, 1.22, 0, 0.08, 0, 0.05, -0.185, 0.5, 0.12, 0.02, 'box', S.accent, scale(S.accent, 0.3));
    // arms
    part(-0.4, 1.5, 0, -sw * 0.8, 0, -0.3, 0, 0.17, 0.62, 0.19, 'box', S.body);
    part(0.4, 1.5, 0, sw * 0.8, 0, -0.3, 0, 0.17, 0.62, 0.19, 'box', S.body);
    part(-0.4, 1.5, 0, -sw * 0.8, 0, -0.64, 0, 0.16, 0.14, 0.16, 'box', S.skin);
    part(0.4, 1.5, 0, sw * 0.8, 0, -0.64, 0, 0.16, 0.14, 0.16, 'box', S.skin);
    // head + cap
    part(0, 1.86, 0, 0, 0, 0, 0, 0.46, 0.46, 0.46, 'sphere', S.skin);
    part(0, 1.86, 0, 0, 0, 0.17, -0.02, 0.5, 0.18, 0.5, 'box', S.accent);
    part(0, 1.86, 0, 0, 0, 0.1, 0.28, 0.42, 0.05, 0.22, 'box', S.accent);
    // shadow
    const sh = Math.max(0.3, 1 - this.y * 0.25);
    r.draw('cylinder', this.x, 0.02, this.z, 0.9 * sh, 0.01, 0.9 * sh, C.shadow);
    if (this.power.shield > 0) {
      r.draw('sphere', this.x, this.y + 1, this.z, 2.3, 2.5, 2.3, C.blue, scale(C.blue, 0.6), 0, 0, 0, 0.22);
    }
  }
}
