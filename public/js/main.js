import { Renderer } from './engine.js';
import { Game, POWERUPS, LANES } from './game.js';
import { bindInput } from './input.js';
import { api } from './api.js';
import { sfx } from './audio.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.floor(n).toLocaleString('en-US');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pref = {
  get(k, d) { try { const v = localStorage.getItem('dodgerun.' + k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dodgerun.' + k, v); } catch { /* ignore */ } },
};

let player = null;    // server profile (live wallet)
let catalog = null;
let online = true;
let run = null;       // { id, revives }
let reviveTimer = null;
let installPrompt = null;
let vibrateOn = pref.get('vibrate', '1') === '1';
let quality = pref.get('quality', 'high');

const setLoad = (p) => { const b = $('loadBar'); if (b) b.style.width = p + '%'; };
setLoad(20);

// ---------- renderer + game ----------
let renderer;
try {
  renderer = new Renderer($('game'));
} catch (e) {
  $('loader').innerHTML = `<div class="card center"><h2>Can't start the game</h2><p class="muted">${esc(e.message)} Your browser or device has 3D graphics switched off. Update the browser, turn on hardware acceleration in its settings, or try another device.</p><p><a class="btn btn-play" href="/">Try again</a></p><p class="small"><a href="/how-to-play">How to play</a> · <a href="https://games.sayfandco.com/">Play our simpler games</a></p></div>`;
  throw e;
}
setLoad(45);

const game = new Game(renderer, {
  onCoin: () => sfx.coin(),
  onDiamond: (g) => { sfx.diamond(); popupAt(g.x, g.y, g.z, '+1 💎', 'big'); flash(); },
  onPowerup: (k, u) => { sfx.power(); popupAt(u.x, u.y + 0.6, u.z, POWERUPS[k].label + '!', 'big'); vibrate(30); flash(); },
  onJump: () => sfx.jump(),
  onSlide: () => sfx.slide(),
  onLand: () => sfx.land(),
  onStumble: () => { sfx.stumble(); vibrate(50); edgeWarn(); toast('Careful! One more bump and you\'re out', 1400); },
  onShieldBreak: () => { sfx.shield(); vibrate(60); flash(); },
  onCrash: () => { sfx.crash(); vibrate([90, 40, 140]); flash(true); sfx.duckMusic(0.08); setTimeout(onCrash, 650); },
  onCount: (n) => showCount(n),
  onHint: (h) => showHint(h),
  onTutorialDone: () => { pref.set('tutorial', '1'); toast('Nice! You\'re ready. Good luck!', 1800); sfx.reward(); },
});
applyQuality();

// ---------- loop ----------
let last = performance.now();
let fpsAcc = 0, fpsN = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  game.update(dt);
  game.render();
  if (game.state === 'running') {
    updateHud();
    sfx.setIntensity((game.speed - 15) / 25 + (game.power.jetpack > 0 ? 0.5 : 0));
  }
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 2) {
    const fps = fpsN / fpsAcc;
    if (fps < 42 && renderer.scale > 0.55) renderer.scale -= 0.12;
    else if (fps > 57 && renderer.scale < 1) renderer.scale = Math.min(1, renderer.scale + 0.05);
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
  if (game.state === 'menu') { if (a === 'jump' && $('modal').hidden && !$('menu').hidden) startRun(); return; }
  game.action(a);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && game.state === 'running') pause(); });
// Start the menu music on the first interaction (browsers block autoplay).
window.addEventListener('pointerdown', () => { if (game.state === 'menu') sfx.startMusic(0); }, { once: true });
window.addEventListener('keydown', () => { if (game.state === 'menu') sfx.startMusic(0); }, { once: true });

// ---------- UI helpers ----------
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

function vibrate(p) { if (!vibrateOn) return; try { navigator.vibrate?.(p); } catch { /* ignore */ } }

function flash(red) {
  const f = $('flash');
  f.classList.toggle('red', !!red);
  f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
}

function edgeWarn() {
  const e = $('edge');
  e.classList.add('warn');
  clearTimeout(edgeWarn._t);
  edgeWarn._t = setTimeout(() => e.classList.remove('warn'), 700);
}

function popupAt(x, y, z, text, cls = '') {
  const p = renderer.project(x, y, z);
  if (!p) return;
  const el = document.createElement('div');
  el.className = 'pop ' + cls;
  el.textContent = text;
  el.style.left = p.x + 'px';
  el.style.top = p.y + 'px';
  $('popups').appendChild(el);
  setTimeout(() => el.remove(), 1000);
}

function showCount(n) {
  const el = $('countdown');
  el.hidden = false;
  el.textContent = n > 0 ? n : 'GO!';
  el.classList.toggle('go', n === 0);
  el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick');
  sfx.count(n);
  if (n === 0) { sfx.whoosh(); setTimeout(() => (el.hidden = true), 800); }
}

function showHint(h) {
  const el = $('hint');
  if (!h) { el.hidden = true; return; }
  $('hintKey').textContent = h.key;
  $('hintText').textContent = h.text;
  el.hidden = false;
}

function applyQuality() {
  game.quality = quality;
  renderer.maxRatio = quality === 'high' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  renderer.scale = 1;
}

function renderWallet() {
  if (!player) return;
  $('menuCoins').textContent = fmt(player.coins);
  $('menuGems').textContent = fmt(player.diamonds);
  $('menuName').textContent = player.isGuest ? 'Guest runner' : player.username;
  $('menuSub').textContent = player.isGuest ? 'Tap to save your progress' : player.rank ? `Rank #${player.rank} · ${fmt(player.totalRuns)} runs` : `${fmt(player.totalRuns)} runs`;
  const skin = catalog?.skins.find((s) => s.id === player.skin);
  if (skin) {
    const av = $('menuAvatar');
    av.style.background = skin.colors.accent;
    av.style.setProperty('--skin', skin.colors.skin);
    av.style.setProperty('--body', skin.colors.body);
    game.setSkin(skin.colors);
  }
  $('menuBest').textContent = player.bestScore ? `🏁 Best ${fmt(player.bestScore)}` : 'Dodge trams, run the rooftops, grab the coins!';
  $('dailyBadge').hidden = !player.daily?.available;
}

const RING = 2 * Math.PI * 22;
function updateHud() {
  $('hudScore').textContent = fmt(game.score);
  $('hudDist').textContent = fmt(game.distance);
  $('hudCoins').textContent = fmt(game.coins);
  $('hudGems').textContent = fmt(game.diamonds);
  $('hudMult').hidden = game.multiplier === 1;
  const wrap = $('hudPowers');
  const active = Object.entries(game.power).filter(([, v]) => v > 0);
  const key = active.map(([k]) => k).join(',');
  if (wrap.dataset.key !== key) {
    wrap.dataset.key = key;
    wrap.innerHTML = active.map(([k]) => {
      const c = cssColor(POWERUPS[k].color);
      return `<div class="power" data-k="${k}"><svg viewBox="0 0 52 52"><circle class="bg" cx="26" cy="26" r="22"/><circle class="fg" cx="26" cy="26" r="22" stroke="${c}" stroke-dasharray="${RING}" stroke-dashoffset="0"/></svg><span>${POWERUPS[k].icon}</span></div>`;
    }).join('');
  }
  for (const el of wrap.children) {
    const k = el.dataset.k;
    const f = game.power[k] / (game.durations[k] || 8);
    el.querySelector('.fg').style.strokeDashoffset = String(RING * (1 - f));
    el.classList.toggle('ending', game.power[k] < 2);
  }
}
const cssColor = (c) => `rgb(${c.map((x) => Math.round(x * 255)).join(',')})`;

// ---------- run lifecycle ----------
async function startRun() {
  if (startRun.busy) return;
  startRun.busy = true;
  sfx.unlock(); sfx.click();
  closeModal();
  run = null;
  game.durations = defaultDurations();
  if (online && player) {
    try {
      const r = await api.startRun();
      run = { id: r.runId, revives: 0 };
      game.durations = { ...game.durations, ...r.durations };
    } catch (e) {
      handleApiError(e, true);
    }
  }
  const tutorial = pref.get('tutorial', '0') !== '1';
  game.start({ tutorial });
  show(null);
  $('hint').hidden = true;
  $('popups').innerHTML = '';
  updateHud();
  sfx.startMusic(0.1);
  if (!run) toast('Offline run: rewards will not be saved', 2200);
  startRun.busy = false;
}

function defaultDurations() {
  const d = {};
  for (const k of Object.keys(POWERUPS)) d[k] = catalog ? catalog.durations[player?.upgrades?.[k] || 0] : 8;
  return d;
}

function pause() {
  if (game.state !== 'running') return;
  game.state = 'paused';
  $('pauseStats').textContent = `${fmt(game.score)} points · ${fmt(game.distance)} m`;
  show('pause');
  sfx.duckMusic(0.1);
}
function resume() {
  if (game.state !== 'paused') return;
  closeModal();
  game.state = 'running';
  show(null);
  last = performance.now();
  sfx.duckMusic(0.32);
}

function reviveCost() {
  if (!catalog || !run) return null;
  return catalog.reviveCosts[run.revives] ?? null;
}

function onCrash() {
  const cost = reviveCost();
  if (cost == null || !player || player.diamonds < cost) return endRun();
  $('reviveCost').textContent = cost;
  $('reviveSub').textContent = player.bestScore && game.score < player.bestScore
    ? `${fmt(player.bestScore - game.score)} points to beat your best!`
    : 'You\'re on a record run!';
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
    sfx.duckMusic(0.32);
  } catch (e) {
    handleApiError(e);
    endRun();
  } finally {
    $('btnRevive').disabled = false;
  }
}

function countUp(el, to, ms = 900) {
  const t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / ms);
    el.textContent = fmt(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

async function endRun() {
  clearInterval(reviveTimer);
  game.state = 'over';
  sfx.stopMusic();
  const stats = { score: Math.floor(game.score), coins: game.coins, diamonds: game.diamonds, distance: Math.floor(game.distance) };
  const prevBest = player?.bestScore || 0;
  countUp($('overScore'), stats.score);
  $('overDist').textContent = fmt(stats.distance);
  $('overCoins').textContent = fmt(stats.coins);
  $('overGems').textContent = fmt(stats.diamonds);
  $('overBest').hidden = true;
  const bar = $('overProgress').querySelector('i');
  bar.style.width = '0';
  $('overProgressText').textContent = prevBest ? `Best ${fmt(prevBest)}` : 'First run!';
  requestAnimationFrame(() => (bar.style.width = `${Math.min(100, prevBest ? (stats.score / prevBest) * 100 : 100)}%`));
  $('overNote').textContent = run ? 'Saving…' : 'Offline run: not saved.';
  $('overNudge').hidden = !(player && player.isGuest && player.totalRuns >= 1);
  show('over');
  $('hint').hidden = true;
  game._lastStats = stats;
  if (!run) return;
  const id = run.id;
  run = null;
  try {
    const r = await api.finishRun(id, stats);
    player = r.player;
    $('overCoins').textContent = fmt(r.result.coins);
    $('overGems').textContent = fmt(r.result.diamonds);
    if (r.newBest) {
      $('overBest').hidden = false;
      $('overProgressText').textContent = prevBest ? `Beat your best by ${fmt(r.result.score - prevBest)}!` : 'Personal best set!';
      sfx.reward();
      vibrate([40, 30, 40]);
    } else if (prevBest) {
      $('overProgressText').textContent = `${fmt(prevBest - r.result.score)} to beat your best`;
    }
    $('overNote').textContent = `Saved · Wallet ${fmt(player.coins)} coins, ${fmt(player.diamonds)} diamonds${player.rank ? ` · Rank #${player.rank}` : ''}`;
    $('overNudge').hidden = !player.isGuest || player.totalRuns < 2;
    renderWallet();
  } catch (e) {
    $('overNote').textContent = e.message;
  }
}

async function share() {
  const s = game._lastStats || { score: 0, distance: 0 };
  const text = `I scored ${fmt(s.score)} and ran ${fmt(s.distance)} m in Dodge Run by Sayf & Co. Can you beat me?`;
  const url = location.origin;
  try {
    if (navigator.share) await navigator.share({ title: 'Dodge Run', text, url });
    else { await navigator.clipboard.writeText(`${text} ${url}`); toast('Copied. Paste it anywhere to challenge friends!'); }
  } catch { /* cancelled */ }
}

function toMenu() {
  game.reset();
  game.state = 'menu';
  show('menu');
  renderWallet();
  sfx.startMusic(0);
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
  return `<div class="runner"><div class="b" style="background:${c.body}"></div><div class="s" style="background:${c.accent}"></div><div class="h" style="background:${c.skin}"></div><div class="cap" style="background:${c.accent}"></div><div class="l" style="left:21px;background:${c.body};filter:brightness(.6)"></div><div class="l" style="left:36px;background:${c.body};filter:brightness(.6)"></div><div class="f" style="left:19px;background:${c.accent}"></div><div class="f" style="left:36px;background:${c.accent}"></div></div>`;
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
      const afford = (player.coins >= (s.price.coins || 0)) && (player.diamonds >= (s.price.diamonds || 0));
      const btn = on ? `<button class="btn" disabled>Selected</button>`
        : owned ? `<button class="btn" data-equip="${s.id}">Select</button>`
        : `<button class="btn btn-play" ${afford ? '' : 'style="filter:grayscale(.6) brightness(.8)"'} data-buy="${s.id}">${price(s.price)}</button>`;
      return `<div class="item ${on ? 'on' : ''}">${runnerPreview(s.colors)}<h3>${esc(s.name)}</h3>${btn}</div>`;
    }).join('')}</div>`;
  } else if (tab === 'power') {
    body = `<div class="grid">${catalog.upgrades.map((u) => {
      const lvl = player.upgrades[u.id] || 0, max = lvl >= u.max;
      const P = POWERUPS[u.id];
      return `<div class="item"><div class="p-ico" style="box-shadow:inset 0 0 0 2px ${P ? cssColor(P.color) : '#fff'}">${P ? P.icon : '★'}</div><h3>${esc(u.name)}</h3><p>${esc(u.desc)}</p><p>Lasts <b>${catalog.durations[lvl]}s</b>${max ? '' : ` → <b>${catalog.durations[lvl + 1]}s</b>`}</p>
        <div class="levels">${Array.from({ length: u.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
        ${max ? '<button class="btn" disabled>Max level</button>' : `<button class="btn" data-up="${u.id}"><i class="ico coin"></i> ${fmt(u.costs[lvl])}</button>`}</div>`;
    }).join('')}</div>`;
  } else {
    const ex = catalog.exchange;
    body = `<div class="item"><div class="p-ico">💱</div><h3>Swap diamonds for coins</h3><p>Trade <b>${ex.diamonds}</b> diamonds for <b>${fmt(ex.coins)}</b> coins.</p>
      <button class="btn" data-exchange="1"><i class="ico gem"></i> ${ex.diamonds} → <i class="ico coin"></i> ${fmt(ex.coins)}</button></div>
      <p class="muted small" style="margin-top:14px">💎 Find diamonds on the track (look for the glow!) and collect them from daily rewards.</p>`;
  }
  openModal('Shop', tabs + body);
  const b = $('modalBody');
  b.querySelectorAll('[data-tab]').forEach((el) => (el.onclick = () => { sfx.click(); openShop(el.dataset.tab); }));
  const act = async (el, fn, okMsg) => {
    el.disabled = true;
    try { const r = await fn(); player = { ...player, ...r.player }; renderWallet(); sfx.reward(); vibrate(30); toast(okMsg); openShop(tab); }
    catch (e) { handleApiError(e); el.disabled = false; }
  };
  b.querySelectorAll('[data-buy]').forEach((el) => (el.onclick = () => act(el, () => api.buySkin(el.dataset.buy), 'Unlocked! 🎉')));
  b.querySelectorAll('[data-equip]').forEach((el) => (el.onclick = () => act(el, () => api.equip(el.dataset.equip), 'Runner selected')));
  b.querySelectorAll('[data-up]').forEach((el) => (el.onclick = () => act(el, () => api.upgrade(el.dataset.up), 'Upgraded! ⚡')));
  b.querySelectorAll('[data-exchange]').forEach((el) => (el.onclick = () => act(el, () => api.exchange(), 'Coins added')));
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
    ${st.available ? '<button class="btn btn-play" id="claim" style="width:100%">Claim reward</button>' : '<p class="muted center">Come back tomorrow to keep your streak 🔥</p>'}
    <p class="muted small">Play every day for bigger rewards. Miss a day and the streak starts again.</p>`);
  const c = $('claim');
  if (c) c.onclick = async () => {
    c.disabled = true;
    try {
      const r = await api.claimDaily();
      player = { ...player, ...r.player };
      renderWallet();
      sfx.reward(); vibrate([30, 30, 30]);
      toast(`+${[r.reward.coins ? fmt(r.reward.coins) + ' coins' : '', r.reward.diamonds ? r.reward.diamonds + ' diamonds' : ''].filter(Boolean).join(' & ')} 🎉`);
      openDaily();
    } catch (e) { handleApiError(e); c.disabled = false; }
  };
}

function openSettings() {
  const sw = (id, on) => `<button class="switch-t ${on ? 'on' : ''}" id="${id}" aria-pressed="${on}"></button>`;
  openModal('Settings', `<div class="settings">
    <div class="row"><span>Sound effects</span>${sw('setSfx', sfx.sfxOn)}</div>
    <div class="row"><span>Music</span>${sw('setMusic', sfx.musicOn)}</div>
    <div class="row"><span>Vibration<small>On supported phones</small></span>${sw('setVib', vibrateOn)}</div>
    <div class="row"><span>Graphics<small>Use Low on older phones</small></span><div class="seg"><button data-q="high" class="${quality === 'high' ? 'on' : ''}">High</button><button data-q="low" class="${quality === 'low' ? 'on' : ''}">Low</button></div></div>
    <div class="row"><span>Tutorial<small>Replay it on your next run</small></span><button class="btn" id="setTut" style="min-width:0;padding:8px 14px;margin:0">Replay</button></div>
    <div class="row"><span>How to play</span><button class="btn" id="setHelp" style="min-width:0;padding:8px 14px;margin:0">Open</button></div>
    <div class="row"><span>Account<small>${player ? esc(player.isGuest ? 'Guest: progress saved on this device' : player.username) : 'Offline'}</small></span><button class="btn" id="setAcc" style="min-width:0;padding:8px 14px;margin:0">${player?.isGuest ? 'Save' : 'View'}</button></div>
    <div class="row" id="installRow" ${installPrompt ? '' : 'hidden'}><span>Install app<small>Play full-screen from your home screen</small></span><button class="btn" id="setInstall" style="min-width:0;padding:8px 14px;margin:0">Install</button></div>
  </div>
  <p class="muted small" style="margin-top:14px">Dodge Run is made by <a href="https://sayfandco.com/" target="_blank" rel="noopener" style="color:#C9A55C">Sayf &amp; Co.</a></p>`);
  const toggle = (id, get, set) => { $(id).onclick = () => { const v = !get(); set(v); $(id).classList.toggle('on', v); sfx.click(); }; };
  toggle('setSfx', () => sfx.sfxOn, (v) => sfx.setSfx(v));
  toggle('setMusic', () => sfx.musicOn, (v) => { sfx.setMusic(v); if (v) sfx.startMusic(game.state === 'menu' ? 0 : 0.3); });
  toggle('setVib', () => vibrateOn, (v) => { vibrateOn = v; pref.set('vibrate', v ? '1' : '0'); vibrate(30); });
  $('modalBody').querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => {
    quality = b.dataset.q; pref.set('quality', quality); applyQuality(); sfx.click(); openSettings();
  }));
  $('setTut').onclick = () => { pref.set('tutorial', '0'); toast('The tutorial will play on your next run'); };
  $('setHelp').onclick = openHelp;
  $('setAcc').onclick = () => openAccount();
  const inst = $('setInstall');
  if (inst) inst.onclick = install;
}

function openHelp() {
  openModal('How to play', `<ul class="help">
    <li><b>Swipe left/right</b> (or <kbd>←</kbd> <kbd>→</kbd>) to change lanes.</li>
    <li><b>Swipe up</b> or tap (<kbd>↑</kbd> / <kbd>Space</kbd>) to jump over barriers.</li>
    <li><b>Swipe down</b> (<kbd>↓</kbd>) to slide under signs. Swipe down in the air to drop fast.</li>
    <li>Trams block a lane. Run up a <b>ramp</b> to race along the tram roofs!</li>
    <li>Clip something from the side and you stumble. Stumble twice in a row and you're out.</li>
    <li>Power-ups: 🧲 <b>Magnet</b> pulls in coins, 🛡️ <b>Shield</b> takes a hit, ✖2 <b>2x Score</b>, 🚀 <b>Jetpack</b> flies you over everything, 👟 <b>Super Jump</b> lets you leap onto trams.</li>
    <li>Spend <b>diamonds</b> to revive, and <b>coins</b> on new runners and longer power-ups.</li>
    <li>Pause with <kbd>Esc</kbd> or the pause button.</li></ul>`);
}

function openAccount(mode) {
  if (!player) return toast('Connecting…');
  if (!player.isGuest && mode !== 'login') {
    openModal('Your account', `
      <div style="display:flex;align-items:center;gap:12px"><span class="avatar" style="width:52px;height:52px;${$('menuAvatar').getAttribute('style') || ''}"></span><h3 style="margin:0;font-size:22px">${esc(player.username)}</h3></div>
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
      toast(isLogin ? `Welcome back, ${player.username}!` : 'Account created. Progress saved! 🎉');
      $('overNudge').hidden = true;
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

async function install() {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
}

// ---------- wiring ----------
const on = (id, fn) => { $(id).onclick = (e) => { sfx.unlock(); fn(e); }; };
on('btnPlay', startRun);
on('btnAgain', startRun);
on('btnMenu', () => { sfx.click(); toMenu(); });
on('btnShare', share);
on('btnPause', pause);
on('btnResume', () => { sfx.click(); resume(); });
on('btnPauseSettings', () => { sfx.click(); openSettings(); });
on('btnQuit', () => { sfx.click(); endRun(); });
on('btnRevive', doRevive);
on('btnSkip', () => { sfx.click(); endRun(); });
on('btnShop', () => { sfx.click(); openShop(); });
on('walletCoins', () => { sfx.click(); openShop('power'); });
on('walletGems', () => { sfx.click(); openShop('bank'); });
on('btnLeaders', () => { sfx.click(); openLeaders(); });
on('btnDaily', () => { sfx.click(); openDaily(); });
on('btnSettings', () => { sfx.click(); openSettings(); });
on('btnAccount', () => { sfx.click(); openAccount(); });
on('overNudge', () => { sfx.click(); openAccount(); });

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });

window.addEventListener('focus', async () => {
  if (game.state !== 'menu' || !api.hasToken()) return;
  try { player = await api.me(); online = true; renderWallet(); } catch { /* ignore */ }
});
window.addEventListener('online', () => { online = true; boot(); });

// ---------- boot ----------
async function boot() {
  try {
    catalog = catalog || (await api.catalog());
    setLoad(75);
    player = api.hasToken() ? await api.me().catch(async (e) => { if (e.status === 401) { api.logout(); return api.guest(); } throw e; }) : await api.guest();
    online = true;
    renderWallet();
  } catch {
    online = false;
    $('menuName').textContent = 'Offline';
    $('menuSub').textContent = 'Rewards will not be saved';
    $('menuBest').textContent = 'You can still play while offline.';
  }
}

(async () => {
  await Promise.race([boot(), new Promise((r) => setTimeout(r, 4000))]);
  setLoad(100);
  await (document.fonts?.ready?.catch(() => {}) ?? Promise.resolve());
  game.refreshTextures();
  show('menu');
  setTimeout(() => $('loader').classList.add('out'), 150);
  setTimeout(() => $('loader').remove(), 800);
})();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

// Expose for automated smoke tests.
window.__dodge = { game, renderer, get player() { return player; }, LANES };
