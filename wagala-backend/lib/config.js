// Business settings. Change them in .env (or your host's environment variables) - no code edits needed.
require('./env');

const flag = (v, fallback) => (v === undefined || v === '' ? fallback : /^(1|true|yes|on)$/i.test(String(v)));

module.exports = {
  PORT: Number(process.env.PORT) || 5050,

  // true  = new listings go live immediately (they appear on the listings page right away)
  // false = new listings wait as "pending" until an admin approves them
  AUTO_APPROVE: flag(process.env.AUTO_APPROVE_LISTINGS, true),

  // Fee a customer pays before a property viewing (FCFA)
  VISITING_FEE: Number(process.env.VISITING_FEE_FCFA) || 5000,

  // Wagalla's cut of a land sale (%). Houses = first month's rent (see routes/admin.js).
  LAND_COMMISSION_PERCENT: Number(process.env.LAND_COMMISSION_PERCENT) || 10,
};
