'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Minimal .env loader (no dependency). Real environment variables win.
function loadDotEnv() {
  const file = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
}
loadDotEnv();

const env = process.env;
const isProd = env.NODE_ENV === 'production';

let tokenSecret = env.TOKEN_SECRET;
if (!tokenSecret || tokenSecret.length < 32) {
  if (isProd && env.DB_NAME) {
    console.warn('[dodge-run] TOKEN_SECRET is missing or short. Set a long random TOKEN_SECRET; sessions reset on every restart until you do.');
  }
  tokenSecret = crypto.randomBytes(48).toString('hex');
}

module.exports = {
  port: Number(env.PORT) || 3000,
  tokenSecret,
  tokenTtlDays: 60,
  db: env.DB_NAME
    ? {
        // 'localhost' can resolve to IPv6 (::1), which MySQL users may not be granted on.
        host: !env.DB_HOST || env.DB_HOST === 'localhost' ? '127.0.0.1' : env.DB_HOST,
        port: Number(env.DB_PORT) || 3306,
        user: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME,
      }
    : null,
  dataDir: env.DATA_DIR || path.join(__dirname, '..', 'data'),
  publicDir: path.join(__dirname, '..', 'public'),
};
