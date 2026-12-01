-- =====================================================================
--  WAGALLA ESTATE — database schema (PostgreSQL 14+, works on Neon)
--  Safe to run repeatedly: every statement is IF NOT EXISTS.
--  Run it with:  npm run db:setup
-- =====================================================================

-- ---------- USERS ----------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name    text NOT NULL,
  last_name     text NOT NULL,
  email         text NOT NULL,
  phone         text NOT NULL,
  whatsapp      text,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'customer' CHECK (role IN ('admin','owner','customer')),
  is_verified   boolean NOT NULL DEFAULT false,
  is_active     boolean NOT NULL DEFAULT true,
  agreed_terms  boolean NOT NULL DEFAULT false,
  agreed_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (lower(email));

-- ---------- HOUSES / GUEST HOUSES / HOTELS ---------------------------
CREATE TABLE IF NOT EXISTS properties (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            text NOT NULL,
  description      text NOT NULL,
  category         text NOT NULL CHECK (category IN ('house_rent','guest_house','hotel','studio','villa','duplex')),
  price            bigint NOT NULL CHECK (price > 0),                 -- FCFA
  price_period     text NOT NULL DEFAULT 'month' CHECK (price_period IN ('month','night','year')),
  bedrooms         smallint CHECK (bedrooms >= 0),                    -- 0 = studio (rooms for hotels)
  bathrooms        smallint CHECK (bathrooms >= 0),
  area_sqm         numeric(10,2) CHECK (area_sqm > 0),
  neighbourhood    text NOT NULL,
  street           text,
  city             text NOT NULL DEFAULT 'Yaoundé',
  amenities        text[] NOT NULL DEFAULT '{}',
  is_eco           boolean NOT NULL DEFAULT false,
  is_featured      boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','paused','rejected','rented')),
  rejection_reason text,
  views_count      integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS properties_status_idx ON properties (status, created_at DESC);
CREATE INDEX IF NOT EXISTS properties_owner_idx  ON properties (owner_id);

-- ---------- LAND -----------------------------------------------------
CREATE TABLE IF NOT EXISTS lands (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title            text NOT NULL,
  description      text NOT NULL,
  asking_price     bigint NOT NULL CHECK (asking_price > 0),          -- FCFA
  negotiable       text NOT NULL DEFAULT 'yes' CHECK (negotiable IN ('yes','no','slightly')),
  area_sqm         numeric(12,2) NOT NULL CHECK (area_sqm > 0),
  land_use         text NOT NULL DEFAULT 'residential' CHECK (land_use IN ('residential','commercial','agricultural','mixed')),
  neighbourhood    text NOT NULL,
  street           text,
  city             text NOT NULL DEFAULT 'Yaoundé',
  document_type    text,
  document_notes   text,
  is_featured      boolean NOT NULL DEFAULT false,
  status           text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','paused','sold','rejected')),
  rejection_reason text,
  views_count      integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lands_status_idx ON lands (status, created_at DESC);
CREATE INDEX IF NOT EXISTS lands_owner_idx  ON lands (owner_id);

-- ---------- PHOTOS (for houses AND land) ------------------------------
-- Uploaded photos are stored right here in Postgres (bytea) so the site works
-- on any host with no extra storage service. Demo data can use external urls.
-- is_private photos (e.g. a picture of a land title) are NEVER served publicly.
CREATE TABLE IF NOT EXISTS listing_images (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_type text NOT NULL CHECK (listing_type IN ('property','land')),
  listing_id   uuid NOT NULL,
  label        text,                     -- front / back / top / living_room ... or free text
  is_primary   boolean NOT NULL DEFAULT false,
  is_private   boolean NOT NULL DEFAULT false,
  sort_order   integer NOT NULL DEFAULT 0,
  url          text,
  mime         text,
  data         bytea,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (url IS NOT NULL OR data IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS listing_images_listing_idx ON listing_images (listing_type, listing_id, sort_order);

-- ---------- VIEWING BOOKINGS -----------------------------------------
CREATE TABLE IF NOT EXISTS bookings (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference      text NOT NULL,
  property_id    uuid NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  customer_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  customer_name  text NOT NULL,
  customer_phone text NOT NULL,
  customer_email text,
  visit_date     date NOT NULL,
  visit_time     text NOT NULL,                       -- 'HH:MM'
  notes          text,
  visiting_fee   integer NOT NULL DEFAULT 5000,
  fee_paid       boolean NOT NULL DEFAULT false,      -- only an admin can set this
  payment_method text,
  payment_ref    text,                                -- reference the customer CLAIMS; admin verifies
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','completed','cancelled','no_show')),
  confirmed_at   timestamptz,
  cancelled_at   timestamptz,
  cancel_reason  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
-- two people can never hold the same slot (also protects against double-clicks)
CREATE UNIQUE INDEX IF NOT EXISTS bookings_slot_key
  ON bookings (property_id, visit_date, visit_time) WHERE status IN ('pending','confirmed');

-- ---------- ENQUIRIES & CONTACT (all go to Wagalla admins) ------------
CREATE TABLE IF NOT EXISTS enquiries (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_type text NOT NULL CHECK (listing_type IN ('property','land')),
  listing_id   uuid NOT NULL,
  sender_name  text NOT NULL,
  sender_phone text NOT NULL,
  sender_email text,
  message      text NOT NULL,
  status       text NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','replied','closed')),
  admin_notes  text,
  replied_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enquiries_status_idx ON enquiries (status, created_at DESC);

CREATE TABLE IF NOT EXISTS contact_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subject    text NOT NULL DEFAULT 'General Enquiry',
  name       text NOT NULL,
  email      text NOT NULL,
  phone      text,
  message    text NOT NULL,
  status     text NOT NULL DEFAULT 'new' CHECK (status IN ('new','read','replied')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- COMMISSIONS ------------------------------------------------
-- Created by an admin when a house is rented / land is sold (see routes/admin.js)
CREATE TABLE IF NOT EXISTS commissions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL CHECK (kind IN ('house_rent','land_sale','visiting_fee','other')),
  listing_type   text CHECK (listing_type IN ('property','land')),
  listing_id     uuid,
  owner_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  amount         bigint NOT NULL CHECK (amount >= 0),
  rate           numeric(6,2),
  description    text,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','waived')),
  payment_method text,
  payment_ref    text,
  paid_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- ---------- SAVED LISTINGS & ALERTS ------------------------------------
CREATE TABLE IF NOT EXISTS saved_listings (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_type text NOT NULL CHECK (listing_type IN ('property','land')),
  listing_id   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, listing_type, listing_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  phone         text,
  neighbourhood text NOT NULL DEFAULT '',
  max_price     bigint,
  listing_type  text NOT NULL DEFAULT 'property' CHECK (listing_type IN ('property','land')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email, listing_type, neighbourhood)
);

-- ---------- BLOG, FORUM, NEIGHBOURHOOD REVIEWS -------------------------
CREATE TABLE IF NOT EXISTS blog_posts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title        text NOT NULL,
  slug         text NOT NULL UNIQUE,
  excerpt      text,
  content      text NOT NULL,
  cover_image  text,
  category     text NOT NULL DEFAULT 'General',
  author_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  author_name  text NOT NULL DEFAULT 'Wagalla Estate',
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  views_count  integer NOT NULL DEFAULT 0,
  published_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS forum_threads (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  user_name     text NOT NULL,
  title         text NOT NULL,
  body          text NOT NULL,
  category      text NOT NULL DEFAULT 'General Q&A',
  replies_count integer NOT NULL DEFAULT 0,
  views_count   integer NOT NULL DEFAULT 0,
  likes_count   integer NOT NULL DEFAULT 0,
  is_pinned     boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed','removed')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS forum_replies (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id   uuid NOT NULL REFERENCES forum_threads(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  user_name   text NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS neighbourhood_reviews (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  neighbourhood text NOT NULL,
  user_name     text NOT NULL,
  rating        smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review        text NOT NULL,
  is_approved   boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);
