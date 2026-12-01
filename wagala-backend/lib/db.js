// PostgreSQL connection (works with Neon, Supabase, or any Postgres).
require('./env');
const { Pool, types } = require('pg');

// Return real JS numbers / plain date strings instead of strings & Date objects.
types.setTypeParser(20,   (v) => Number(v));    // bigint, count(*)
types.setTypeParser(1700, (v) => parseFloat(v)); // numeric
types.setTypeParser(1082, (v) => v);             // date  -> 'YYYY-MM-DD'

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('\n[X] DATABASE_URL is not set.');
  console.error('    Copy .env.example to .env and paste your Neon connection string into it.');
  console.error('    (Neon dashboard -> your project -> Connect -> copy the connection string)\n');
  process.exit(1);
}

const isLocal = /@(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(url);

const pool = new Pool({
  connectionString: url,
  // Neon requires TLS. (A sslmode=... in the URL, if present, takes precedence.)
  ssl: isLocal ? false : true,
  max: Number(process.env.DB_POOL_MAX || 5),
  idleTimeoutMillis: 30000,
  // Neon's free tier suspends idle databases; the first query after a pause can take a few seconds.
  connectionTimeoutMillis: 20000,
});

pool.on('error', (err) => console.error('[db] idle client error:', err.message));

const isTransient = (e) =>
  /Connection terminated|ECONNRESET|ETIMEDOUT|terminating connection/i.test(e.message || '') || e.code === '57P01';

// Run a query, return the rows. SELECTs are retried once if Neon dropped a sleeping connection.
async function q(text, params) {
  try {
    return (await pool.query(text, params)).rows;
  } catch (e) {
    if (/^\s*(select|with)/i.test(text) && isTransient(e)) return (await pool.query(text, params)).rows;
    throw e;
  }
}
const one = async (text, params) => (await q(text, params))[0] || null;

// Run several statements atomically.
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn({
      q: async (t, p) => (await client.query(t, p)).rows,
      one: async (t, p) => (await client.query(t, p)).rows[0] || null,
    });
    await client.query('COMMIT');
    return result;
  } catch (e) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw e;
  } finally {
    client.release();
  }
}

module.exports = { pool, q, one, tx };
