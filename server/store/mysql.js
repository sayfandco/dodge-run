'use strict';
const fs = require('fs');
const path = require('path');

const JSON_COLS = ['owned_skins', 'upgrades'];

function decode(row) {
  if (!row) return null;
  const p = { ...row };
  for (const c of JSON_COLS) if (typeof p[c] === 'string') p[c] = JSON.parse(p[c] || 'null');
  for (const [k, v] of Object.entries(p)) if (typeof v === 'bigint') p[k] = Number(v);
  if ('is_guest' in p) p.is_guest = !!p.is_guest;
  return p;
}

function encode(obj) {
  const o = { ...obj };
  for (const c of JSON_COLS) if (c in o) o[c] = JSON.stringify(o[c]);
  if ('is_guest' in o) o.is_guest = o.is_guest ? 1 : 0;
  return o;
}

const ALLOWED = new Set([
  'username', 'username_lower', 'email', 'email_lower', 'pass_hash', 'is_guest', 'coins', 'diamonds',
  'best_score', 'total_runs', 'total_distance', 'total_coins', 'skin', 'owned_skins', 'upgrades',
  'daily_streak', 'last_daily', 'token_version', 'created_at', 'updated_at',
  'id', 'player_id', 'started_at', 'ended_at', 'score', 'distance', 'revives', 'status',
]);

function cols(obj) {
  const keys = Object.keys(obj);
  for (const k of keys) if (!ALLOWED.has(k)) throw new Error('bad column ' + k);
  return keys;
}

function create(cfg) {
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool({
    ...cfg,
    waitForConnections: true,
    connectionLimit: 10,
    supportBigNumbers: true,
    bigNumberStrings: false,
    multipleStatements: true,
  });

  function txApi(conn) {
    return {
      async getPlayer(id) {
        const [rows] = await conn.query('SELECT * FROM players WHERE id = ? FOR UPDATE', [id]);
        return decode(rows[0]);
      },
      async findPlayer(where) {
        const [k, v] = Object.entries(where)[0];
        if (!['username_lower', 'email_lower'].includes(k)) throw new Error('bad lookup');
        const [rows] = await conn.query(`SELECT * FROM players WHERE ${k} = ? FOR UPDATE`, [v]);
        return decode(rows[0]);
      },
      async insertPlayer(obj) {
        const o = encode(obj);
        const keys = cols(o);
        const [res] = await conn.query(
          `INSERT INTO players (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
          keys.map((k) => o[k])
        );
        return res.insertId;
      },
      async updatePlayer(id, patch) {
        const o = encode(patch);
        const keys = cols(o);
        if (!keys.length) return;
        await conn.query(`UPDATE players SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => o[k]), id]);
      },
      async insertRun(obj) {
        const keys = cols(obj);
        await conn.query(`INSERT INTO runs (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`, keys.map((k) => obj[k]));
      },
      async getRun(id) {
        const [rows] = await conn.query('SELECT * FROM runs WHERE id = ? FOR UPDATE', [id]);
        return decode(rows[0]);
      },
      async updateRun(id, patch) {
        const keys = cols(patch);
        await conn.query(`UPDATE runs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => patch[k]), id]);
      },
    };
  }

  return {
    kind: 'mysql',
    async init() {
      const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      await pool.query(sql);
    },
    async tx(fn) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const out = await fn(txApi(conn));
        await conn.commit();
        return out;
      } catch (e) {
        await conn.rollback().catch(() => {});
        throw e;
      } finally {
        conn.release();
      }
    },
    async leaderboard(limit) {
      const [rows] = await pool.query(
        'SELECT id, username, best_score, skin FROM players WHERE best_score > 0 ORDER BY best_score DESC, id ASC LIMIT ?',
        [limit]
      );
      return rows.map(decode);
    },
    async rankOf(score) {
      const [rows] = await pool.query('SELECT COUNT(*) AS n FROM players WHERE best_score > ?', [score]);
      return Number(rows[0].n) + 1;
    },
    async close() { await pool.end(); },
  };
}

module.exports = { create };
