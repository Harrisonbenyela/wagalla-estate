// Enquiries about a listing + the general contact form. Everything goes to Wagalla admins only.
const { route } = require('../lib/router');
const { ok, fail, rateLimit } = require('../lib/http');
const { one } = require('../lib/db');
const V = require('../lib/validate');

// stop form spam: 15 messages per hour per IP
const spamLimit = rateLimit({ windowMs: 3600 * 1000, max: 15, message: 'You have sent a lot of messages. Please try again later or call us.' });

route('POST', '/api/enquiries', spamLimit, async (req, res) => {
  const b = req.body;
  const type = V.oneOf(b.type || b.listing_type, 'type', ['property', 'land']);
  const listingId = V.uuid(b.listing_id, 'listing_id');
  const table = type === 'property' ? 'properties' : 'lands';
  if (!(await one(`SELECT id FROM ${table} WHERE id = $1 AND status = 'active'`, [listingId])))
    return fail(res, 'That listing is no longer available.', 404);

  const row = await one(
    `INSERT INTO enquiries (listing_type, listing_id, sender_name, sender_phone, sender_email, message)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [type, listingId,
     V.text(b.sender_name, 'Your name', { max: 120 }),
     V.text(b.sender_phone, 'Your phone number', { min: 8, max: 30 }),
     b.sender_email ? V.email(b.sender_email) : null,
     V.text(b.message, 'Message', { min: 5, max: 2000 })]
  );
  ok(res, { id: row.id }, 'Enquiry received! Our team will contact you within 2 hours (business hours).', 201);
});

route('POST', '/api/contact', spamLimit, async (req, res) => {
  const b = req.body;
  await one(
    `INSERT INTO contact_messages (subject, name, email, phone, message) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [V.text(b.subject, 'Subject', { max: 120, required: false }) || 'General Enquiry',
     V.text(b.name, 'Name', { max: 120 }), V.email(b.email),
     V.text(b.phone, 'Phone', { max: 30, required: false }),
     V.text(b.message, 'Message', { min: 5, max: 3000 })]
  );
  ok(res, null, 'Message received! We will get back to you within 2 hours.', 201);
});
