'use strict';
// JSON-file store for local development and tests. Not for production.
const fs = require('fs');
const path = require('path');

function create(dir) {
  const file = path.join(dir, 'dodge-run.json');
  let db = { nextId: 1, players: {}, runs: {} };
  let queue = Promise.resolve();
  let saveTimer = null;

  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));

  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(db));
      fs.renameSync(file + '.tmp', file);
    }, 50);
  }

  const t = {
    async getPlayer(id) { return clone(db.players[id]) || null; },
    async findPlayer(where) {
      const [k, v] = Object.entries(where)[0];
      return clone(Object.values(db.players).find((p) => p[k] === v)) || null;
    },
    async insertPlayer(obj) {
      for (const k of ['username_lower', 'email_lower']) {
        if (obj[k] && Object.values(db.players).some((p) => p[k] === obj[k])) {
          const e = new Error('duplicate'); e.code = 'ER_DUP_ENTRY'; throw e;
        }
      }
      const id = db.nextId++;
      db.players[id] = { ...clone(obj), id };
      return id;
    },
    async updatePlayer(id, patch) {
      for (const k of ['username_lower', 'email_lower']) {
        if (patch[k] && Object.values(db.players).some((p) => p.id !== id && p[k] === patch[k])) {
          const e = new Error('duplicate'); e.code = 'ER_DUP_ENTRY'; throw e;
        }
      }
      Object.assign(db.players[id], clone(patch));
    },
    async insertRun(obj) { db.runs[obj.id] = clone(obj); },
    async getRun(id) { return clone(db.runs[id]) || null; },
    async updateRun(id, patch) { Object.assign(db.runs[id], clone(patch)); },
  };

  return {
    kind: 'file',
    async init() {
      if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, 'utf8'));
    },
    tx(fn) {
      // Serialise transactions so read-modify-write is atomic.
      const run = queue.then(async () => {
        const snapshot = JSON.stringify(db);
        try {
          const out = await fn(t);
          save();
          return out;
        } catch (e) {
          db = JSON.parse(snapshot); // roll back
          throw e;
        }
      });
      queue = run.catch(() => {});
      return run;
    },
    async leaderboard(limit) {
      return Object.values(db.players)
        .filter((p) => p.best_score > 0)
        .sort((a, b) => b.best_score - a.best_score || a.id - b.id)
        .slice(0, limit)
        .map((p) => ({ id: p.id, username: p.username, best_score: p.best_score, skin: p.skin }));
    },
    async rankOf(score) {
      return Object.values(db.players).filter((p) => p.best_score > score).length + 1;
    },
    async close() {},
  };
}

module.exports = { create };
