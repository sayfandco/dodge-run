'use strict';
// All game-economy rules live on the server. The client only displays them.

const SKINS = [
  { id: 'sayf',    name: 'Sayf',        price: { coins: 0 },        colors: { body: '#0F1D30', accent: '#C9A55C', skin: '#C68B59' } },
  { id: 'ember',   name: 'Ember',       price: { coins: 2500 },     colors: { body: '#7A1E1E', accent: '#FFB347', skin: '#E0AC69' } },
  { id: 'mint',    name: 'Mint',        price: { coins: 5000 },     colors: { body: '#1E6F5C', accent: '#E8F6EF', skin: '#8D5524' } },
  { id: 'nova',    name: 'Nova',        price: { coins: 12000 },    colors: { body: '#3B1E6F', accent: '#5CE1E6', skin: '#F1C27D' } },
  { id: 'royal',   name: 'Royal Gold',  price: { diamonds: 60 },    colors: { body: '#C9A55C', accent: '#0F1D30', skin: '#C68B59' } },
  { id: 'shadow',  name: 'Shadow',      price: { diamonds: 150 },   colors: { body: '#111111', accent: '#E63946', skin: '#5C3A21' } },
];

// Power-up upgrades: each level adds seconds to the power-up's duration.
const UPGRADES = [
  { id: 'magnet',     name: 'Coin Magnet',   desc: 'Pulls in coins from every lane.' },
  { id: 'shield',     name: 'Shield',        desc: 'Absorbs one crash.' },
  { id: 'multiplier', name: '2x Score',      desc: 'Doubles score while active.' },
  { id: 'jetpack',    name: 'Jetpack',       desc: 'Fly above the traffic through a trail of sky coins.' },
  { id: 'sneakers',   name: 'Super Jump',    desc: 'Jump high enough to land on tram roofs.' },
];
const UPGRADE_COSTS = [500, 1500, 3500, 7500, 15000]; // cost to reach level 1..5
const MAX_UPGRADE = UPGRADE_COSTS.length;
const powerupDuration = (level) => 8 + 2 * level; // seconds

const DAILY_REWARDS = [
  { coins: 100 }, { coins: 200 }, { coins: 300 }, { diamonds: 2 },
  { coins: 500 }, { coins: 750 }, { diamonds: 5, coins: 1000 },
];

const REVIVE_COSTS = [1, 2, 4, 8]; // diamonds for the 1st..4th revive in one run
const EXCHANGE = { diamonds: 10, coins: 1500 };

// Anti-cheat limits used to check a finished run against server time.
const LIMITS = {
  maxSpeed: 42,          // m/s; the client caps at 40
  coinsPerMeter: 0.8,
  coinBase: 30,
  diamondsPerMeter: 1 / 250,
  diamondBase: 3,
  pointsPerCoin: 5,
  maxMultiplier: 2,
  maxRunMs: 2 * 60 * 60 * 1000,
};

const STARTING_WALLET = { coins: 250, diamonds: 5 };

function catalog() {
  return {
    skins: SKINS,
    upgrades: UPGRADES.map((u) => ({ ...u, costs: UPGRADE_COSTS, max: MAX_UPGRADE })),
    durations: Array.from({ length: MAX_UPGRADE + 1 }, (_, l) => powerupDuration(l)),
    daily: DAILY_REWARDS,
    reviveCosts: REVIVE_COSTS,
    exchange: EXCHANGE,
  };
}

// Clamp what the client claims to what is physically possible in the elapsed time.
function settleRun(claim, elapsedMs, revives) {
  const toInt = (v) => Math.max(0, Math.floor(Number(v) || 0));
  // Revives pause the clock for a few seconds; give a small allowance.
  const seconds = elapsedMs / 1000 + revives * 3;
  const maxDistance = seconds * LIMITS.maxSpeed + 50;
  const distance = Math.min(toInt(claim.distance), Math.floor(maxDistance));
  const coins = Math.min(toInt(claim.coins), Math.floor(distance * LIMITS.coinsPerMeter + LIMITS.coinBase));
  const diamonds = Math.min(toInt(claim.diamonds), Math.floor(distance * LIMITS.diamondsPerMeter + LIMITS.diamondBase));
  const maxScore = Math.floor((distance + coins * LIMITS.pointsPerCoin) * LIMITS.maxMultiplier * 1.05 + 100);
  const score = Math.min(toInt(claim.score), maxScore);
  const adjusted =
    distance !== toInt(claim.distance) || coins !== toInt(claim.coins) ||
    diamonds !== toInt(claim.diamonds) || score !== toInt(claim.score);
  return { distance, coins, diamonds, score, adjusted };
}

function todayUTC(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

// Returns { available, day (0-6 index of the reward), streak } for the daily reward.
function dailyStatus(player, today = todayUTC()) {
  if (!player.last_daily) return { available: true, day: 0, streak: 0 };
  const gap = daysBetween(player.last_daily, today);
  if (gap <= 0) return { available: false, day: (player.daily_streak - 1) % DAILY_REWARDS.length, streak: player.daily_streak };
  const streak = gap === 1 ? player.daily_streak : 0; // missed a day -> streak resets
  return { available: true, day: streak % DAILY_REWARDS.length, streak };
}

module.exports = {
  SKINS, UPGRADES, UPGRADE_COSTS, MAX_UPGRADE, DAILY_REWARDS, REVIVE_COSTS, EXCHANGE, LIMITS,
  STARTING_WALLET, catalog, settleRun, dailyStatus, todayUTC, powerupDuration,
};
