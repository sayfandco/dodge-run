'use strict';
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

const { start } = require('../server/app');
const fileStore = require('../server/store/file');
const eco = require('../server/economy');

let server, base;

test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dodge-run-test-'));
  ({ server } = await start({ port: 0, store: fileStore.create(dir) }));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

async function call(method, url, body, token) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

test('guest account starts with a wallet', async () => {
  const r = await call('POST', '/api/auth/guest');
  assert.equal(r.status, 200);
  assert.equal(r.body.player.coins, eco.STARTING_WALLET.coins);
  assert.equal(r.body.player.diamonds, eco.STARTING_WALLET.diamonds);
  assert.ok(r.body.player.isGuest);
});

test('guest upgrades to an account and keeps progress; old token stops working', async () => {
  const g = await call('POST', '/api/auth/guest');
  const reg = await call('POST', '/api/auth/register', { username: 'Sayf_1', password: 'secret-pass', email: 'a@b.co' }, g.body.token);
  assert.equal(reg.status, 200, JSON.stringify(reg.body));
  assert.equal(reg.body.player.id, g.body.player.id);
  assert.equal(reg.body.player.isGuest, false);
  assert.equal((await call('GET', '/api/me', null, g.body.token)).status, 401);
  assert.equal((await call('GET', '/api/me', null, reg.body.token)).status, 200);

  const dup = await call('POST', '/api/auth/register', { username: 'sayf_1', password: 'another-pass' });
  assert.equal(dup.status, 400);

  const bad = await call('POST', '/api/auth/login', { login: 'sayf_1', password: 'wrong-pass' });
  assert.equal(bad.status, 401);
  const ok = await call('POST', '/api/auth/login', { login: 'A@B.co', password: 'secret-pass' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.player.username, 'Sayf_1');
});

test('finishing a run credits a plausible reward once and clamps cheats', async () => {
  const g = await call('POST', '/api/auth/guest');
  const tok = g.body.token;
  const s = await call('POST', '/api/runs/start', null, tok);
  assert.equal(s.status, 200);
  assert.ok(s.body.durations.magnet >= 8);
  assert.ok(s.body.durations.jetpack >= 8 && s.body.durations.sneakers >= 8);

  const f = await call('POST', '/api/runs/finish', { runId: s.body.runId, distance: 999999, coins: 999999, diamonds: 999, score: 1e12 }, tok);
  assert.equal(f.status, 200);
  assert.ok(f.body.result.adjusted);
  assert.ok(f.body.result.distance < 200, 'distance clamped to elapsed time');
  assert.ok(f.body.player.coins < eco.STARTING_WALLET.coins + 200);
  assert.ok(f.body.player.diamonds <= eco.STARTING_WALLET.diamonds + 4);

  const again = await call('POST', '/api/runs/finish', { runId: s.body.runId, distance: 10 }, tok);
  assert.equal(again.status, 400);
});

test('revive spends diamonds with rising cost', async () => {
  const g = await call('POST', '/api/auth/guest');
  const tok = g.body.token;
  const s = await call('POST', '/api/runs/start', null, tok);
  const r1 = await call('POST', '/api/runs/revive', { runId: s.body.runId }, tok);
  assert.equal(r1.body.diamonds, eco.STARTING_WALLET.diamonds - 1);
  const r2 = await call('POST', '/api/runs/revive', { runId: s.body.runId }, tok);
  assert.equal(r2.body.diamonds, eco.STARTING_WALLET.diamonds - 3);
  const r3 = await call('POST', '/api/runs/revive', { runId: s.body.runId }, tok);
  assert.equal(r3.status, 400); // needs 4, has 2
});

test('daily reward claims once per day', async () => {
  const g = await call('POST', '/api/auth/guest');
  const c1 = await call('POST', '/api/daily/claim', null, g.body.token);
  assert.equal(c1.status, 200);
  assert.equal(c1.body.player.coins, eco.STARTING_WALLET.coins + eco.DAILY_REWARDS[0].coins);
  assert.equal(c1.body.player.daily.available, false);
  const c2 = await call('POST', '/api/daily/claim', null, g.body.token);
  assert.equal(c2.status, 400);
});

test('shop: upgrade, buy, equip and funds checks', async () => {
  const g = await call('POST', '/api/auth/guest');
  const tok = g.body.token;
  const tooPoor = await call('POST', '/api/shop/skin', { skinId: 'ember' }, tok);
  assert.equal(tooPoor.status, 400);
  // 250 coins < 500 for an upgrade
  assert.equal((await call('POST', '/api/shop/upgrade', { upgradeId: 'magnet' }, tok)).status, 400);
  assert.equal((await call('POST', '/api/shop/equip', { skinId: 'royal' }, tok)).status, 400);
  assert.equal((await call('POST', '/api/shop/equip', { skinId: 'sayf' }, tok)).status, 200);
});

test('daily streak logic', () => {
  assert.deepEqual(eco.dailyStatus({ last_daily: null, daily_streak: 0 }, '2026-01-05'), { available: true, day: 0, streak: 0 });
  assert.equal(eco.dailyStatus({ last_daily: '2026-01-04', daily_streak: 3 }, '2026-01-05').day, 3);
  assert.equal(eco.dailyStatus({ last_daily: '2026-01-02', daily_streak: 3 }, '2026-01-05').streak, 0);
  assert.equal(eco.dailyStatus({ last_daily: '2026-01-05', daily_streak: 3 }, '2026-01-05').available, false);
  assert.equal(eco.dailyStatus({ last_daily: '2026-01-04', daily_streak: 7 }, '2026-01-05').day, 0); // wraps after day 7
});

test('leaderboard and static files', async () => {
  const lb = await call('GET', '/api/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.body.top));
  const res = await fetch(base + '/../server/config.js');
  assert.notEqual(res.status, 200);
});
