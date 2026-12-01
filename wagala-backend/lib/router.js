// Minimal router. A route = method + path + one or more handlers.
// Handlers run in order; if one sends a response (e.g. auth failure) the chain stops.
const { json, fail, readBody } = require('./http');

const routes = [];

function route(method, pattern, ...handlers) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([A-Za-z_]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, re, keys, handlers });
}

async function dispatch(req, res, pathname) {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = pathname.match(r.re);
    if (!m) continue;
    req.params = {};
    try {
      r.keys.forEach((k, i) => { req.params[k] = decodeURIComponent(m[i + 1]); });
    } catch { fail(res, 'Bad request.', 400); return true; }

    try {
      req.body = ['POST', 'PATCH', 'PUT'].includes(req.method) ? await readBody(req) : {};
      for (const h of r.handlers) {
        await h(req, res);
        if (res.headersSent) break;
      }
    } catch (err) {
      handleError(res, err, req);
    }
    return true;
  }
  return false;
}

function handleError(res, err, req) {
  if (res.headersSent) return;
  if (err.status && err.status < 500) return fail(res, err.message, err.status);
  if (err.code === '23505') return fail(res, 'That already exists.', 409);          // unique violation
  if (err.code === '23503') return fail(res, 'Related record not found.', 400);    // foreign key
  if (err.code === '22P02') return fail(res, 'Invalid id.', 400);                  // bad uuid text
  console.error(`[error] ${req.method} ${req.url}:`, err);
  json(res, 500, { success: false, message: process.env.NODE_ENV === 'production' ? 'Something went wrong on our side.' : String(err.message || err) });
}

module.exports = { route, dispatch };
