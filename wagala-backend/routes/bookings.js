// Property-viewing bookings.
const crypto = require('crypto');
const { route } = require('../lib/router');
const { ok, fail } = require('../lib/http');
const { q, one } = require('../lib/db');
const V = require('../lib/validate');
const A = require('../lib/auth');
const config = require('../lib/config');

const SLOTS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
const label = (t) => { const h = +t.slice(0, 2); return `${h % 12 || 12}:${t.slice(3)} ${h >= 12 ? 'PM' : 'AM'}`; };

// "Today" in Cameroon (UTC+1) as YYYY-MM-DD
const today = () => new Date(Date.now() + 3600 * 1000).toISOString().slice(0, 10);
const plusDays = (n) => new Date(Date.now() + 3600 * 1000 + n * 86400000).toISOString().slice(0, 10);

function dateValue(v) {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new V.ValidationError('Please choose a valid date (YYYY-MM-DD).');
  if (s < today()) throw new V.ValidationError('That date has already passed.');
  if (s > plusDays(120)) throw new V.ValidationError('Bookings can be made up to 120 days ahead.');
  return s;
}

route('GET', '/api/bookings/slots', async (req, res) => {
  const propertyId = V.uuid(req.query.property_id, 'property_id');
  const date = dateValue(req.query.date);
  const booked = (await q(
    `SELECT visit_time FROM bookings WHERE property_id = $1 AND visit_date = $2 AND status IN ('pending','confirmed')`,
    [propertyId, date])).map((r) => r.visit_time);
  ok(res, SLOTS.map((t) => ({ time: t, label: label(t), available: !booked.includes(t) })));
});

route('POST', '/api/bookings', A.optionalUser, async (req, res) => {
  const b = req.body;
  const propertyId = V.uuid(b.property_id, 'property_id');
  const name = V.text(b.customer_name, 'Your name', { max: 120 });
  const phone = V.text(b.customer_phone, 'Your phone number', { min: 8, max: 30 });
  const email = b.customer_email ? V.email(b.customer_email) : null;
  const date = dateValue(b.visit_date);
  const time = V.oneOf(b.visit_time, 'Time slot', SLOTS);
  const notes = V.text(b.notes, 'Notes', { max: 1000, required: false });

  const prop = await one(`SELECT id FROM properties WHERE id = $1 AND status = 'active'`, [propertyId]);
  if (!prop) return fail(res, 'This property is not available for viewing.', 404);

  const reference = `WGE-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  let row;
  try {
    row = await one(
      `INSERT INTO bookings (reference, property_id, customer_id, customer_name, customer_phone, customer_email,
                             visit_date, visit_time, notes, visiting_fee, payment_method, payment_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [reference, propertyId, req.user ? req.user.id : null, name, phone, email, date, time, notes, config.VISITING_FEE,
       V.text(b.payment_method, 'Payment method', { max: 40, required: false }),
       V.text(b.payment_ref, 'Payment reference', { max: 80, required: false })]
    );
  } catch (e) {
    if (e.code === '23505') return fail(res, 'Sorry, that time slot was just taken. Please choose another.', 409);
    throw e;
  }
  // fee_paid stays false until an admin verifies the payment (payment_ref is only what the customer claims).
  ok(res, { id: row.id, reference: row.reference, visit_date: row.visit_date, visit_time: row.visit_time,
            visiting_fee: row.visiting_fee, fee_paid: false, status: row.status },
     'Booking received! Our agent will confirm within 30 minutes.', 201);
});

route('GET', '/api/bookings/my', A.requireUser, async (req, res) => {
  ok(res, await q(
    `SELECT b.*, p.title AS property_title, p.neighbourhood AS property_neighbourhood
     FROM bookings b JOIN properties p ON p.id = b.property_id
     WHERE b.customer_id = $1 ORDER BY b.visit_date DESC, b.visit_time DESC`, [req.user.id]));
});

// Owners see that visits are happening - but never the visitor's phone/email.
route('GET', '/api/bookings/owner', A.requireRole('owner', 'admin'), async (req, res) => {
  ok(res, await q(
    `SELECT b.id, b.reference, b.visit_date, b.visit_time, b.status, b.created_at, p.title AS property_title
     FROM bookings b JOIN properties p ON p.id = b.property_id
     WHERE p.owner_id = $1 ORDER BY b.visit_date DESC, b.visit_time DESC`, [req.user.id]));
});
