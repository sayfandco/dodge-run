'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { createApi, HttpError } = require('./api');
const storeFactory = require('./store');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; base-uri 'self'; frame-ancestors 'self'",
};

// Simple fixed-window rate limiter per IP and bucket.
function rateLimiter() {
  const hits = new Map();
  setInterval(() => hits.clear(), 60_000).unref();
  return (ip, bucket, max) => {
    const k = bucket + '|' + ip;
    const n = (hits.get(k) || 0) + 1;
    hits.set(k, n);
    return n <= max;
  };
}

function clientIp(req) {
  // The host's proxy adds the real address last; anything before it can be typed by the visitor.
  const fwd = req.headers['x-forwarded-for'];
  return (fwd ? String(fwd).split(',').pop() : req.socket.remoteAddress || '').trim();
}

function readJson(req, limit = 16 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Request too large.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new HttpError(400, 'Invalid JSON.'));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (urlPath === '/how-to-play' || urlPath === '/how-to-play/') urlPath = '/how-to-play.html';
  if (urlPath.endsWith('/')) urlPath += 'index.html';
  const file = path.normalize(path.join(config.publicDir, urlPath));
  if (!file.startsWith(config.publicDir + path.sep)) return send(res, 403, 'Forbidden');

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // Unknown paths fall back to the game page (single-page app).
      if (!path.extname(urlPath)) return serveFile(res, path.join(config.publicDir, 'index.html'), req);
      return send(res, 404, 'Not found', { 'Content-Type': MIME['.txt'] });
    }
    serveFile(res, file, req, st);
  });
}

function serveFile(res, file, req, st) {
  const ext = path.extname(file);
  // HTML and the service worker must revalidate so updates reach players quickly.
  const noCache = ext === '.html' || path.basename(file) === 'sw.js' || ext === '.webmanifest';
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=3600',
  };
  if (st) headers['Last-Modified'] = st.mtime.toUTCString();
  if (st && req.headers['if-modified-since'] && new Date(req.headers['if-modified-since']) >= new Date(st.mtime.toUTCString())) {
    return send(res, 304, '', headers);
  }
  res.writeHead(200, { ...SECURITY_HEADERS, ...headers });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

async function start({ port = config.port, store } = {}) {
  store = store || storeFactory.create();
  const { routes } = createApi(store);
  const allow = rateLimiter();
  // Listen first (hosts expect listen() quickly), connect the database in the background.
  let ready = null;
  const init = () => (ready = store.init().catch((e) => { ready = null; throw e; }));
  init();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (/^www\./i.test(req.headers.host || '')) {
      return send(res, 301, '', { Location: 'https://dodgerun.sayfandco.com' + url.pathname + url.search });
    }
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      return serveStatic(req, res);
    }

    const ip = clientIp(req);
    const isAuth = url.pathname.startsWith('/api/auth/');
    if (!allow(ip, 'all', 300) || (isAuth && !allow(ip, 'auth', 20))) {
      return sendJson(res, 429, { error: 'Too many requests. Slow down a little.', code: 'rate' });
    }

    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) return sendJson(res, 404, { error: 'Not found', code: 'not_found' });
    try {
      await (ready || init());
      const body = req.method === 'POST' ? await readJson(req) : {};
      const out = await handler(req, body);
      sendJson(res, 200, out);
    } catch (e) {
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message, code: e.code });
      console.error('[dodge-run]', req.method, url.pathname, e);
      sendJson(res, 500, { error: 'Something went wrong. Please try again.', code: 'server' });
    }
  });

  await new Promise((resolve) => server.listen(port, resolve));
  console.log(`[dodge-run] listening on :${server.address().port} (store: ${store.kind})`);
  try {
    await ready;
    console.log('[dodge-run] database ready');
  } catch (e) {
    console.error('[dodge-run] database init failed (will retry on next request):', e.message);
  }
  return { server, store };
}

module.exports = { start };
