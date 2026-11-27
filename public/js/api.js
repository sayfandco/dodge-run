// Thin client for the Dodge Run API. Keeps the login token in localStorage.
const KEY = 'dodgerun.token';

function getToken() { try { return localStorage.getItem(KEY); } catch { return null; } }
function setToken(t) { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* private mode */ } }

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

async function req(method, path, body) {
  const token = getToken();
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('You are offline. Your progress will not be saved until you reconnect.', 0, 'offline');
  }
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok) throw new ApiError(data.error || 'Request failed', res.status, data.code);
  return data;
}

export const api = {
  hasToken: () => !!getToken(),
  logout: () => setToken(null),
  catalog: () => req('GET', '/api/catalog'),
  async guest() { const d = await req('POST', '/api/auth/guest'); setToken(d.token); return d.player; },
  async register(username, password, email) { const d = await req('POST', '/api/auth/register', { username, password, email }); setToken(d.token); return d.player; },
  async login(login, password) { const d = await req('POST', '/api/auth/login', { login, password }); setToken(d.token); return d.player; },
  me: async () => (await req('GET', '/api/me')).player,
  startRun: () => req('POST', '/api/runs/start'),
  revive: (runId) => req('POST', '/api/runs/revive', { runId }),
  finishRun: (runId, stats) => req('POST', '/api/runs/finish', { runId, ...stats }),
  buySkin: (skinId) => req('POST', '/api/shop/skin', { skinId }),
  equip: (skinId) => req('POST', '/api/shop/equip', { skinId }),
  upgrade: (upgradeId) => req('POST', '/api/shop/upgrade', { upgradeId }),
  exchange: () => req('POST', '/api/shop/exchange'),
  claimDaily: () => req('POST', '/api/daily/claim'),
  leaderboard: () => req('GET', '/api/leaderboard'),
};
