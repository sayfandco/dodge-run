'use strict';
// Entry point. Starts the server unconditionally (Hostinger's Node.js runner
// does not support a require.main guard).
const { start } = require('./app');

start().catch((e) => {
  console.error('[dodge-run] failed to start:', e);
  process.exit(1);
});
