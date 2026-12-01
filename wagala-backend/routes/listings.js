// Houses + land: public search/detail (what the listings page shows), photos, and owner management.
//
// PRIVACY: nothing returned by the public endpoints ever contains the owner's identity,
// phone, email or the exact street. Only Wagalla admins can see those (routes/admin.js).
const { route } = require('../lib/router');
const { ok, fail } = require('../lib/http');
const { q, one, tx } = require('../lib/db');
const V = require('../lib/validate');
const A = require('../lib/auth');
const config = require('../lib/config');

const CATEGORIES = ['house_rent', 'guest_house', 'hotel', 'studio', 'villa', 'duplex'];
const PERIODS = ['month', 'night', 'year'];
const LAND_USES = ['residential', 'commercial', 'agricultural', 'mixed'];
const NEGOTIABLE = ['yes', 'no', 'slightly'];

const MAX_IMAGES = 12;
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;

const notFound = (what = 'Listing') => Object.assign(new Error(`${what} not found.`), { status: 404 });

// ───────────────────────── photos ─────────────────────────

// Accepts a "data:image/jpeg;base64,..." string, verifies it really is a JPEG/PNG/WebP, returns { mime, buf }.
function decodeImage(dataUrl) {
  const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new V.ValidationError('Photos must be JPEG, PNG or WebP images.');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length) throw new V.ValidationError('One of the photos is empty.');
  if (buf.length > MAX_IMAGE_BYTES) throw new V.ValidationError('One of the photos is too large (max 1.5 MB). The website shrinks photos automatically - please try again.');
  let mime = null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) mime = 'image/jpeg';
  else if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) mime = 'image/png';
  else if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') mime = 'image/webp';
  if (!mime) throw new V.ValidationError('One of the files is not a valid image.');
  return { mime, buf };
}

// Validate everything up-front so a bad photo is rejected before anything is saved.
function prepareImages(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new V.ValidationError('Photos must be a list.');
  if (list.length > MAX_IMAGES) throw new V.ValidationError(`You can upload at most ${MAX_IMAGES} photos.`);
  return list.map((img) => ({
    ...decodeImage(img && img.data),
    label: V.text(img && img.label, 'Photo label', { max: 60, required: false }),
    isPrivate: V.bool(img && img.private),
  }));
}

async function saveImages(t, type, listingId, images) {
  let order = 0;
  let havePrimary = false;
  for (const img of images) {
    const primary = !img.isPrivate && !havePrimary;
    if (primary) havePrimary = true;
    await t.q(
      `INSERT INTO listing_images (listing_type, listing_id, label, is_primary, is_private, sort_order, mime, data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [type, listingId, img.label, primary, img.isPrivate, order++, img.mime, img.buf]
    );
  }
}

// SQL fragment: URL of a listing's main public photo (uploaded -> /api/images/<id>, demo -> external url)
const PRIMARY_IMAGE = (typeVar, idVar) => `(
  SELECT COALESCE(li.url, '/api/images/' || li.id::text) FROM listing_images li
  WHERE li.listing_type = ${typeVar} AND li.listing_id = ${idVar} AND NOT li.is_private
  ORDER BY li.is_primary DESC, li.sort_order, li.created_at LIMIT 1)`;

route('GET', '/api/images/:id', async (req, res) => {
  const img = await one('SELECT url, mime, data, is_private FROM listing_images WHERE id = $1', [V.uuid(req.params.id)]);
  if (!img || img.is_private) return fail(res, 'Image not found.', 404);
  if (!img.data) { res.writeHead(302, { Location: img.url }); return res.end(); }
  res.writeHead(200, {
    'Content-Type': img.mime,
    'Content-Length': img.data.length,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(img.data);
});

// ───────────────────────── public search ─────────────────────────

/**
 * kind: 'property' | 'land' | 'all'
 * Supported query params:
 *   q, neighbourhood (comma list), sort (newest|price_asc|price_desc|views), page, limit, featured=1
 *   houses only: category, min_price, max_price, bedrooms (minimum), amenities (comma list, must have all), eco=1
 *   land only:   land_use, min_price, max_price, min_area, max_area
 * (In 'all' mode only q / neighbourhood / featured apply - rent and land prices can't be compared.)
 */
async function searchListings(kind, p) {
  const page = Math.max(1, parseInt(p.page, 10) || 1);
  const limit = Math.min(48, Math.max(1, parseInt(p.limit, 10) || 12));
  const params = [];
  const add = (v) => { params.push(v); return `$${params.length}`; };

  const propWhere = ["p.status = 'active'"];
  const landWhere = ["l.status = 'active'"];

  const hoods = V.list(p.neighbourhood).map((s) => s.toLowerCase());
  if (hoods.length) {
    const ph = add(hoods);
    propWhere.push(`lower(p.neighbourhood) = ANY(${ph}::text[])`);
    landWhere.push(`lower(l.neighbourhood) = ANY(${ph}::text[])`);
  }
  if (p.q && String(p.q).trim()) {
    const ph = add(`%${String(p.q).trim().slice(0, 80).replace(/[\\%_]/g, '\\$&')}%`);
    propWhere.push(`(p.title ILIKE ${ph} OR p.description ILIKE ${ph} OR p.neighbourhood ILIKE ${ph})`);
    landWhere.push(`(l.title ILIKE ${ph} OR l.description ILIKE ${ph} OR l.neighbourhood ILIKE ${ph})`);
  }
  if (p.featured === '1') { propWhere.push('p.is_featured'); landWhere.push('l.is_featured'); }

  if (kind === 'property') {
    if (p.category) {
      const cats = V.list(p.category).filter((c) => CATEGORIES.includes(c));
      if (cats.length) propWhere.push(`p.category = ANY(${add(cats)}::text[])`);
    }
    if (p.min_price) propWhere.push(`p.price >= ${add(V.int(p.min_price, 'min_price'))}`);
    if (p.max_price) propWhere.push(`p.price <= ${add(V.int(p.max_price, 'max_price'))}`);
    if (p.bedrooms !== undefined && p.bedrooms !== '') propWhere.push(`p.bedrooms >= ${add(V.int(p.bedrooms, 'bedrooms', { max: 100 }))}`);
    const am = V.list(p.amenities);
    if (am.length) propWhere.push(`p.amenities @> ${add(am)}::text[]`);
    if (p.eco === '1') propWhere.push('p.is_eco');
  }
  if (kind === 'land') {
    if (p.land_use) {
      const uses = V.list(p.land_use).filter((c) => LAND_USES.includes(c));
      if (uses.length) landWhere.push(`l.land_use = ANY(${add(uses)}::text[])`);
    }
    if (p.min_price) landWhere.push(`l.asking_price >= ${add(V.int(p.min_price, 'min_price'))}`);
    if (p.max_price) landWhere.push(`l.asking_price <= ${add(V.int(p.max_price, 'max_price'))}`);
    if (p.min_area) landWhere.push(`l.area_sqm >= ${add(V.num(p.min_area, 'min_area'))}`);
    if (p.max_area) landWhere.push(`l.area_sqm <= ${add(V.num(p.max_area, 'max_area'))}`);
  }

  const propSql = `SELECT 'property'::text AS type, p.id, p.title, p.price, p.price_period, p.category AS subtype,
      p.bedrooms, p.bathrooms, p.area_sqm, p.neighbourhood, p.city, NULL::text AS document_type, NULL::text AS negotiable,
      p.is_featured, p.is_eco, p.amenities, p.views_count, p.created_at
    FROM properties p WHERE ${propWhere.join(' AND ')}`;
  const landSql = `SELECT 'land'::text AS type, l.id, l.title, l.asking_price AS price, NULL::text AS price_period,
      l.land_use AS subtype, NULL::smallint AS bedrooms, NULL::smallint AS bathrooms, l.area_sqm, l.neighbourhood, l.city,
      l.document_type, l.negotiable, l.is_featured, false AS is_eco, '{}'::text[] AS amenities, l.views_count, l.created_at
    FROM lands l WHERE ${landWhere.join(' AND ')}`;
  const items = kind === 'property' ? propSql : kind === 'land' ? landSql : `${propSql} UNION ALL ${landSql}`;

  const order = kind !== 'all' && p.sort === 'price_asc' ? 'price ASC, created_at DESC'
    : kind !== 'all' && p.sort === 'price_desc' ? 'price DESC, created_at DESC'
    : p.sort === 'views' ? 'views_count DESC, created_at DESC'
    : 'is_featured DESC, created_at DESC';

  const countParams = params.slice();
  const rows = await q(
    `WITH items AS (${items})
     SELECT i.*, ${PRIMARY_IMAGE('i.type', 'i.id')} AS image
     FROM items i ORDER BY ${order} LIMIT ${add(limit)} OFFSET ${add((page - 1) * limit)}`,
    params
  );
  const total = (await one(`WITH items AS (${items}) SELECT count(*) AS n FROM items`, countParams)).n;
  return { items: rows, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

route('GET', '/api/listings', async (req, res) => {
  const kind = V.oneOf(req.query.type || 'all', 'type', ['all', 'property', 'land']);
  const { items, pagination } = await searchListings(kind, req.query);
  ok(res, { listings: items, pagination });
});

// Kept for the older pages / API docs
route('GET', '/api/properties', async (req, res) => {
  const { items, pagination } = await searchListings('property', req.query);
  ok(res, { properties: items, pagination });
});
route('GET', '/api/lands', async (req, res) => {
  const { items, pagination } = await searchListings('land', req.query);
  ok(res, { lands: items.map((l) => ({ ...l, asking_price: l.price })), pagination });
});

// ───────────────────────── public detail ─────────────────────────

async function getDetail(type, id) {
  const row = type === 'property'
    ? await one(`SELECT id, title, description, category, price, price_period, bedrooms, bathrooms, area_sqm,
                        neighbourhood, city, amenities, is_eco, is_featured, views_count, created_at
                 FROM properties WHERE id = $1 AND status = 'active'`, [id])
    : await one(`SELECT id, title, description, asking_price, negotiable, area_sqm, land_use,
                        neighbourhood, city, document_type, is_featured, views_count, created_at
                 FROM lands WHERE id = $1 AND status = 'active'`, [id]);
  if (!row) throw notFound(type === 'property' ? 'Property' : 'Land listing');

  const images = (await q(
    `SELECT id, label, COALESCE(url, '/api/images/' || id::text) AS url FROM listing_images
     WHERE listing_type = $1 AND listing_id = $2 AND NOT is_private
     ORDER BY is_primary DESC, sort_order, created_at`, [type, id]
  ));
  q(`UPDATE ${type === 'property' ? 'properties' : 'lands'} SET views_count = views_count + 1 WHERE id = $1`, [id]).catch(() => {});
  return { type, ...row, price: type === 'property' ? row.price : row.asking_price, images, visiting_fee: type === 'property' ? config.VISITING_FEE : undefined };
}

route('GET', '/api/listings/:type/:id', async (req, res) => {
  const type = V.oneOf(req.params.type, 'type', ['property', 'land']);
  ok(res, await getDetail(type, V.uuid(req.params.id)));
});
route('GET', '/api/properties/:id', async (req, res) => ok(res, await getDetail('property', V.uuid(req.params.id))));
route('GET', '/api/lands/:id', async (req, res) => ok(res, await getDetail('land', V.uuid(req.params.id))));

// ───────────────────────── owner: create ─────────────────────────

const bedroomsValue = (v) => {
  if (v === undefined || v === null || v === '') return null;
  if (/studio/i.test(String(v))) return 0;
  return V.int(String(v).replace('+', ''), 'Bedrooms', { min: 0, max: 200 });
};

route('POST', '/api/properties', A.requireRole('owner', 'admin'), async (req, res) => {
  const b = req.body;
  const d = {
    title: V.text(b.title, 'Title', { min: 5, max: 150 }),
    description: V.text(b.description, 'Description', { min: 20, max: 5000 }),
    category: V.oneOf(b.category, 'Category', CATEGORIES),
    price: V.int(b.price, 'Price', { min: 500, max: 10000000000 }),
    period: V.oneOf(b.price_period || 'month', 'Price period', PERIODS),
    bedrooms: bedroomsValue(b.bedrooms),
    bathrooms: V.int(b.bathrooms, 'Bathrooms', { min: 0, max: 100, required: false }),
    area: V.num(b.area_sqm, 'Area', { min: 1, max: 1000000, required: false }),
    hood: V.text(b.neighbourhood, 'Neighbourhood', { max: 80 }),
    street: V.text(b.street, 'Street / landmark', { max: 200, required: false }),
    amenities: (Array.isArray(b.amenities) ? b.amenities : []).map((a) => String(a).trim().slice(0, 40)).filter(Boolean).slice(0, 30),
    eco: V.bool(b.is_eco),
  };
  const images = prepareImages(b.images);
  const status = config.AUTO_APPROVE ? 'active' : 'pending';

  const id = await tx(async (t) => {
    const row = await t.one(
      `INSERT INTO properties (owner_id, title, description, category, price, price_period, bedrooms, bathrooms,
                               area_sqm, neighbourhood, street, amenities, is_eco, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [req.user.id, d.title, d.description, d.category, d.price, d.period, d.bedrooms, d.bathrooms,
       d.area, d.hood, d.street, d.amenities, d.eco, status]
    );
    await saveImages(t, 'property', row.id, images);
    return row.id;
  });
  ok(res, { id, status },
    status === 'active' ? 'Your property is now live on Wagalla Estate.' : 'Property submitted. It will appear once our team approves it (usually within 24 hours).', 201);
});

route('POST', '/api/lands', A.requireRole('owner', 'admin'), async (req, res) => {
  const b = req.body;
  const negotiable = String(b.negotiable || 'yes').toLowerCase().startsWith('no') ? 'no'
    : String(b.negotiable || '').toLowerCase().startsWith('slight') ? 'slightly' : 'yes';
  const d = {
    title: V.text(b.title, 'Title', { min: 5, max: 150 }),
    description: V.text(b.description, 'Description', { min: 20, max: 5000 }),
    price: V.int(b.asking_price, 'Asking price', { min: 10000, max: 1000000000000 }),
    area: V.num(b.area_sqm, 'Land area', { min: 1, max: 100000000 }),
    use: V.oneOf(String(b.land_use || 'residential').toLowerCase(), 'Land use', LAND_USES),
    hood: V.text(b.neighbourhood, 'Neighbourhood', { max: 80 }),
    street: V.text(b.street, 'Location / landmark', { max: 200, required: false }),
    docType: V.text(b.document_type, 'Document type', { max: 80, required: false }),
    docNotes: V.text(b.document_notes, 'Document notes', { max: 1000, required: false }),
  };
  const images = prepareImages(b.images);
  const status = config.AUTO_APPROVE ? 'active' : 'pending';

  const id = await tx(async (t) => {
    const row = await t.one(
      `INSERT INTO lands (owner_id, title, description, asking_price, negotiable, area_sqm, land_use,
                          neighbourhood, street, document_type, document_notes, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [req.user.id, d.title, d.description, d.price, negotiable, d.area, d.use, d.hood, d.street, d.docType, d.docNotes, status]
    );
    await saveImages(t, 'land', row.id, images);
    return row.id;
  });
  ok(res, { id, status },
    status === 'active' ? 'Your land is now listed on Wagalla Estate.' : 'Land listing submitted. It will appear once our team approves it (usually within 24 hours).', 201);
});

// ───────────────────────── owner: manage own listings ─────────────────────────

route('GET', '/api/properties/my/listings', A.requireRole('owner', 'admin'), async (req, res) => {
  ok(res, await q(
    `SELECT p.id, 'property' AS type, p.title, p.price, p.price_period, p.category, p.neighbourhood, p.status,
            p.rejection_reason, p.views_count, p.created_at, ${PRIMARY_IMAGE("'property'", 'p.id')} AS image,
            (SELECT count(*) FROM bookings b WHERE b.property_id = p.id) AS bookings_count
     FROM properties p WHERE p.owner_id = $1 ORDER BY p.created_at DESC`, [req.user.id]));
});

route('GET', '/api/lands/my/listings', A.requireRole('owner', 'admin'), async (req, res) => {
  ok(res, await q(
    `SELECT l.id, 'land' AS type, l.title, l.asking_price AS price, l.area_sqm, l.neighbourhood, l.status,
            l.rejection_reason, l.views_count, l.created_at, ${PRIMARY_IMAGE("'land'", 'l.id')} AS image
     FROM lands l WHERE l.owner_id = $1 ORDER BY l.created_at DESC`, [req.user.id]));
});

// Owners may edit their own listing and pause/unpause it. Only admins can approve/reject/mark rented or sold.
async function loadOwned(table, req) {
  const row = await one(`SELECT * FROM ${table} WHERE id = $1`, [V.uuid(req.params.id)]);
  if (!row) throw notFound();
  if (row.owner_id !== req.user.id && req.user.role !== 'admin') throw Object.assign(new Error('That is not your listing.'), { status: 403 });
  return row;
}

route('PATCH', '/api/properties/:id', A.requireRole('owner', 'admin'), async (req, res) => {
  const cur = await loadOwned('properties', req);
  const b = req.body;
  let status = cur.status;
  if (b.status) {
    const allowed = req.user.role === 'admin' ? ['pending', 'active', 'paused', 'rejected', 'rented'] : ['active', 'paused'];
    V.oneOf(b.status, 'Status', allowed);
    if (req.user.role !== 'admin' && !['active', 'paused'].includes(cur.status)) return fail(res, 'This listing cannot be changed right now.', 403);
    status = b.status;
  }
  await one(
    `UPDATE properties SET
       title = COALESCE($2,title), description = COALESCE($3,description), price = COALESCE($4,price),
       price_period = COALESCE($5,price_period), bedrooms = COALESCE($6,bedrooms), bathrooms = COALESCE($7,bathrooms),
       area_sqm = COALESCE($8,area_sqm), neighbourhood = COALESCE($9,neighbourhood), street = COALESCE($10,street),
       amenities = COALESCE($11,amenities), is_eco = COALESCE($12,is_eco), status = $13, updated_at = now()
     WHERE id = $1 RETURNING id`,
    [cur.id,
     V.text(b.title, 'Title', { min: 5, max: 150, required: false }),
     V.text(b.description, 'Description', { min: 20, max: 5000, required: false }),
     V.int(b.price, 'Price', { min: 500, max: 10000000000, required: false }),
     b.price_period ? V.oneOf(b.price_period, 'Price period', PERIODS) : null,
     bedroomsValue(b.bedrooms),
     V.int(b.bathrooms, 'Bathrooms', { min: 0, max: 100, required: false }),
     V.num(b.area_sqm, 'Area', { min: 1, max: 1000000, required: false }),
     V.text(b.neighbourhood, 'Neighbourhood', { max: 80, required: false }),
     V.text(b.street, 'Street', { max: 200, required: false }),
     Array.isArray(b.amenities) ? b.amenities.map((a) => String(a).trim().slice(0, 40)).filter(Boolean).slice(0, 30) : null,
     b.is_eco === undefined ? null : V.bool(b.is_eco),
     status]
  );
  ok(res, null, 'Property updated.');
});

route('PATCH', '/api/lands/:id', A.requireRole('owner', 'admin'), async (req, res) => {
  const cur = await loadOwned('lands', req);
  const b = req.body;
  let status = cur.status;
  if (b.status) {
    const allowed = req.user.role === 'admin' ? ['pending', 'active', 'paused', 'rejected', 'sold'] : ['active', 'paused'];
    V.oneOf(b.status, 'Status', allowed);
    if (req.user.role !== 'admin' && !['active', 'paused'].includes(cur.status)) return fail(res, 'This listing cannot be changed right now.', 403);
    status = b.status;
  }
  await one(
    `UPDATE lands SET
       title = COALESCE($2,title), description = COALESCE($3,description), asking_price = COALESCE($4,asking_price),
       area_sqm = COALESCE($5,area_sqm), neighbourhood = COALESCE($6,neighbourhood), street = COALESCE($7,street),
       document_type = COALESCE($8,document_type), status = $9, updated_at = now()
     WHERE id = $1 RETURNING id`,
    [cur.id,
     V.text(b.title, 'Title', { min: 5, max: 150, required: false }),
     V.text(b.description, 'Description', { min: 20, max: 5000, required: false }),
     V.int(b.asking_price, 'Asking price', { min: 10000, max: 1000000000000, required: false }),
     V.num(b.area_sqm, 'Land area', { min: 1, max: 100000000, required: false }),
     V.text(b.neighbourhood, 'Neighbourhood', { max: 80, required: false }),
     V.text(b.street, 'Location', { max: 200, required: false }),
     V.text(b.document_type, 'Document type', { max: 80, required: false }),
     status]
  );
  ok(res, null, 'Land listing updated.');
});

async function removeListing(type, req, res) {
  const cur = await loadOwned(type === 'property' ? 'properties' : 'lands', req);
  await tx(async (t) => {
    await t.q('DELETE FROM listing_images WHERE listing_type = $1 AND listing_id = $2', [type, cur.id]);
    await t.q('DELETE FROM saved_listings WHERE listing_type = $1 AND listing_id = $2', [type, cur.id]);
    await t.q(`DELETE FROM ${type === 'property' ? 'properties' : 'lands'} WHERE id = $1`, [cur.id]);
  });
  ok(res, null, 'Listing removed.');
}
route('DELETE', '/api/properties/:id', A.requireRole('owner', 'admin'), (req, res) => removeListing('property', req, res));
route('DELETE', '/api/lands/:id', A.requireRole('owner', 'admin'), (req, res) => removeListing('land', req, res));
