// Everything here requires an admin account. This is the ONLY place owner contact details are returned.
const { route } = require('../lib/router');
const { ok, fail } = require('../lib/http');
const { q, one, tx } = require('../lib/db');
const V = require('../lib/validate');
const A = require('../lib/auth');
const config = require('../lib/config');

const admin = A.requireRole('admin');
const notFound = (what = 'Record') => Object.assign(new Error(`${what} not found.`), { status: 404 });
const uid = (req) => V.uuid(req.params.id);
const OWNER = `o.first_name || ' ' || o.last_name AS owner_name, o.phone AS owner_phone, o.whatsapp AS owner_whatsapp, o.email AS owner_email`;
const IMG = (type, id) => `(SELECT COALESCE(li.url, '/api/images/' || li.id::text) FROM listing_images li
  WHERE li.listing_type = ${type} AND li.listing_id = ${id} AND NOT li.is_private
  ORDER BY li.is_primary DESC, li.sort_order LIMIT 1)`;

// ───────────────────────── dashboard ─────────────────────────

route('GET', '/api/admin/dashboard', admin, async (req, res) => {
  const c = await one(`SELECT
    (SELECT count(*) FROM properties) AS p_total, (SELECT count(*) FROM properties WHERE status='active') AS p_active,
    (SELECT count(*) FROM properties WHERE status='pending') AS p_pending, (SELECT count(*) FROM properties WHERE status='rented') AS p_rented,
    (SELECT count(*) FROM lands) AS l_total, (SELECT count(*) FROM lands WHERE status='active') AS l_active,
    (SELECT count(*) FROM lands WHERE status='pending') AS l_pending, (SELECT count(*) FROM lands WHERE status='sold') AS l_sold,
    (SELECT count(*) FROM users WHERE role='owner') AS owners, (SELECT count(*) FROM users WHERE role='customer') AS customers,
    (SELECT count(*) FROM bookings) AS b_total, (SELECT count(*) FROM bookings WHERE status='pending') AS b_pending,
    (SELECT count(*) FROM bookings WHERE status='confirmed') AS b_confirmed,
    (SELECT COALESCE(sum(visiting_fee),0) FROM bookings WHERE fee_paid) AS fees,
    (SELECT count(*) FROM enquiries) AS e_total, (SELECT count(*) FROM enquiries WHERE status='new') AS e_new,
    (SELECT COALESCE(sum(amount),0) FROM commissions WHERE status='pending') AS c_pending,
    (SELECT COALESCE(sum(amount),0) FROM commissions WHERE status='paid') AS c_paid,
    (SELECT count(*) FROM commissions WHERE status='pending') AS c_pending_count`);
  const [monthlyBookings, recentBookings, recentEnquiries] = await Promise.all([
    q(`SELECT to_char(date_trunc('month', created_at), 'YYYY-MM') AS month, count(*) AS count
       FROM bookings WHERE created_at >= now() - interval '6 months' GROUP BY 1 ORDER BY 1`),
    q(`SELECT b.id, b.reference, b.customer_name, b.visit_date, b.visit_time, b.status, b.fee_paid, p.title AS property_title
       FROM bookings b JOIN properties p ON p.id = b.property_id ORDER BY b.created_at DESC LIMIT 10`),
    q(`SELECT id, listing_type AS type, sender_name, sender_phone, status, created_at FROM enquiries ORDER BY created_at DESC LIMIT 10`),
  ]);
  ok(res, {
    stats: {
      properties: { total: c.p_total, active: c.p_active, pending: c.p_pending, rented: c.p_rented },
      lands: { total: c.l_total, active: c.l_active, pending: c.l_pending, sold: c.l_sold },
      users: { owners: c.owners, customers: c.customers },
      bookings: { total: c.b_total, pending: c.b_pending, confirmed: c.b_confirmed, fees_collected: c.fees },
      enquiries: { total: c.e_total, new: c.e_new },
      commissions: { pending_count: c.c_pending_count, pending_amount: c.c_pending, paid_amount: c.c_paid },
    },
    monthlyBookings, recentBookings, recentEnquiries,
  });
});

// ───────────────────────── users ─────────────────────────

route('GET', '/api/admin/users', admin, async (req, res) => {
  ok(res, await q(`SELECT id, first_name, last_name, email, phone, whatsapp, role, is_verified, is_active, agreed_terms, created_at
                   FROM users WHERE role <> 'admin' ORDER BY created_at DESC`));
});
route('PATCH', '/api/admin/users/:id/toggle', admin, async (req, res) => {
  const u = await one(`UPDATE users SET is_active = NOT is_active, updated_at = now() WHERE id = $1 AND role <> 'admin' RETURNING is_active`, [uid(req)]);
  if (!u) throw notFound('User');
  ok(res, null, u.is_active ? 'User reactivated.' : 'User deactivated.');
});

// ───────────────────────── houses ─────────────────────────

route('GET', '/api/admin/properties', admin, async (req, res) => {
  const status = req.query.status || null;
  ok(res, await q(
    `SELECT p.*, ${IMG("'property'", 'p.id')} AS image, ${OWNER}
     FROM properties p LEFT JOIN users o ON o.id = p.owner_id
     WHERE ($1::text IS NULL OR p.status = $1) ORDER BY p.created_at DESC`, [status]));
});
route('PATCH', '/api/admin/properties/:id/approve', admin, async (req, res) => {
  if (!(await one(`UPDATE properties SET status='active', rejection_reason=NULL, updated_at=now() WHERE id=$1 RETURNING id`, [uid(req)]))) throw notFound('Property');
  ok(res, null, 'Property approved - it is now live.');
});
route('PATCH', '/api/admin/properties/:id/reject', admin, async (req, res) => {
  const reason = V.text(req.body.reason, 'Reason', { max: 300, required: false }) || 'Did not meet our listing standards.';
  if (!(await one(`UPDATE properties SET status='rejected', rejection_reason=$2, updated_at=now() WHERE id=$1 RETURNING id`, [uid(req), reason]))) throw notFound('Property');
  ok(res, null, 'Property rejected.');
});
route('PATCH', '/api/admin/properties/:id/feature', admin, async (req, res) => {
  const r = await one('UPDATE properties SET is_featured = NOT is_featured, updated_at = now() WHERE id = $1 RETURNING is_featured', [uid(req)]);
  if (!r) throw notFound('Property');
  ok(res, { is_featured: r.is_featured }, r.is_featured ? 'Featured.' : 'No longer featured.');
});

// COMMISSION RULE (houses): the first month's rent goes to Wagalla. Created when the house is rented.
route('PATCH', '/api/admin/properties/:id/mark-rented', admin, async (req, res) => {
  const id = uid(req);
  const amount = await tx(async (t) => {
    const p = await t.one(`UPDATE properties SET status='rented', updated_at=now() WHERE id=$1 AND status <> 'rented' RETURNING *`, [id]);
    if (!p) throw notFound('Property (or it is already marked rented)');
    let amt = V.int(req.body.amount, 'Commission amount', { min: 0, required: false });
    if (amt === null) {
      if (p.price_period === 'night') throw new V.ValidationError('This listing is priced per night, so please enter the commission amount.');
      amt = p.price_period === 'year' ? Math.round(p.price / 12) : p.price;
    }
    await t.q(`INSERT INTO commissions (kind, listing_type, listing_id, owner_id, amount, rate, description)
               VALUES ('house_rent','property',$1,$2,$3,100,$4)`, [id, p.owner_id, amt, `First month's rent - ${p.title}`]);
    return amt;
  });
  ok(res, { commission: amount }, `Marked as rented. Commission of ${amount.toLocaleString('en')} FCFA recorded.`);
});

// ───────────────────────── land ─────────────────────────

route('GET', '/api/admin/lands', admin, async (req, res) => {
  const status = req.query.status || null;
  ok(res, await q(
    `SELECT l.*, ${IMG("'land'", 'l.id')} AS image, ${OWNER}
     FROM lands l LEFT JOIN users o ON o.id = l.owner_id
     WHERE ($1::text IS NULL OR l.status = $1) ORDER BY l.created_at DESC`, [status]));
});
route('PATCH', '/api/admin/lands/:id/approve', admin, async (req, res) => {
  if (!(await one(`UPDATE lands SET status='active', rejection_reason=NULL, updated_at=now() WHERE id=$1 RETURNING id`, [uid(req)]))) throw notFound('Land listing');
  ok(res, null, 'Land listing approved - it is now live.');
});
route('PATCH', '/api/admin/lands/:id/reject', admin, async (req, res) => {
  const reason = V.text(req.body.reason, 'Reason', { max: 300, required: false }) || 'Did not meet our listing standards.';
  if (!(await one(`UPDATE lands SET status='rejected', rejection_reason=$2, updated_at=now() WHERE id=$1 RETURNING id`, [uid(req), reason]))) throw notFound('Land listing');
  ok(res, null, 'Land listing rejected.');
});
route('PATCH', '/api/admin/lands/:id/feature', admin, async (req, res) => {
  const r = await one('UPDATE lands SET is_featured = NOT is_featured, updated_at = now() WHERE id = $1 RETURNING is_featured', [uid(req)]);
  if (!r) throw notFound('Land listing');
  ok(res, { is_featured: r.is_featured }, r.is_featured ? 'Featured.' : 'No longer featured.');
});

// COMMISSION RULE (land): LAND_COMMISSION_PERCENT (default 10%) of the final sale price. Created when sold.
route('PATCH', '/api/admin/lands/:id/mark-sold', admin, async (req, res) => {
  const id = uid(req);
  const out = await tx(async (t) => {
    const l = await t.one(`UPDATE lands SET status='sold', updated_at=now() WHERE id=$1 AND status <> 'sold' RETURNING *`, [id]);
    if (!l) throw notFound('Land listing (or it is already marked sold)');
    const sale = V.int(req.body.sale_price, 'Sale price', { min: 1, required: false }) || l.asking_price;
    const amount = Math.round((sale * config.LAND_COMMISSION_PERCENT) / 100);
    await t.q(`INSERT INTO commissions (kind, listing_type, listing_id, owner_id, amount, rate, description)
               VALUES ('land_sale','land',$1,$2,$3,$4,$5)`,
      [id, l.owner_id, amount, config.LAND_COMMISSION_PERCENT, `${config.LAND_COMMISSION_PERCENT}% of ${sale.toLocaleString('en')} FCFA - ${l.title}`]);
    return { sale, amount };
  });
  ok(res, out, `Marked as sold. Commission of ${out.amount.toLocaleString('en')} FCFA recorded.`);
});

// Admins can see ALL photos of a listing, including private ones (e.g. a photo of the land title).
route('GET', '/api/admin/listings/:type/:id/images', admin, async (req, res) => {
  const type = V.oneOf(req.params.type, 'type', ['property', 'land']);
  ok(res, await q(`SELECT id, label, is_private, is_primary FROM listing_images WHERE listing_type=$1 AND listing_id=$2 ORDER BY sort_order`, [type, uid(req)]));
});
route('GET', '/api/admin/images/:id', admin, async (req, res) => {
  const img = await one('SELECT url, mime, data FROM listing_images WHERE id = $1', [uid(req)]);
  if (!img) throw notFound('Image');
  if (!img.data) { res.writeHead(302, { Location: img.url }); return res.end(); }
  res.writeHead(200, { 'Content-Type': img.mime, 'Content-Length': img.data.length, 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' });
  res.end(img.data);
});

// ───────────────────────── bookings ─────────────────────────

route('GET', '/api/admin/bookings', admin, async (req, res) => {
  const status = req.query.status || null;
  ok(res, await q(
    `SELECT b.*, p.title AS property_title, p.neighbourhood, ${OWNER}
     FROM bookings b JOIN properties p ON p.id = b.property_id LEFT JOIN users o ON o.id = p.owner_id
     WHERE ($1::text IS NULL OR b.status = $1) ORDER BY b.visit_date, b.visit_time`, [status]));
});
const setBooking = (action, sql, msg, usesReason = false) => route('PATCH', `/api/admin/bookings/:id/${action}`, admin, async (req, res) => {
  const params = [uid(req)];
  if (usesReason) params.push(V.text(req.body.reason, 'Reason', { max: 300, required: false }));
  if (!(await one(`${sql} RETURNING id`, params))) throw notFound('Booking (or it is not in a state that allows this)');
  ok(res, null, msg);
});
setBooking('confirm', `UPDATE bookings SET status='confirmed', confirmed_at=now(), updated_at=now() WHERE id=$1 AND status='pending'`, 'Booking confirmed.');
setBooking('cancel', `UPDATE bookings SET status='cancelled', cancelled_at=now(), cancel_reason=COALESCE($2,'Cancelled by admin.'), updated_at=now() WHERE id=$1 AND status IN ('pending','confirmed')`, 'Booking cancelled.', true);
setBooking('complete', `UPDATE bookings SET status='completed', updated_at=now() WHERE id=$1 AND status='confirmed'`, 'Booking marked as completed.');

// After the admin has checked the Mobile Money payment, mark the visiting fee as received.
route('PATCH', '/api/admin/bookings/:id/mark-paid', admin, async (req, res) => {
  await tx(async (t) => {
    const b = await t.one(`UPDATE bookings SET fee_paid = true, updated_at = now() WHERE id = $1 AND NOT fee_paid RETURNING *`, [uid(req)]);
    if (!b) throw notFound('Booking (or fee already marked as paid)');
    const p = await t.one('SELECT owner_id, title FROM properties WHERE id = $1', [b.property_id]);
    await t.q(`INSERT INTO commissions (kind, listing_type, listing_id, owner_id, amount, description, status, payment_method, payment_ref, paid_at)
               VALUES ('visiting_fee','property',$1,$2,$3,$4,'paid',$5,$6,now())`,
      [b.property_id, p && p.owner_id, b.visiting_fee, `Visiting fee - ${b.customer_name} (${b.reference})`, b.payment_method, b.payment_ref]);
  });
  ok(res, null, 'Visiting fee recorded as paid.');
});

// ───────────────────────── enquiries & contact messages ─────────────────────────

route('GET', '/api/admin/enquiries', admin, async (req, res) => {
  const status = req.query.status || null;
  ok(res, await q(
    `SELECT e.*, e.listing_type AS type, COALESCE(p.title, l.title) AS listing_title, ${OWNER}
     FROM enquiries e
     LEFT JOIN properties p ON e.listing_type = 'property' AND p.id = e.listing_id
     LEFT JOIN lands l      ON e.listing_type = 'land'     AND l.id = e.listing_id
     LEFT JOIN users o      ON o.id = COALESCE(p.owner_id, l.owner_id)
     WHERE ($1::text IS NULL OR e.status = $1) ORDER BY e.created_at DESC`, [status]));
});
route('PATCH', '/api/admin/enquiries/:id/read', admin, async (req, res) => {
  await q(`UPDATE enquiries SET status='read' WHERE id=$1 AND status='new'`, [uid(req)]);
  ok(res, null, 'Marked as read.');
});
route('PATCH', '/api/admin/enquiries/:id/reply', admin, async (req, res) => {
  await q(`UPDATE enquiries SET status='replied', admin_notes=$2, replied_at=now() WHERE id=$1`, [uid(req), V.text(req.body.admin_notes, 'Notes', { max: 2000, required: false })]);
  ok(res, null, 'Reply recorded.');
});
route('GET', '/api/admin/contacts', admin, async (req, res) => {
  ok(res, await q('SELECT * FROM contact_messages ORDER BY created_at DESC'));
});

// ───────────────────────── commissions ─────────────────────────

route('GET', '/api/admin/commissions', admin, async (req, res) => {
  const status = req.query.status || null;
  ok(res, await q(
    `SELECT c.*, ${OWNER} FROM commissions c LEFT JOIN users o ON o.id = c.owner_id
     WHERE ($1::text IS NULL OR c.status = $1) ORDER BY c.created_at DESC`, [status]));
});
route('PATCH', '/api/admin/commissions/:id/mark-paid', admin, async (req, res) => {
  if (!(await one(`UPDATE commissions SET status='paid', payment_method=$2, payment_ref=$3, paid_at=now() WHERE id=$1 AND status='pending' RETURNING id`,
    [uid(req), V.text(req.body.payment_method, 'Payment method', { max: 40, required: false }) || 'manual',
     V.text(req.body.payment_ref, 'Payment reference', { max: 80, required: false })]))) throw notFound('Pending commission');
  ok(res, null, 'Commission marked as paid.');
});

// ───────────────────────── blog / reviews / alerts ─────────────────────────

route('GET', '/api/admin/blog', admin, async (req, res) => ok(res, await q('SELECT * FROM blog_posts ORDER BY created_at DESC')));
route('POST', '/api/admin/blog', admin, async (req, res) => {
  const b = req.body;
  const title = V.text(b.title, 'Title', { max: 200 });
  const slug = V.text(b.slug, 'Slug', { max: 120, required: false }) || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const status = V.oneOf(b.status || 'draft', 'Status', ['draft', 'published', 'archived']);
  const row = await one(
    `INSERT INTO blog_posts (title, slug, excerpt, content, cover_image, category, author_id, author_name, status, published_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, CASE WHEN $9 = 'published' THEN now() END) RETURNING id, slug`,
    [title, slug, V.text(b.excerpt, 'Excerpt', { max: 400, required: false }), V.text(b.content, 'Content', { max: 100000 }),
     V.text(b.cover_image, 'Cover image', { max: 500, required: false }), V.text(b.category, 'Category', { max: 60, required: false }) || 'General',
     req.user.id, `${req.user.first_name} ${req.user.last_name}`, status]);
  ok(res, row, 'Post created.', 201);
});
route('PATCH', '/api/admin/blog/:id', admin, async (req, res) => {
  const b = req.body;
  const status = b.status ? V.oneOf(b.status, 'Status', ['draft', 'published', 'archived']) : null;
  if (!(await one(
    `UPDATE blog_posts SET title=COALESCE($2,title), excerpt=COALESCE($3,excerpt), content=COALESCE($4,content),
       cover_image=COALESCE($5,cover_image), category=COALESCE($6,category), status=COALESCE($7,status),
       published_at = CASE WHEN $7 = 'published' AND published_at IS NULL THEN now() ELSE published_at END, updated_at=now()
     WHERE id=$1 RETURNING id`,
    [uid(req), V.text(b.title, 'Title', { max: 200, required: false }), V.text(b.excerpt, 'Excerpt', { max: 400, required: false }),
     V.text(b.content, 'Content', { max: 100000, required: false }), V.text(b.cover_image, 'Cover image', { max: 500, required: false }),
     V.text(b.category, 'Category', { max: 60, required: false }), status]))) throw notFound('Post');
  ok(res, null, 'Post updated.');
});
route('DELETE', '/api/admin/blog/:id', admin, async (req, res) => { await q('DELETE FROM blog_posts WHERE id=$1', [uid(req)]); ok(res, null, 'Post deleted.'); });

route('DELETE', '/api/admin/forum/threads/:id', admin, async (req, res) => {
  await q(`UPDATE forum_threads SET status='removed' WHERE id=$1`, [uid(req)]); ok(res, null, 'Thread removed.');
});

route('GET', '/api/admin/reviews', admin, async (req, res) => {
  ok(res, await q('SELECT * FROM neighbourhood_reviews WHERE is_approved = $1 ORDER BY created_at DESC', [req.query.approved === '1']));
});
route('PATCH', '/api/admin/reviews/:id/approve', admin, async (req, res) => { await q('UPDATE neighbourhood_reviews SET is_approved = true WHERE id=$1', [uid(req)]); ok(res, null, 'Review approved.'); });
route('DELETE', '/api/admin/reviews/:id', admin, async (req, res) => { await q('DELETE FROM neighbourhood_reviews WHERE id=$1', [uid(req)]); ok(res, null, 'Review deleted.'); });
route('GET', '/api/admin/alerts', admin, async (req, res) => ok(res, await q('SELECT * FROM alerts ORDER BY created_at DESC')));
