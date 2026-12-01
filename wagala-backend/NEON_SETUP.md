# Putting Wagalla Estate on Neon

**Neon is your database** (PostgreSQL in the cloud). The Node server in this folder still has to run
somewhere - your own computer while you test, a hosting service when you go live (see section 4).

---

## 1. Create the database (about 5 minutes)

1. Go to **neon.tech**, sign up, and click **Create project**. Name it `wagalla-estate`.
   Neon has no African region - choose a European one (Frankfurt or London) for the best speed from Cameroon.
2. On the project page click **Connect**. Switch **Connection pooling ON** (the host name will contain
   `-pooler`) and **copy the connection string**. It looks like:
   `postgresql://user:password@ep-xxxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require`
   Paste it exactly as given - do not edit it.

## 2. Connect the website to it

Open PowerShell in the `wagala-backend` folder:

```powershell
copy .env.example .env
notepad .env
```

In the file, set three things:

| Setting        | What to put |
|----------------|-------------|
| `DATABASE_URL` | the string you copied from Neon |
| `JWT_SECRET`   | a long random text - make one with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `ADMIN_EMAIL`  | the email you will log in with as admin |

Then run these three commands:

```powershell
npm install
npm run db:setup
npm start
```

* `npm run db:setup` creates all the tables and your admin account. **It prints the admin password once - save it.**
  (It is safe to run again; it never deletes anything.)
* Want to see the site with sample houses and land first? Run `npm run db:demo`.
  Remove the samples any time with `npm run db:demo-clear`.
* Open **http://localhost:5050** - that is the whole website, served by your server.

## 3. Check that it works

1. Open `http://localhost:5050/api/health` - it should say `"database": "connected"`.
2. On the site, go to **Login -> Create Account -> Property Owner**, then list a house.
   It appears on the **Listings** page straight away (see `AUTO_APPROVE_LISTINGS` below).
3. In the Neon dashboard, open **Tables** - you will see your new house in the `properties` table.

## 4. Going live (hosting the server)

Neon only stores data. To put the site on the internet, deploy this project to a Node host such as
**Render**, **Railway** or **Fly.io**. On Render, for example:

1. Put both folders (`wagala` and `wagala-backend`) in one GitHub repository.
2. New -> **Web Service** -> pick the repository.
3. **Root Directory:** `wagala-backend`  -  **Build Command:** `npm install`  -  **Start Command:** `npm start`
4. Add these **Environment Variables**: `DATABASE_URL`, `JWT_SECRET`, `NODE_ENV=production`
   (and `ADMIN_EMAIL` if you will run `npm run db:setup` from the host's shell).
5. If your folders are arranged differently, set `FRONTEND_DIR` to the path of the `wagala` website folder.

The host gives you an `https://...` address; the website and the API share it, so nothing else needs configuring.

### Before real customers use it

- [ ] Run `npm run db:demo-clear` if you ever added sample data.
- [ ] Keep `.env` private - never upload it to GitHub (the included `.gitignore` already protects it).
- [ ] `NODE_ENV=production` is set on the host.
- [ ] Decide on `AUTO_APPROVE_LISTINGS` (below).
- [ ] Replace the placeholder text on the About page (founder story, team, statistics) with your real information.

## Settings you may want to change (in `.env`)

| Setting | Default | Meaning |
|---|---|---|
| `AUTO_APPROVE_LISTINGS` | `true` | `true`: new listings appear immediately. `false`: they wait as *pending* until an admin approves them (the approval endpoints exist; a screen for them is not built yet). |
| `VISITING_FEE_FCFA` | `5000` | Fee shown to customers booking a viewing. |
| `LAND_COMMISSION_PERCENT` | `10` | Wagalla's share of a land sale, used when an admin marks land as sold. |

## Good to know

* **Photos live in the database.** Owners' photos are shrunk in the browser (about 150-250 KB each) and stored in
  Neon. The free plan's 0.5 GB holds roughly 2,000+ photos. When you outgrow that, move photos to a storage service
  such as Cloudinary - the rest of the system will not change.
* **First visit can be slow.** On the free plan Neon pauses an idle database; the first request after a pause can take
  a few seconds. The server waits for it automatically.
* **Privacy.** Owners' phone numbers, emails and the exact street are never returned by the public pages - only
  by admin-only endpoints. Photos marked *private* (the land-title photo) are never served publicly.

## If something goes wrong

| You see | Do this |
|---|---|
| `DATABASE_URL is not set` | You have no `.env` file yet, or it is in the wrong folder (it must sit next to `server.js`). |
| `password authentication failed` | Copy the connection string again from Neon's **Connect** button. |
| `SSL` / `TLS` error | Make sure the string still ends with `?sslmode=require`. |
| `Connection terminated` / timeout | Neon was waking up. Wait 10 seconds and try again. |
| `tables are missing` | Run `npm run db:setup` once. |
| `Port 5050 is already used` | Another program has it: `$env:PORT=5051; npm start` |
| Cannot log in as admin | The password is the one `db:setup` printed. Lost it? Set `ADMIN_PASSWORD` in `.env`, delete the admin row in Neon's SQL editor (`DELETE FROM users WHERE role='admin';`) and run `npm run db:setup` again. |
