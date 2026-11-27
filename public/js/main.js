import { Renderer } from './engine.js';
import { Game, POWERUPS } from './game.js';
import { bindInput } from './input.js';
import { api } from './api.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.floor(n).toLocaleString('en-US');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let player = null;    // server profile (live wallet)
let catalog = null;
let online = true;
let run = null;       // { id, durations, reviveCost }
let reviveTimer = null;
let installPrompt = null;

// ---------- renderer + game ----------
let renderer;
try {
  renderer = new Renderer($('game'));
} catch (e) {
  document.body.innerHTML = `<div class="screen"><div class="card center"><h2>Can't start the game</h2><p class="muted">${esc(e.message)} Try Chrome on a recent device.</p></div></div>`;
  throw e;
}

const game = new Game(renderer, {
  onCoin: () => sfx.coin(),
  onDiamond: () => { sfx.diamond(); toast('+1 diamond'); },
  onPowerup: (k) => { sfx.power(); toast(POWERUPS[k].label + '!'); },
  onJump: () => sfx.jump(),
  onSlide: () => sfx.slide(),
  onStumble: () => { sfx.stumble(); vibrate(40); toast('Careful!'); },
  onShieldBreak: () => { sfx.shield(); vibrate(60); },
  onCrash: () => { sfx.crash(); vibrate([80, 40, 120]); setTimeout(onCrash, 450); },
});

// ---------- loop ----------
let last = performance.now();
let fpsAcc = 0, fpsN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.update(dt);
  game.render();
  if (game.state === 'running') updateHud();
  // Drop resolution on slow devices.
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 2) {
    const fps = fpsN / fpsAcc;
    if (fps < 40 && (renderer.scale || 1) > 0.6) renderer.scale = (renderer.scale || 1) - 0.15;
    else if (fps > 57 && (renderer.scale || 1) < 1) renderer.scale = Math.min(1, (renderer.scale || 1) + 0.05);
    fpsAcc = 0; fpsN = 0;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- input ----------
bindInput($('game'), (a) => {
  sfx.unlock();
  if (a === 'pause') return game.state === 'running' ? pause() : game.state === 'paused' ? resume() : null;
  if (a === 'tap') a = 'jump';
  if (game.state === 'menu' && (a === 'jump') && $('modal').hidden) return startRun();
  game.action(a);
});

document.addEventListener('visibilitychange', () => { if (document.hidden && game.state === 'running') pause(); });

// ---------- screens ----------
function show(id) {
  for (const s of ['menu', 'pause', 'revive', 'over']) $(s).hidden = s !== id;
  $('hud').hidden = !(id === null || id === 'pause' || id === 'revive');
}

function toast(msg, ms = 1600) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function vibrate(p) { try { navigator.vibrate?.(p); } catch { /* ignore */ } }

function renderWallet() {
  if (!player) return;
  $('menuCoins').textContent = fmt(player.coins);
  $('menuGems').textContent = fmt(player.diamonds);
  $('menuName').textContent = player.isGuest ? 'Guest · Save progress' : player.username;
  const skin = catalog?.skins.find((s) => s.id === player.skin);
  if (skin) {
    $('menuAvatar').style.background = skin.colors.accent;
    $('menuAvatar').style.borderColor = skin.colors.body;
    game.setSkin(skin.colors);
  }
  $('menuBest').textContent = player.bestScore ? `Best ${fmt(player.bestScore)}${player.rank ? ` · Rank #${player.rank}` : ''}` : 'Swipe to dodge. Tap PLAY to start.';
  $('dailyBadge').hidden = !player.daily?.available;
}

function updateHud() {
  $('hudScore').textContent = fmt(game.score);
  $('hudCoins').textContent = fmt(game.coins);
  $('hudGems').textContent = fmt(game.diamonds);
  $('hudMult').hidden = game.multiplier === 1;
  const wrap = $('hudPowers');
  const active = Object.entries(game.power).filter(([, v]) => v > 0);
  const key = active.map(([k]) => k).join(',');
  if (wrap.dataset.key !== key) {
    wrap.dataset.key = key;
    wrap.innerHTML = active.map(([k]) => `<div class="power" data-k="${k}" style="color:${cssColor(POWERUPS[k].color)}">${POWERUPS[k].label}<div class="bar"></div></div>`).join('');
  }
  for (const el of wrap.children) {
    const k = el.dataset.k;
    el.querySelector('.bar').style.transform = `scaleX(${game.power[k] / (game.durations[k] || 8)})`;
  }
}
const cssColor = (c) => `rgb(${c.map((x) => Math.round(x * 255)).join(',')})`;

// ---------- run lifecycle ----------
async function startRun() {
  sfx.click();
  closeModal();
  run = null;
  game.durations = defaultDurations();
  if (online && player) {
    try {
      const r = await api.startRun();
      run = { id: r.runId, revives: 0 };
      game.durations = r.durations;
    } catch (e) {
      handleApiError(e, true);
    }
  }
  game.start();
  show(null);
  updateHud();
  if (!run) toast('Offline run: rewards will not be saved', 2200);
}

function defaultDurations() {
  const d = {};
  for (const k of Object.keys(POWERUPS)) d[k] = catalog ? catalog.durations[player?.upgrades?.[k] || 0] : 8;
  return d;
}

function pause() { if (game.state !== 'running') return; game.state = 'paused'; show('pause'); }
function resume() { if (game.state !== 'paused') return; game.state = 'running'; show(null); last = performance.now(); }

function reviveCost() {
  if (!catalog || !run) return null;
  return catalog.reviveCosts[run.revives] ?? null;
}

function onCrash() {
  const cost = reviveCost();
  if (cost == null || !player || player.diamonds < cost) return endRun();
  $('reviveCost').textContent = cost;
  show('revive');
  let left = 5;
  const tick = () => {
    $('reviveCount').textContent = Math.ceil(left);
    $('reviveRing').style.setProperty('--p', `${(left / 5) * 100}%`);
  };
  tick();
  clearInterval(reviveTimer);
  reviveTimer = setInterval(() => {
    left -= 0.1;
    tick();
    if (left <= 0) { clearInterval(reviveTimer); endRun(); }
  }, 100);
}

async function doRevive() {
  clearInterval(reviveTimer);
  $('btnRevive').disabled = true;
  try {
    const r = await api.revive(run.id);
    player.diamonds = r.diamonds;
    run.revives = r.revives;
    game.revive();
    show(null);
    last = performance.now();
    sfx.reward();
  } catch (e) {
    handleApiError(e);
    endRun();
  } finally {
    $('btnRevive').disabled = false;
  }
}

async function endRun() {
  clearInterval(reviveTimer);
  game.state = 'over';
  const stats = { score: Math.floor(game.score), coins: game.coins, diamonds: game.diamonds, distance: Math.floor(game.distance) };
  $('overScore').textContent = fmt(stats.score);
  $('overDist').textContent = `${fmt(stats.distance)} m`;
  $('overCoins').textContent = fmt(stats.coins);
  $('overGems').textContent = fmt(stats.diamonds);
  $('overBest').hidden = true;
  $('overNote').textContent = run ? 'Saving…' : 'Offline run: not saved.';
  show('over');
  if (!run) return;
  const id = run.id;
  run = null;
  try {
    const r = await api.finishRun(id, stats);
    player = r.player;
    $('overCoins').textContent = fmt(r.result.coins);
    $('overGems').textContent = fmt(r.result.diamonds);
    $('overBest').hidden = !r.newBest;
    if (r.newBest) sfx.reward();
    $('overNote').textContent = `Saved · Wallet ${fmt(player.coins)} coins, ${fmt(player.diamonds)} diamonds${player.rank ? ` · Rank #${player.rank}` : ''}`;
    renderWallet();
  } catch (e) {
    $('overNote').textContent = e.message;
  }
}

function toMenu() {
  game.reset();
  game.state = 'menu';
  show('menu');
  renderWallet();
}

// ---------- modals ----------
function openModal(title, html) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modal').hidden = false;
}
function closeModal() { $('modal').hidden = true; }
$('modalClose').onclick = () => { sfx.click(); closeModal(); };
$('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });

function runnerPreview(c) {
  return `<div class="runner"><div class="b" style="background:${c.body}"></div><div class="s" style="background:${c.accent}"></div><div class="h" style="background:${c.skin}"></div><div class="cap" style="background:${c.accent}"></div><div class="l" style="left:18px;background:${c.body}"></div><div class="l" style="left:33px;background:${c.body}"></div></div>`;
}

function price(p) {
  if (p.diamonds) return `<i class="ico gem"></i> ${fmt(p.diamonds)}`;
  if (p.coins) return `<i class="ico coin"></i> ${fmt(p.coins)}`;
  return 'Free';
}

function openShop(tab = 'skins') {
  if (!player || !catalog) return toast('Connect to the internet to open the shop.');
  const tabs = `<div class="tabs">
    <button class="tab ${tab === 'skins' ? 'on' : ''}" data-tab="skins">Runners</button>
    <button class="tab ${tab === 'power' ? 'on' : ''}" data-tab="power">Power-ups</button>
    <button class="tab ${tab === 'bank' ? 'on' : ''}" data-tab="bank">Bank</button></div>
    <div class="wallet" style="margin-bottom:12px"><div class="chip"><i class="ico coin"></i>${fmt(player.coins)}</div><div class="chip"><i class="ico gem"></i>${fmt(player.diamonds)}</div></div>`;
  let body = '';
  if (tab === 'skins') {
    body = `<div class="grid">${catalog.skins.map((s) => {
      const owned = player.ownedSkins.includes(s.id), on = player.skin === s.id;
      const btn = on ? `<button class="btn" disabled>Selected</button>`
        : owned ? `<button class="btn" data-equip="${s.id}">Select</button>`
        : `<button class="btn btn-play" style="font-size:14px;letter-spacing:0;box-shadow:none" data-buy="${s.id}">${price(s.price)}</button>`;
      return `<div class="item ${on ? 'on' : ''}">${runnerPreview(s.colors)}<h3>${esc(s.name)}</h3>${btn}</div>`;
    }).join('')}</div>`;
  } else if (tab === 'power') {
    body = `<div class="grid">${catalog.upgrades.map((u) => {
      const lvl = player.upgrades[u.id] || 0, max = lvl >= u.max;
      return `<div class="item"><h3>${esc(u.name)}</h3><p>${esc(u.desc)}</p><p>Lasts <b>${catalog.durations[lvl]}s</b>${max ? '' : ` → ${catalog.durations[lvl + 1]}s`}</p>
        <div class="levels">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
        ${max ? '<button class="btn" disabled>Max level</button>' : `<button class="btn" data-up="${u.id}"><i class="ico coin"></i> ${fmt(u.costs[lvl])}</button>`}</div>`;
    }).join('')}</div>`;
  } else {
    const ex = catalog.exchange;
    body = `<div class="item"><h3>Swap diamonds for coins</h3><p>Trade <b>${ex.diamonds}</b> diamonds for <b>${fmt(ex.coins)}</b> coins.</p>
      <button class="btn" data-exchange="1"><i class="ico gem"></i> ${ex.diamonds} → <i class="ico coin"></i> ${fmt(ex.coins)}</button></div>
      <p class="muted small" style="margin-top:14px">Earn diamonds by finding them on the track and from daily rewards.</p>`;
  }
  openModal('Shop', tabs + body);
  const b = $('modalBody');
  b.querySelectorAll('[data-tab]').forEach((el) => (el.onclick = () => { sfx.click(); openShop(el.dataset.tab); }));
  const act = async (fn, okMsg) => {
    try { const r = await fn(); player = { ...player, ...r.player }; renderWallet(); sfx.reward(); toast(okMsg); openShop(tab); }
    catch (e) { handleApiError(e); }
  };
  b.querySelectorAll('[data-buy]').forEach((el) => (el.onclick = () => act(() => api.buySkin(el.dataset.buy), 'Unlocked!')));
  b.querySelectorAll('[data-equip]').forEach((el) => (el.onclick = () => act(() => api.equip(el.dataset.equip), 'Runner selected')));
  b.querySelectorAll('[data-up]').forEach((el) => (el.onclick = () => act(() => api.upgrade(el.dataset.up), 'Upgraded!')));
  b.querySelectorAll('[data-exchange]').forEach((el) => (el.onclick = () => act(() => api.exchange(), 'Coins added')));
}

async function openLeaders() {
  openModal('Leaderboard', '<p class="muted">Loading…</p>');
  try {
    const { top, me } = await api.leaderboard();
    const rows = top.map((r) => `<li class="${player && r.username === player.username ? 'me' : ''}"><span class="rk">#${r.rank}</span><span>${esc(r.username)}</span><span class="sc">${fmt(r.bestScore)}</span></li>`).join('');
    const mine = me && me.rank > top.length ? `<ul class="lb" style="margin-top:10px"><li class="me"><span class="rk">#${me.rank}</span><span>${esc(me.username)} (you)</span><span class="sc">${fmt(me.bestScore)}</span></li></ul>` : '';
    $('modalBody').innerHTML = top.length ? `<ul class="lb">${rows}</ul>${mine}` : '<p class="muted">No scores yet. Be the first!</p>';
  } catch (e) {
    $('modalBody').innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}

function openDaily() {
  if (!player || !catalog) return toast('Connect to the internet to claim rewards.');
  const st = player.daily;
  const days = catalog.daily.map((r, i) => {
    const cls = st.available ? (i < st.day ? 'done' : i === st.day ? 'today' : '') : i <= st.day ? 'done' : '';
    const label = [r.coins ? `<i class="ico coin"></i>${fmt(r.coins)}` : '', r.diamonds ? `<i class="ico gem"></i>${r.diamonds}` : ''].filter(Boolean).join(' ');
    return `<div class="day ${cls}">Day ${i + 1}<b>${label}</b></div>`;
  }).join('');
  openModal('Daily reward', `<div class="days">${days}</div>
    ${st.available ? '<button class="btn btn-play" id="claim" style="width:100%">Claim</button>' : '<p class="muted center">Come back tomorrow to keep your streak.</p>'}
    <p class="muted small">Log in every day for bigger rewards. Miss a day and the streak restarts.</p>`);
  const c = $('claim');
  if (c) c.onclick = async () => {
    c.disabled = true;
    try {
      const r = await api.claimDaily();
      player = { ...player, ...r.player };
      renderWallet();
      sfx.reward();
      toast(`+${[r.reward.coins ? r.reward.coins + ' coins' : '', r.reward.diamonds ? r.reward.diamonds + ' diamonds' : ''].filter(Boolean).join(' & ')}`);
      openDaily();
    } catch (e) { handleApiError(e); c.disabled = false; }
  };
}

function openHelp() {
  openModal('How to play', `<ul class="help">
    <li><b>Swipe left/right</b> (or <kbd>←</kbd> <kbd>→</kbd>) to change lanes.</li>
    <li><b>Swipe up</b> or tap (or <kbd>↑</kbd> / <kbd>Space</kbd>) to jump over low barriers.</li>
    <li><b>Swipe down</b> (or <kbd>↓</kbd>) to slide under high bars. Swipe down in the air to drop fast.</li>
    <li>Cargo pods block the whole lane, so switch lanes.</li>
    <li>Clipping something from the side makes you stumble. Stumble twice in a row and you're out.</li>
    <li>Power-ups: <b style="color:#E63946">Magnet</b> pulls coins in, <b style="color:#4EA8DE">Shield</b> takes one hit, <b style="color:#9BE564">2x</b> doubles your score.</li>
    <li>Spend <b>diamonds</b> to revive, and <b>coins</b> on new runners and longer power-ups in the Shop.</li>
    <li>Pause with <kbd>Esc</kbd> or the ❚❚ button.</li></ul>
    <p class="muted small">Dodge Run is made by <a href="https://sayfandco.com/" target="_blank" rel="noopener" style="color:#C9A55C">Sayf &amp; Co.</a></p>`);
}

function openAccount(mode) {
  if (!player) return toast('Connecting…');
  if (!player.isGuest && mode !== 'login') {
    openModal('Your account', `
      <h3 style="margin:4px 0">${esc(player.username)}</h3>
      <div class="stats">
        <div class="stat"><b>${fmt(player.bestScore)}</b><span>Best score</span></div>
        <div class="stat"><b>${player.rank ? '#' + player.rank : '-'}</b><span>Rank</span></div>
        <div class="stat"><b>${fmt(player.totalRuns)}</b><span>Runs</span></div>
        <div class="stat"><b>${fmt(player.totalDistance)} m</b><span>Total distance</span></div>
        <div class="stat"><b>${fmt(player.totalCoins)}</b><span>Coins collected</span></div>
        <div class="stat"><b>${player.ownedSkins.length}/${catalog?.skins.length ?? '-'}</b><span>Runners</span></div>
      </div>
      <button class="btn btn-ghost" id="logout" style="width:100%">Log out</button>`);
    $('logout').onclick = async () => {
      api.logout();
      player = null;
      closeModal();
      await boot();
      toast('Logged out');
    };
    return;
  }
  const isLogin = mode === 'login';
  openModal(isLogin ? 'Log in' : 'Save your progress', `
    <p class="muted small" style="margin-top:0">${isLogin ? 'Log in to load your coins, diamonds and runners on this device.' : 'Create a free account to keep your coins, diamonds and runners and play on any device.'}</p>
    <form id="authForm" novalidate>
      <label>${isLogin ? 'Username or email' : 'Username'}<input name="u" autocomplete="username" required maxlength="190"></label>
      ${isLogin ? '' : '<label>Email (optional, for account recovery)<input name="e" type="email" autocomplete="email" maxlength="190"></label>'}
      <label>Password<input name="p" type="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" required minlength="8"></label>
      <p class="form-err" id="authErr"></p>
      <button class="btn btn-play" type="submit" style="width:100%;font-size:18px;letter-spacing:1px">${isLogin ? 'Log in' : 'Create account'}</button>
    </form>
    <p class="center muted small">${isLogin ? 'New here?' : 'Already have an account?'} <button class="switch" id="authSwitch">${isLogin ? 'Create an account' : 'Log in'}</button></p>
    ${isLogin ? '' : '<p class="muted small">Your guest progress moves into the new account.</p>'}`);
  $('authSwitch').onclick = () => openAccount(isLogin ? 'register' : 'login');
  $('authForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('button[type=submit]');
    btn.disabled = true;
    $('authErr').textContent = '';
    try {
      player = isLogin ? await api.login(f.u.value, f.p.value) : await api.register(f.u.value, f.p.value, f.e.value);
      online = true;
      renderWallet();
      closeModal();
      sfx.reward();
      toast(isLogin ? `Welcome back, ${player.username}!` : 'Account created. Progress saved!');
    } catch (err) {
      $('authErr').textContent = err.message;
      btn.disabled = false;
    }
  };
}

function handleApiError(e, quiet) {
  if (e.code === 'offline') { online = false; if (!quiet) toast(e.message, 2500); return; }
  if (e.status === 401) { api.logout(); boot(); }
  if (!quiet) toast(e.message, 2200);
}

// ---------- wiring ----------
$('btnPlay').onclick = startRun;
$('btnAgain').onclick = startRun;
$('btnMenu').onclick = () => { sfx.click(); toMenu(); };
$('btnPause').onclick = pause;
$('btnResume').onclick = () => { sfx.click(); resume(); };
$('btnQuit').onclick = () => { sfx.click(); endRun(); };
$('btnRevive').onclick = doRevive;
$('btnSkip').onclick = () => { sfx.click(); endRun(); };
$('btnShop').onclick = () => { sfx.click(); openShop(); };
$('btnLeaders').onclick = () => { sfx.click(); openLeaders(); };
$('btnDaily').onclick = () => { sfx.click(); openDaily(); };
$('btnHelp').onclick = () => { sfx.click(); openHelp(); };
$('btnAccount').onclick = () => { sfx.click(); openAccount(); };
const soundLabel = () => ($('btnSound').textContent = sfx.muted ? '🔇 Sound off' : '🔊 Sound on');
$('btnSound').onclick = () => { sfx.toggle(); soundLabel(); sfx.click(); };
soundLabel();

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('btnInstall').hidden = false; });
$('btnInstall').onclick = async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  $('btnInstall').hidden = true;
};

// Refresh the live wallet when the player returns to the tab.
window.addEventListener('focus', async () => {
  if (game.state !== 'menu' || !api.hasToken()) return;
  try { player = await api.me(); online = true; renderWallet(); } catch { /* ignore */ }
});
window.addEventListener('online', () => { online = true; boot(); });

// ---------- boot ----------
async function boot() {
  try {
    catalog = catalog || (await api.catalog());
    player = api.hasToken() ? await api.me().catch(async (e) => { if (e.status === 401) { api.logout(); return api.guest(); } throw e; }) : await api.guest();
    online = true;
  } catch (e) {
    online = false;
    $('menuName').textContent = 'Offline';
    $('menuBest').textContent = 'Offline: you can still play, but rewards will not be saved.';
    return;
  }
  renderWallet();
}

show('menu');
boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// Expose for automated smoke tests.
window.__dodge = { game, get player() { return player; } };
