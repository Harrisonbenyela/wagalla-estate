// =====================================================================
//  WAGALLA ESTATE - web server
//  Serves the API (/api/...) AND the website (../wagala) on one port.
//  Start:  npm start      then open  http://localhost:5050
// =====================================================================
require('./lib/env');
const http = require('http');
const fs = require('fs');
const path = require('path');

const config = require('./lib/config');
const { pool, one } = require('./lib/db');
const { json, ok } = require('./lib/http');
const { route, dispatch } = require('./lib/router');

['auth', 'listings', 'bookings', 'enquiries', 'community', 'admin'].forEach((name) => require(`./routes/${name}`));

const isProd = process.env.NODE_ENV === 'production';

route('GET', '/api/health', async (req, res) => {
  const t0 = Date.now();
  const c = await one(`SELECT (SELECT count(*) FROM properties WHERE status='active') AS houses,
                              (SELECT count(*) FROM lands WHERE status='active') AS lands`);
  ok(res, { status: 'running', database: 'connected', db_ms: Date.now() - t0, live_houses: c.houses, live_land: c.lands, auto_approve: config.AUTO_APPROVE });
});

// ───────────── website files ─────────────
const FRONTEND_DIR = path.resolve(process.env.FRONTEND_DIR || path.join(__dirname, '..', 'wagala'));
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

function serveFrontend(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  if (!fs.existsSync(FRONTEND_DIR)) return false;
  let file;
  try { file = path.join(FRONTEND_DIR, decodeURIComponent(pathname === '/' ? '/index.html' : pathname)); } catch { return false; }
  if (!file.startsWith(FRONTEND_DIR + path.sep)) return false;            // never leave the website folder
  let st;
  try { st = fs.statSync(file); } catch { return false; }
  if (!st.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' ? 'no-cache' : 'public, max-age=86400',
  });
  if (req.method === 'HEAD') { res.end(); return true; }
  fs.createReadStream(file).pipe(res);
  return true;
}

// ───────────── CORS (only needed if the website is hosted on a different address than the API) ─────────────
const allowedOrigins = new Set([
  ...(process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
  ...(isProd ? [] : ['http://localhost:3000', 'http://localhost:5500', 'http://127.0.0.1:5500', 'http://localhost:8080', 'http://127.0.0.1:8080', 'null']),
]);

const server = http.createServer(async (req, res) => {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    req.query = Object.fromEntries(url.searchParams);

    if (pathname.startsWith('/api/')) {
      if (await dispatch(req, res, pathname)) return;
      return json(res, 404, { success: false, message: `Route ${req.method} ${pathname} not found.` });
    }
    if (serveFrontend(req, res, pathname)) return;
    if (pathname === '/') return json(res, 200, { name: 'Wagalla Estate API', health: '/api/health', note: `Website folder not found at ${FRONTEND_DIR}` });
    json(res, 404, { success: false, message: 'Page not found.' });
  } catch (err) {
    console.error('[server] unexpected error:', err);
    if (!res.headersSent) json(res, 500, { success: false, message: 'Something went wrong on our side.' });
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[X] Port ${config.PORT} is already used by another program.`);
    console.error(`    See which one:  netstat -ano | findstr :${config.PORT}`);
    console.error(`    Or choose another port (PowerShell):  $env:PORT=5051; npm start\n`);
  } else console.error('Server error:', err);
  process.exit(1);
});

async function start() {
  try {
    const t = await one(`SELECT to_regclass('public.users') AS users, to_regclass('public.listing_images') AS images`);
    if (!t.users || !t.images) {
      console.error('\n[X] The database is connected but the tables are missing.');
      console.error('    Run this once:   npm run db:setup\n');
      process.exit(1);
    }
  } catch (e) {
    console.error('\n[X] Could not connect to the database:', e.message);
    console.error('    - Check DATABASE_URL in your .env file (copy it again from the Neon dashboard).');
    console.error('    - If the error mentions SSL/TLS, make sure the URL ends with ?sslmode=require');
    console.error('    - On the free plan Neon pauses idle databases: wait 10 seconds and retry.\n');
    process.exit(1);
  }

  server.listen(config.PORT, () => {
    console.log('\nWAGALLA ESTATE - RUNNING');
    console.log('------------------------------------------');
    console.log(fs.existsSync(FRONTEND_DIR) ? `Website : http://localhost:${config.PORT}/` : `Website : folder not found (${FRONTEND_DIR})`);
    console.log(`API     : http://localhost:${config.PORT}/api/health`);
    console.log(`New listings are ${config.AUTO_APPROVE ? 'published immediately' : 'held for admin approval'}\n`);
  });
}

const shutdown = () => { server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(0), 5000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));

start();
