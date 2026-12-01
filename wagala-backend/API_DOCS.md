# Wagalla Estate API

Base address: the same address as the website, under `/api` (e.g. `http://localhost:5050/api`).
Every response looks like `{ "success": true|false, "message": "...", "data": ... }`.
Logged-in requests send `Authorization: Bearer <token>` (the token comes from login/register and lasts 7 days).

Roles: `customer`, `owner`, `admin`. Public endpoints never return an owner's identity, phone, email or exact street.

## Listings (public)

| Method | Path | Notes |
|---|---|---|
| GET | `/listings` | Houses **and** land. `type=all\|property\|land`, `q`, `neighbourhood=A,B`, `sort=newest\|price_asc\|price_desc\|views`, `page`, `limit` (max 48), `featured=1`. Houses: `category=villa,studio`, `min_price`, `max_price`, `bedrooms` (minimum), `amenities=Parking,Garden` (must have all), `eco=1`. Land: `land_use`, `min_price`, `max_price`, `min_area`, `max_area`. |
| GET | `/listings/:type/:id` | Full details + photos (`type` = `property` or `land`). |
| GET | `/properties`, `/properties/:id`, `/lands`, `/lands/:id` | Same data, older shape. |
| GET | `/images/:id` | A stored photo (cacheable). Private photos return 404. |

## Owners

| Method | Path | Notes |
|---|---|---|
| POST | `/properties` | `title, description, category, price, price_period, bedrooms, bathrooms, area_sqm, neighbourhood, street, amenities[], is_eco, images[]` where each image is `{ data: "data:image/jpeg;base64,...", label }` (max 12, 1.5 MB each). |
| POST | `/lands` | `title, description, asking_price, negotiable, area_sqm, land_use, neighbourhood, street, document_type, document_notes, images[]` - an image with `private: true` is visible to admins only. |
| GET | `/properties/my/listings`, `/lands/my/listings` | The owner's own listings with status. |
| PATCH | `/properties/:id`, `/lands/:id` | Edit; owners may only set status to `active` or `paused`. |
| DELETE | `/properties/:id`, `/lands/:id` | Remove. |
| GET | `/bookings/owner` | Viewings on their houses (no visitor phone/email). |

## Customers & everyone

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Register needs `role: "owner"` + `agreed_terms: true` for owners. |
| GET | `/auth/me` - PATCH `/auth/profile` - POST `/auth/change-password` | |
| POST | `/enquiries` | `type, listing_id, sender_name, sender_phone, message` - goes to Wagalla admins only. |
| POST | `/contact` | Contact form. |
| GET | `/bookings/slots?property_id=&date=YYYY-MM-DD` | The 10 daily slots and which are free. |
| POST | `/bookings` | Book a viewing. The same slot can never be booked twice. `fee_paid` stays false until an admin confirms the payment. |
| GET/POST | `/saved`, DELETE `/saved/:id` | Favourites (login required; POST toggles). |
| POST | `/alerts/subscribe` | New-listing alerts. |
| GET | `/blog/posts`, `/blog/posts/:slug` | Blog. |
| GET/POST | `/forum/threads`, `/forum/threads/:id`, `/forum/threads/:id/replies` | Forum. |
| GET/POST | `/neighbourhoods/:name/reviews` | Reviews appear after moderation. |
| GET | `/health` | Server + database status. |

## Admin (`/admin/...`, admin login required)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/dashboard` | Totals, revenue, recent activity. |
| GET | `/admin/properties`, `/admin/lands` | All listings **with owner contact details**. `?status=pending` etc. |
| PATCH | `/admin/properties/:id/approve\|reject\|feature`, same for `/admin/lands/:id/...` | Moderation. |
| PATCH | `/admin/properties/:id/mark-rented` | Records the **first month's rent** as commission. Per-night listings need `{ "amount": ... }`. |
| PATCH | `/admin/lands/:id/mark-sold` | Records `LAND_COMMISSION_PERCENT`% of `sale_price` (defaults to asking price). |
| GET | `/admin/listings/:type/:id/images`, `/admin/images/:id` | Includes private photos (e.g. land-title photo). |
| GET | `/admin/bookings` - PATCH `.../:id/confirm\|cancel\|complete\|mark-paid` | `mark-paid` = visiting fee received. |
| GET | `/admin/enquiries`, `/admin/contacts` - PATCH `/admin/enquiries/:id/read\|reply` | With owner contact for follow-up. |
| GET | `/admin/commissions` - PATCH `.../:id/mark-paid` | |
| GET/POST/PATCH/DELETE | `/admin/blog`, `/admin/reviews`, `/admin/forum/threads/:id`, `/admin/users`, `/admin/alerts` | Content & user management. |
