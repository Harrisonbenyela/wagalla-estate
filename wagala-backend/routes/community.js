// Saved listings, price alerts, blog, community forum, neighbourhood reviews.
const { route } = require('../lib/router');
const { ok, fail, rateLimit } = require('../lib/http');
const { q, one } = require('../lib/db');
const V = require('../lib/validate');
const A = require('../lib/auth');

const postLimit = rateLimit({ windowMs: 3600 * 1000, max: 30, message: 'You are posting too quickly. Please try again later.' });

// ───────────────────────── saved listings ─────────────────────────

route('GET', '/api/saved', A.requireUser, async (req, res) => {
  ok(res, await q(
    `SELECT s.id AS saved_id, s.listing_type, s.listing_id, s.created_at,
            COALESCE(p.title, l.title) AS title, COALESCE(p.price, l.asking_price) AS price,
            COALESCE(p.neighbourhood, l.neighbourhood) AS neighbourhood,
            (SELECT COALESCE(li.url, '/api/images/' || li.id::text) FROM listing_images li
              WHERE li.listing_type = s.listing_type AND li.listing_id = s.listing_id AND NOT li.is_private
              ORDER BY li.is_primary DESC, li.sort_order LIMIT 1) AS image
     FROM saved_listings s
     LEFT JOIN properties p ON s.listing_type = 'property' AND p.id = s.listing_id AND p.status = 'active'
     LEFT JOIN lands l      ON s.listing_type = 'land'     AND l.id = s.listing_id AND l.status = 'active'
     WHERE s.user_id = $1 AND (p.id IS NOT NULL OR l.id IS NOT NULL)
     ORDER BY s.created_at DESC`, [req.user.id]));
});

// Toggle: saves if not saved yet, un-saves if already saved.
route('POST', '/api/saved', A.requireUser, async (req, res) => {
  const type = V.oneOf(req.body.listing_type, 'listing_type', ['property', 'land']);
  const id = V.uuid(req.body.listing_id, 'listing_id');
  const removed = await one('DELETE FROM saved_listings WHERE user_id = $1 AND listing_type = $2 AND listing_id = $3 RETURNING id', [req.user.id, type, id]);
  if (removed) return ok(res, { saved: false }, 'Removed from saved listings.');
  await one('INSERT INTO saved_listings (user_id, listing_type, listing_id) VALUES ($1,$2,$3) RETURNING id', [req.user.id, type, id]);
  ok(res, { saved: true }, 'Saved!', 201);
});

route('DELETE', '/api/saved/:saved_id', A.requireUser, async (req, res) => {
  await q('DELETE FROM saved_listings WHERE id = $1 AND user_id = $2', [V.uuid(req.params.saved_id, 'saved_id'), req.user.id]);
  ok(res, null, 'Removed from saved listings.');
});

// ───────────────────────── alerts ─────────────────────────

route('POST', '/api/alerts/subscribe', postLimit, async (req, res) => {
  const b = req.body;
  await q(
    `INSERT INTO alerts (email, phone, neighbourhood, max_price, listing_type)
     VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email, listing_type, neighbourhood) DO UPDATE SET is_active = true, max_price = EXCLUDED.max_price`,
    [V.email(b.email), V.text(b.phone, 'Phone', { max: 30, required: false }),
     V.text(b.neighbourhood, 'Neighbourhood', { max: 80, required: false }) || '',
     V.int(b.max_price, 'Max price', { required: false }), V.oneOf(b.listing_type || 'property', 'listing_type', ['property', 'land'])]
  );
  ok(res, null, 'Subscribed! You will be alerted about matching new listings.', 201);
});

route('DELETE', '/api/alerts/unsubscribe', async (req, res) => {
  await q('UPDATE alerts SET is_active = false WHERE email = $1', [V.email(req.query.email)]);
  ok(res, null, 'Unsubscribed.');
});

// ───────────────────────── blog ─────────────────────────

route('GET', '/api/blog/posts', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
  const cat = req.query.category || null;
  const where = `status = 'published' AND ($1::text IS NULL OR category = $1)`;
  const posts = await q(
    `SELECT id, title, slug, excerpt, cover_image, category, author_name, views_count, published_at
     FROM blog_posts WHERE ${where} ORDER BY published_at DESC LIMIT $2 OFFSET $3`, [cat, limit, (page - 1) * limit]);
  const total = (await one(`SELECT count(*) AS n FROM blog_posts WHERE ${where}`, [cat])).n;
  ok(res, { posts, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
});

route('GET', '/api/blog/posts/:slug', async (req, res) => {
  const post = await one(`SELECT * FROM blog_posts WHERE slug = $1 AND status = 'published'`, [req.params.slug]);
  if (!post) return fail(res, 'Post not found.', 404);
  q('UPDATE blog_posts SET views_count = views_count + 1 WHERE id = $1', [post.id]).catch(() => {});
  const related = await q(
    `SELECT id, title, slug, excerpt, cover_image, category, published_at FROM blog_posts
     WHERE category = $1 AND id <> $2 AND status = 'published' ORDER BY published_at DESC LIMIT 3`, [post.category, post.id]);
  ok(res, { ...post, related });
});

// ───────────────────────── forum ─────────────────────────

route('GET', '/api/forum/threads', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
  const cat = req.query.category || null;
  const where = `status = 'active' AND ($1::text IS NULL OR category = $1)`;
  const threads = await q(
    `SELECT id, user_name, title, body, category, replies_count, views_count, likes_count, is_pinned, created_at, updated_at
     FROM forum_threads WHERE ${where} ORDER BY is_pinned DESC, updated_at DESC LIMIT $2 OFFSET $3`, [cat, limit, (page - 1) * limit]);
  const total = (await one(`SELECT count(*) AS n FROM forum_threads WHERE ${where}`, [cat])).n;
  ok(res, { threads, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
});

route('GET', '/api/forum/threads/:id', async (req, res) => {
  const id = V.uuid(req.params.id);
  const thread = await one(
    `SELECT id, user_name, title, body, category, replies_count, views_count, likes_count, created_at
     FROM forum_threads WHERE id = $1 AND status = 'active'`, [id]);
  if (!thread) return fail(res, 'Thread not found.', 404);
  q('UPDATE forum_threads SET views_count = views_count + 1 WHERE id = $1', [id]).catch(() => {});
  const replies = await q('SELECT id, user_name, body, created_at FROM forum_replies WHERE thread_id = $1 ORDER BY created_at', [id]);
  ok(res, { ...thread, replies });
});

const displayName = (req) => (req.user ? `${req.user.first_name} ${req.user.last_name}` : V.text(req.body.user_name, 'Your name', { max: 60 }));

route('POST', '/api/forum/threads', A.optionalUser, postLimit, async (req, res) => {
  const b = req.body;
  const row = await one(
    `INSERT INTO forum_threads (user_id, user_name, title, body, category) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
    [req.user ? req.user.id : null, displayName(req), V.text(b.title, 'Title', { min: 5, max: 200 }),
     V.text(b.body, 'Message', { min: 5, max: 5000 }), V.text(b.category, 'Category', { max: 60, required: false }) || 'General Q&A']
  );
  ok(res, { id: row.id }, 'Posted!', 201);
});

route('POST', '/api/forum/threads/:id/replies', A.optionalUser, postLimit, async (req, res) => {
  const id = V.uuid(req.params.id);
  if (!(await one(`SELECT id FROM forum_threads WHERE id = $1 AND status = 'active'`, [id]))) return fail(res, 'Thread not found.', 404);
  const row = await one(
    `INSERT INTO forum_replies (thread_id, user_id, user_name, body) VALUES ($1,$2,$3,$4) RETURNING id`,
    [id, req.user ? req.user.id : null, displayName(req), V.text(req.body.body, 'Reply', { min: 2, max: 5000 })]
  );
  await q('UPDATE forum_threads SET replies_count = replies_count + 1, updated_at = now() WHERE id = $1', [id]);
  ok(res, { id: row.id }, 'Reply posted!', 201);
});

route('PATCH', '/api/forum/threads/:id/like', postLimit, async (req, res) => {
  await q('UPDATE forum_threads SET likes_count = likes_count + 1 WHERE id = $1', [V.uuid(req.params.id)]);
  ok(res, null, 'Liked.');
});

// ───────────────────────── neighbourhood reviews ─────────────────────────

route('GET', '/api/neighbourhoods/:name/reviews', async (req, res) => {
  ok(res, await q(
    `SELECT id, user_name, rating, review, created_at FROM neighbourhood_reviews
     WHERE lower(neighbourhood) = lower($1) AND is_approved ORDER BY created_at DESC`, [req.params.name]));
});

route('POST', '/api/neighbourhoods/:name/reviews', postLimit, async (req, res) => {
  const b = req.body;
  await q(
    `INSERT INTO neighbourhood_reviews (neighbourhood, user_name, rating, review) VALUES ($1,$2,$3,$4)`,
    [V.text(req.params.name, 'Neighbourhood', { max: 80 }), V.text(b.user_name, 'Your name', { max: 60 }),
     V.int(b.rating, 'Rating', { min: 1, max: 5 }), V.text(b.review, 'Review', { min: 5, max: 2000 })]
  );
  ok(res, null, 'Thank you! Your review will appear after moderation.', 201);
});
