'use strict';
const crypto = require('crypto');
const auth = require('./auth');
const eco = require('./economy');

class HttpError extends Error {
  constructor(status, message, code) { super(message); this.status = status; this.code = code || 'error'; }
}
const bad = (msg, code) => new HttpError(400, msg, code);

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,180}\.[^\s@]{2,}$/;

function publicPlayer(p, extra = {}) {
  return {
    id: p.id,
    username: p.username,
    isGuest: !!p.is_guest,
    hasEmail: !!p.email,
    coins: p.coins,
    diamonds: p.diamonds,
    bestScore: p.best_score,
    totalRuns: p.total_runs,
    totalDistance: p.total_distance,
    totalCoins: p.total_coins,
    skin: p.skin,
    ownedSkins: p.owned_skins,
    upgrades: { magnet: 0, shield: 0, multiplier: 0, jetpack: 0, sneakers: 0, ...p.upgrades },
    daily: eco.dailyStatus(p),
    ...extra,
  };
}

function newPlayer(username, now) {
  return {
    username,
    username_lower: username.toLowerCase(),
    email: null,
    email_lower: null,
    pass_hash: null,
    is_guest: true,
    coins: eco.STARTING_WALLET.coins,
    diamonds: eco.STARTING_WALLET.diamonds,
    best_score: 0,
    total_runs: 0,
    total_distance: 0,
    total_coins: 0,
    skin: 'sayf',
    owned_skins: ['sayf'],
    upgrades: { magnet: 0, shield: 0, multiplier: 0, jetpack: 0, sneakers: 0 },
    daily_streak: 0,
    last_daily: null,
    token_version: 0,
    created_at: now,
    updated_at: now,
  };
}

function createApi(store) {
  async function requirePlayer(req) {
    const h = req.headers.authorization || '';
    const payload = auth.readToken(h.startsWith('Bearer ') ? h.slice(7) : '');
    if (!payload) throw new HttpError(401, 'Please sign in again.', 'auth');
    return payload;
  }

  // Load the player inside a transaction and check the token is still valid.
  async function withPlayer(req, fn) {
    const tok = await requirePlayer(req);
    return store.tx(async (t) => {
      const p = await t.getPlayer(tok.sub);
      if (!p || (p.token_version || 0) !== tok.v) throw new HttpError(401, 'Please sign in again.', 'auth');
      return fn(t, p);
    });
  }

  const routes = {
    'GET /api/health': async () => ({ ok: true, store: store.kind }),

    'GET /api/catalog': async () => eco.catalog(),

    'POST /api/auth/guest': async () => {
      const now = Date.now();
      for (let i = 0; i < 5; i++) {
        const name = 'Runner' + crypto.randomInt(10000, 99999);
        try {
          const p = await store.tx(async (t) => {
            const id = await t.insertPlayer(newPlayer(name, now));
            return t.getPlayer(id);
          });
          return { token: auth.issueToken(p), player: publicPlayer(p) };
        } catch (e) {
          if (e.code !== 'ER_DUP_ENTRY') throw e;
        }
      }
      throw new HttpError(503, 'Could not create a guest account. Try again.');
    },

    // Creates a full account. If called with a guest token, the guest keeps its progress.
    'POST /api/auth/register': async (req, body) => {
      const username = String(body.username || '').trim();
      const password = String(body.password || '');
      const email = body.email ? String(body.email).trim() : '';
      if (!USERNAME_RE.test(username)) throw bad('Username must be 3-20 letters, numbers or underscores.', 'username');
      if (password.length < 8 || password.length > 200) throw bad('Password must be at least 8 characters.', 'password');
      if (email && !EMAIL_RE.test(email)) throw bad('That email address does not look right.', 'email');
      const passHash = await auth.hashPassword(password);
      const now = Date.now();
      const tok = auth.readToken((req.headers.authorization || '').replace(/^Bearer /, ''));
      const fields = {
        username, username_lower: username.toLowerCase(),
        email: email || null, email_lower: email ? email.toLowerCase() : null,
        pass_hash: passHash, is_guest: false, updated_at: now,
      };
      try {
        const p = await store.tx(async (t) => {
          const guest = tok ? await t.getPlayer(tok.sub) : null;
          if (guest && guest.is_guest && (guest.token_version || 0) === tok.v) {
            await t.updatePlayer(guest.id, { ...fields, token_version: (guest.token_version || 0) + 1 });
            return t.getPlayer(guest.id);
          }
          const id = await t.insertPlayer({ ...newPlayer(username, now), ...fields });
          return t.getPlayer(id);
        });
        return { token: auth.issueToken(p), player: publicPlayer(p) };
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw bad('That username or email is already taken.', 'taken');
        throw e;
      }
    },

    'POST /api/auth/login': async (req, body) => {
      const login = String(body.login || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!login || !password) throw bad('Enter your username and password.');
      const p = await store.tx((t) => t.findPlayer(login.includes('@') ? { email_lower: login } : { username_lower: login }));
      if (!p || p.is_guest || !(await auth.verifyPassword(password, p.pass_hash))) {
        throw new HttpError(401, 'Wrong username or password.', 'login');
      }
      return { token: auth.issueToken(p), player: publicPlayer(p) };
    },

    'GET /api/me': async (req) => withPlayer(req, async (t, p) => ({ player: publicPlayer(p, { rank: p.best_score ? await store.rankOf(p.best_score) : null }) })),

    'POST /api/runs/start': async (req) =>
      withPlayer(req, async (t, p) => {
        const run = { id: crypto.randomBytes(16).toString('hex'), player_id: p.id, started_at: Date.now(), revives: 0, status: 'active' };
        await t.insertRun(run);
        const durations = {};
        for (const u of eco.UPGRADES) durations[u.id] = eco.powerupDuration(p.upgrades[u.id] || 0);
        return { runId: run.id, durations };
      }),

    'POST /api/runs/revive': async (req, body) =>
      withPlayer(req, async (t, p) => {
        const run = await t.getRun(String(body.runId || ''));
        if (!run || run.player_id !== p.id || run.status !== 'active') throw bad('This run is over.', 'run');
        if (run.revives >= eco.REVIVE_COSTS.length) throw bad('No more revives in this run.', 'revive');
        const cost = eco.REVIVE_COSTS[run.revives];
        if (p.diamonds < cost) throw bad('Not enough diamonds.', 'funds');
        await t.updatePlayer(p.id, { diamonds: p.diamonds - cost, updated_at: Date.now() });
        await t.updateRun(run.id, { revives: run.revives + 1 });
        return { diamonds: p.diamonds - cost, revives: run.revives + 1, nextCost: eco.REVIVE_COSTS[run.revives + 1] ?? null };
      }),

    'POST /api/runs/finish': async (req, body) =>
      withPlayer(req, async (t, p) => {
        const run = await t.getRun(String(body.runId || ''));
        if (!run || run.player_id !== p.id) throw bad('Unknown run.', 'run');
        if (run.status !== 'active') throw bad('This run was already saved.', 'run');
        const now = Date.now();
        const elapsed = now - run.started_at;
        if (elapsed > eco.LIMITS.maxRunMs) {
          await t.updateRun(run.id, { status: 'expired', ended_at: now });
          throw bad('This run took too long to save.', 'run');
        }
        const r = eco.settleRun(body, elapsed, run.revives);
        const newBest = r.score > p.best_score;
        const patch = {
          coins: p.coins + r.coins,
          diamonds: p.diamonds + r.diamonds,
          best_score: Math.max(p.best_score, r.score),
          total_runs: p.total_runs + 1,
          total_distance: p.total_distance + r.distance,
          total_coins: p.total_coins + r.coins,
          updated_at: now,
        };
        await t.updatePlayer(p.id, patch);
        await t.updateRun(run.id, { ...pick(r, ['score', 'coins', 'diamonds', 'distance']), status: 'done', ended_at: now });
        const updated = { ...p, ...patch };
        return {
          result: r,
          newBest,
          player: publicPlayer(updated, { rank: updated.best_score ? await store.rankOf(updated.best_score) : null }),
        };
      }),

    'POST /api/shop/skin': async (req, body) =>
      withPlayer(req, async (t, p) => {
        const skin = eco.SKINS.find((s) => s.id === body.skinId);
        if (!skin) throw bad('Unknown character.');
        if (p.owned_skins.includes(skin.id)) throw bad('You already own this character.');
        const cost = { coins: skin.price.coins || 0, diamonds: skin.price.diamonds || 0 };
        if (p.coins < cost.coins || p.diamonds < cost.diamonds) throw bad('Not enough coins or diamonds.', 'funds');
        const patch = {
          coins: p.coins - cost.coins, diamonds: p.diamonds - cost.diamonds,
          owned_skins: [...p.owned_skins, skin.id], skin: skin.id, updated_at: Date.now(),
        };
        await t.updatePlayer(p.id, patch);
        return { player: publicPlayer({ ...p, ...patch }) };
      }),

    'POST /api/shop/equip': async (req, body) =>
      withPlayer(req, async (t, p) => {
        if (!p.owned_skins.includes(body.skinId)) throw bad('You do not own this character.');
        await t.updatePlayer(p.id, { skin: body.skinId, updated_at: Date.now() });
        return { player: publicPlayer({ ...p, skin: body.skinId }) };
      }),

    'POST /api/shop/upgrade': async (req, body) =>
      withPlayer(req, async (t, p) => {
        const up = eco.UPGRADES.find((u) => u.id === body.upgradeId);
        if (!up) throw bad('Unknown upgrade.');
        const level = p.upgrades[up.id] || 0;
        if (level >= eco.MAX_UPGRADE) throw bad('Already at max level.');
        const cost = eco.UPGRADE_COSTS[level];
        if (p.coins < cost) throw bad('Not enough coins.', 'funds');
        const patch = { coins: p.coins - cost, upgrades: { ...p.upgrades, [up.id]: level + 1 }, updated_at: Date.now() };
        await t.updatePlayer(p.id, patch);
        return { player: publicPlayer({ ...p, ...patch }) };
      }),

    'POST /api/shop/exchange': async (req) =>
      withPlayer(req, async (t, p) => {
        if (p.diamonds < eco.EXCHANGE.diamonds) throw bad('Not enough diamonds.', 'funds');
        const patch = { diamonds: p.diamonds - eco.EXCHANGE.diamonds, coins: p.coins + eco.EXCHANGE.coins, updated_at: Date.now() };
        await t.updatePlayer(p.id, patch);
        return { player: publicPlayer({ ...p, ...patch }) };
      }),

    'POST /api/daily/claim': async (req) =>
      withPlayer(req, async (t, p) => {
        const today = eco.todayUTC();
        const st = eco.dailyStatus(p, today);
        if (!st.available) throw bad('Come back tomorrow for your next reward.', 'daily');
        const reward = eco.DAILY_REWARDS[st.day];
        const patch = {
          coins: p.coins + (reward.coins || 0),
          diamonds: p.diamonds + (reward.diamonds || 0),
          daily_streak: st.streak + 1,
          last_daily: today,
          updated_at: Date.now(),
        };
        await t.updatePlayer(p.id, patch);
        return { reward, day: st.day, player: publicPlayer({ ...p, ...patch }) };
      }),

    'GET /api/leaderboard': async (req) => {
      const top = await store.leaderboard(50);
      let me = null;
      const tok = auth.readToken((req.headers.authorization || '').replace(/^Bearer /, ''));
      if (tok) {
        const p = await store.tx((t) => t.getPlayer(tok.sub));
        if (p && p.best_score) me = { username: p.username, bestScore: p.best_score, rank: await store.rankOf(p.best_score) };
      }
      return { top: top.map((r, i) => ({ rank: i + 1, username: r.username, bestScore: r.best_score, skin: r.skin })), me };
    },
  };

  return { routes, HttpError };
}

function pick(o, keys) {
  const out = {};
  for (const k of keys) out[k] = o[k];
  return out;
}

module.exports = { createApi, HttpError };
