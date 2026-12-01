// Response + request helpers.
const { ValidationError } = require('./validate');

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
const ok   = (res, data = null, message = 'Success', status = 200) => json(res, status, { success: true, message, data });
const fail = (res, message, status = 400) => json(res, status, { success: false, message });

// Reads a JSON request body (default limit: 12 MB, enough for several compressed photos).
function readBody(req, limit = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        const e = new Error('Request is too large.'); e.status = 413;
        req.destroy(); reject(e); return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new ValidationError('Request body must be valid JSON.')); }
    });
    req.on('error', reject);
  });
}

// Behind a host proxy the real client address is the LAST entry the proxy appended.
function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',').pop().trim();
  return req.socket.remoteAddress || 'unknown';
}

// Very small in-memory rate limiter (per IP, per route group).
function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, windowMs).unref();
  return (req, res) => {
    const key = clientIp(req);
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h); }
    if (++h.n > max) fail(res, message || 'Too many requests. Please try again later.', 429);
  };
}

module.exports = { json, ok, fail, readBody, clientIp, rateLimit };
