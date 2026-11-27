'use strict';
// Storage facade. Both backends expose the same API:
//   init()
//   tx(async (t) => ...)  — t: getPlayer(id), findPlayer({ username_lower | email_lower }),
//                           insertPlayer(obj) -> id, updatePlayer(id, patch),
//                           insertRun(obj), getRun(id), updateRun(id, patch)
//                           (rows read inside tx are locked until it ends)
//   leaderboard(limit), rankOf(score)
const config = require('../config');

function create() {
  if (config.db) return require('./mysql').create(config.db);
  return require('./file').create(config.dataDir);
}

module.exports = { create };
