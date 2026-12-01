// Passwords, login tokens (JWT, HS256) and role checks.
require('./env');
const crypto = require('crypto');
const { promisify } = require('util');
const { one } = require('./db');
const { fail } = require('./http');

const pbkdf2 = promisify(crypto.pbkdf2);
const ITER = 120000;
const TOKEN_TTL = 7 * 24 * 3600; // 7 days

let SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 24) {
  SECRET = crypto.randomBytes(48).toString('hex');
  console.warn('[auth] JWT_SECRET is missing/short -> using a temporary one. Everyone will be logged out whenever the server restarts.');
  console.warn('       Set a long random JWT_SECRET in .env (see .env.example).');
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await pbkdf2(password, salt, ITER, 64, 'sha512')).toString('hex');
  return `pbkdf2$${ITER}$${salt}$${hash}`;
}

async function verifyPassword(password, stored) {
  const [scheme, iter, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2') return false;
  const attempt = await pbkdf2(password, salt, Number(iter), 64, 'sha512');
  const expected = Buffer.from(hash, 'hex');
  return attempt.length === expected.length && crypto.timingSafeEqual(attempt, expected);
}

const b64 = (x) => Buffer.from(x).toString('base64url');
const sign = (data) => crypto.createHmac('sha256', SECRET).update(data).digest('base64url');

function makeToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64(JSON.stringify({ id: user.id, role: user.role, iat: now, exp: now + TOKEN_TTL }));
  return `${head}.${body}.${sign(`${head}.${body}`)}`;
}

function verifyToken(token) {
  try {
    const [h, b, s] = String(token).split('.');
    if (!h || !b || !s) return null;
    const a = Buffer.from(sign(`${h}.${b}`));
    const c = Buffer.from(s);
    if (a.length !== c.length || !crypto.timingSafeEqual(a, c)) return null;
    const payload = JSON.parse(Buffer.from(b, 'base64url').toString('utf8'));
    return payload.exp > Math.floor(Date.now() / 1000) ? payload : null;
  } catch { return null; }
}

// Public view of a user row (never includes the password hash).
const publicUser = (u) => u && ({
  id: u.id, first_name: u.first_name, last_name: u.last_name, email: u.email,
  phone: u.phone, whatsapp: u.whatsapp, role: u.role, is_verified: u.is_verified,
  agreed_terms: u.agreed_terms, created_at: u.created_at,
});

async function loadUser(req) {
  if (req.user !== undefined) return req.user;
  req.user = null;
  const header = req.headers['authorization'] || '';
  if (!header.startsWith('Bearer ')) return null;
  const payload = verifyToken(header.slice(7));
  if (!payload) return null;
  const u = await one('SELECT * FROM users WHERE id = $1 AND is_active', [payload.id]);
  req.user = u || null;
  return req.user;
}

// Handlers (use as route middleware)
const optionalUser = async (req) => { await loadUser(req); };
const requireUser = async (req, res) => {
  if (!(await loadUser(req))) fail(res, 'Please log in to continue.', 401);
};
const requireRole = (...roles) => async (req, res) => {
  const u = await loadUser(req);
  if (!u) return fail(res, 'Please log in to continue.', 401);
  if (!roles.includes(u.role)) fail(res, 'You do not have permission to do that.', 403);
};

module.exports = { hashPassword, verifyPassword, makeToken, publicUser, optionalUser, requireUser, requireRole };
