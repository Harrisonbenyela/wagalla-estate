// Accounts: register, login, profile, change password.
const { route } = require('../lib/router');
const { ok, fail, rateLimit } = require('../lib/http');
const { one } = require('../lib/db');
const V = require('../lib/validate');
const A = require('../lib/auth');

// Slow down password guessing / mass sign-ups: 30 tries per 15 minutes per IP.
const authLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: 'Too many attempts. Please wait 15 minutes and try again.' });

function checkPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8) throw new V.ValidationError('Password must be at least 8 characters.');
  if (s.length > 128) throw new V.ValidationError('Password is too long.');
  return s;
}

route('POST', '/api/auth/register', authLimit, async (req, res) => {
  const b = req.body;
  const role = V.oneOf(b.role || 'customer', 'Role', ['customer', 'owner']);
  const agreed = V.bool(b.agreed_terms);
  if (role === 'owner' && !agreed) return fail(res, 'You must accept the owner agreement to register as a property owner.');

  const first = V.text(b.first_name, 'First name', { max: 80 });
  const last = V.text(b.last_name, 'Last name', { max: 80 });
  const email = V.email(b.email);
  const phone = V.text(b.phone, 'Phone number', { min: 8, max: 30 });
  const whatsapp = V.text(b.whatsapp, 'WhatsApp number', { max: 30, required: false }) || phone;
  const password = checkPassword(b.password);
  const hash = await A.hashPassword(password);

  let user;
  try {
    user = await one(
      `INSERT INTO users (first_name, last_name, email, phone, whatsapp, password_hash, role, agreed_terms, agreed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $8 THEN now() END) RETURNING *`,
      [first, last, email, phone, whatsapp, hash, role, agreed]
    );
  } catch (e) {
    if (e.code === '23505') return fail(res, 'An account with this email already exists. Please log in instead.', 409);
    throw e;
  }
  ok(res, { user: A.publicUser(user), token: A.makeToken(user) }, 'Account created successfully.', 201);
});

route('POST', '/api/auth/login', authLimit, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) return fail(res, 'Email and password are required.');

  const user = await one('SELECT * FROM users WHERE lower(email) = $1', [email]);
  // Same message for "no such user" and "wrong password" so attackers learn nothing.
  const valid = user ? await A.verifyPassword(password, user.password_hash) : false;
  if (!user || !valid) return fail(res, 'Invalid email or password.', 401);
  if (!user.is_active) return fail(res, 'This account has been deactivated. Please contact Wagalla Estate.', 403);

  ok(res, { user: A.publicUser(user), token: A.makeToken(user) }, 'Login successful.');
});

route('GET', '/api/auth/me', A.requireUser, async (req, res) => {
  ok(res, A.publicUser(req.user));
});

route('PATCH', '/api/auth/profile', A.requireUser, async (req, res) => {
  const b = req.body;
  const row = await one(
    `UPDATE users SET
       first_name = COALESCE($2, first_name), last_name = COALESCE($3, last_name),
       phone = COALESCE($4, phone), whatsapp = COALESCE($5, whatsapp), updated_at = now()
     WHERE id = $1 RETURNING *`,
    [req.user.id,
     V.text(b.first_name, 'First name', { max: 80, required: false }),
     V.text(b.last_name, 'Last name', { max: 80, required: false }),
     V.text(b.phone, 'Phone number', { min: 8, max: 30, required: false }),
     V.text(b.whatsapp, 'WhatsApp number', { max: 30, required: false })]
  );
  ok(res, A.publicUser(row), 'Profile updated.');
});

route('POST', '/api/auth/change-password', A.requireUser, authLimit, async (req, res) => {
  const { current_password, new_password } = req.body;
  if (!(await A.verifyPassword(String(current_password || ''), req.user.password_hash)))
    return fail(res, 'Your current password is incorrect.');
  const hash = await A.hashPassword(checkPassword(new_password));
  await one('UPDATE users SET password_hash = $2, updated_at = now() WHERE id = $1 RETURNING id', [req.user.id, hash]);
  ok(res, null, 'Password changed.');
});
