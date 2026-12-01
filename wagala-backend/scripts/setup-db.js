// Creates all tables in your database (safe to re-run) and makes the first admin account.
//   npm run db:setup
require('../lib/env');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pool, one } = require('../lib/db');
const { hashPassword } = require('../lib/auth');

(async () => {
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    await pool.query(sql);
    console.log('[ok] Tables are ready.');

    const existing = await one(`SELECT email FROM users WHERE role = 'admin' LIMIT 1`);
    if (existing) {
      console.log(`[ok] Admin account already exists (${existing.email}).`);
    } else {
      const email = (process.env.ADMIN_EMAIL || 'admin@wagalaestate.cm').trim().toLowerCase();
      let password = process.env.ADMIN_PASSWORD;
      let generated = false;
      if (!password || password.length < 10) { password = crypto.randomBytes(9).toString('base64url'); generated = true; }
      await one(
        `INSERT INTO users (first_name, last_name, email, phone, whatsapp, password_hash, role, is_verified, agreed_terms)
         VALUES ('Wagalla','Admin',$1,'+237650142377','+237650142377',$2,'admin',true,true) RETURNING id`,
        [email, await hashPassword(password)]
      );
      console.log('[ok] Admin account created.');
      console.log(`     Email   : ${email}`);
      console.log(`     Password: ${password}${generated ? '   <-- generated for you. Save it now, it is shown only once.' : ''}`);
    }
    console.log('\nDone. Start the website with:  npm start');
  } catch (e) {
    console.error('\n[X] Setup failed:', e.message);
    if (/ssl|tls/i.test(e.message)) console.error('    Tip: make sure your DATABASE_URL ends with ?sslmode=require');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
