# WAGALLA ESTATE — website + server

```
wagala/           the website (HTML, CSS, JS)        <- what visitors see
wagala-backend/   the server + database connection   <- Node.js + PostgreSQL (Neon)
```

## Run it

1. Read **wagala-backend/NEON_SETUP.md** (create the Neon database, 5 minutes).
2. In `wagala-backend`:  `npm install`  ->  `npm run db:setup`  ->  `npm start`
3. Open **http://localhost:5050**

> If you already have an older `wagala-backend` folder on your computer, **delete it first** and unzip this one
> fresh. The old `server-standalone.js`, `src/` and `wagalla-db.json` are replaced by this version.

## What is connected to the database

| Page | What it does now |
|---|---|
| `listings.html` | Shows every house **and** plot of land in the database: tabs, filters, search, sorting, pages, photo gallery pop-up, enquiry form |
| `index.html` | Featured houses and land come from the database |
| `register-property.html` | Owner agreement -> account -> property details + photos -> published |
| `land-for-sale.html` | Browse plots; owner agreement -> list land (with a private title-document photo) |
| `booking.html` | Real properties, real time slots, double-booking impossible, saved in the database |
| `contact.html`, `login.html` | Messages and accounts are saved |

## Still sample content (not connected yet)

* `dashboard.html` – the owner/admin screens show **sample numbers**; the data and endpoints exist (see `API_DOCS.md`) but the screens are not wired yet.
* `blog.html`, `neighbourhoods.html` – static pages (the API for blog, forum and reviews is ready).
* **Placeholder wording to replace with your real information:** the About page (founder biography, team members and photos, milestones, statistics), the homepage figures "1,800+ Happy Clients" and "12 Years Experience", the testimonials, and the blog article previews.
* Payments: there is no payment gateway. Booking explains that an agent sends Mobile Money details, and an admin marks the visiting fee as received.
