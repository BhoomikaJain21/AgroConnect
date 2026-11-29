# AgroConnect — Direct Farmer-to-Buyer Marketplace

Frontend: plain **HTML + CSS + JavaScript** (no frameworks). Backend: Node.js + Express + MongoDB (Mongoose).

```
agroconnect/
├── backend/
│   ├── server.js · app.js · seed.js · package.json · .env.example
│   ├── config/  middleware/  models/  routes/  utils/
│   └── test/    (end-to-end tests that run without a database)
└── frontend/    (the ONLY folder the server exposes to the browser)
    ├── index.html  auth.html  farmer-dashboard.html  buyer-dashboard.html  admin.html
    ├── css/  (styles.css, portal.css, auth.css)
    └── js/   (common.js, landing.js, auth.js, farmer.js, buyer.js, admin.js)
```

## 1. Run it

```bash
cd backend
npm install
cp .env.example .env        # then edit .env (see step 2)
npm run seed                # optional: demo users, crops, orders, reviews
npm start                   # open http://localhost:5000
```

## 2. Database — exact steps (use a NEW database)

The data model changed (hashed passwords, files stored in MongoDB, new collections), so start fresh.
You do **not** need to delete anything in Atlas/Compass by hand:

1. In `backend/.env` set `MONGODB_URI` with a **new database name** at the end, e.g.
   `...mongodb.net/agroconnect_v2?retryWrites=true&w=majority` (local: `mongodb://127.0.0.1:27017/agroconnect_v2`).
   MongoDB creates the database and collections automatically on first write.
2. Set `JWT_SECRET` to a long random string:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
3. `npm run seed` (adds the admin + demo data). To wipe and re-seed later: `npm run seed:reset`.
4. `npm start`. The default admin is created automatically if missing (`ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env`).

Collections created: `users, fileassets, kycsubmissions, otpcodes, produces, requirements, applications, quotes, orders, carts, wishlists, reviews`.
**Everything is stored in the database**: KYC PDFs and product photos live in `fileassets` (no `uploads/` folder, no disk paths), every KYC submission is kept as history, and reviews/ratings, carts, wishlists, negotiations and order timelines are all persisted.

### Demo logins (after `npm run seed`)
| Role | Email | Password |
|---|---|---|
| Admin | admin@agroconnect.in | value of `ADMIN_PASSWORD` in `.env` (default `Admin@12345`) |
| Farmer (approved) | bhoomika.farmer@agroconnect.in | `pass123#` |
| Farmer (pending KYC) | suresh.farmer@agroconnect.in | `pass123#` |
| Buyer (approved) | rohan.malwa@agroconnect.in | `pass123#` |

E-mail OTP: if `EMAIL_USER`/`EMAIL_PASS` are blank (and `NODE_ENV` is not `production`) the code is printed in the server console **and shown on screen** so you can demo registration and password reset without SMTP.

## 3. ⚠️ Security: do this now
The zip you shared contained a real `backend/.env` (MongoDB password + Gmail app password). Treat both as leaked:
**rotate the MongoDB user password and revoke/regenerate the Gmail app password.** Never commit `.env` (a `.gitignore` is included).

## 4. What was wrong, and what changed

**Bugs that broke features**
- `GET /api/orders` 404 (seen in your recording) and the farmer's Accept/Reject called `PATCH /api/buyer-requests/:id`, which did not exist → rebuilt as `/api/orders`, `/api/quotes` with full lifecycles.
- Buyers decreased stock by calling a **farmer-only** route (always 403) → stock is now reserved atomically on the server; overselling is impossible (tested with parallel orders), and restored exactly once on cancellation.
- Direct orders never appeared for the farmer → new **Orders & Requests** tab (confirm / reject / deliver); accepted negotiations create a real order.
- Cart, wishlist, negotiations, bulk quotes, scheduled purchases, "completed" flags and ratings lived only in `localStorage` → all server-side now.
- Mixed demo/seed data inside real listings, duplicate model files (`AgroConnect.js`, `Produce.js`, `MarketplaceModels.js` all defining `Produce`/`Order`/`Review`) → one clean model per collection.
- Distance filter used fake numbers → replaced with real "My district / My state" filtering.
- Pincode was saved from the wrong field; `CANCELLED` was referenced but not an allowed status; min/max order limits were never enforced.

**Security**
- Identity was a client-supplied `x-user-id` header (anyone could impersonate anyone). Now signed login tokens; the server derives the user and role from the token only.
- Passwords were stored in plain text → scrypt hashes. Login/OTP rate limiting; OTPs are hashed, expire, are single-use.
- `express.static('..')` exposed backend source files and KYC PDFs were public → only `frontend/` is served; KYC PDFs are private (owner/admin, via 2-minute signed link); uploads are verified by real file signature.
- No output escaping (stored XSS) → everything rendered is escaped, and a Content-Security-Policy forbids inline scripts.

**New / completed features**: real ratings & reviews for both sides (only after delivery, once per deal, averages recomputed), farmer/buyer public profile modal, multiple product photos, KYC rejection reason + re-upload history, admin overview stats, close/cancel/re-open demands, withdraw offers, order timelines, reorder, CSV export, live landing page.

**Behaviour you may want to change**: trading (ordering, quoting, publishing demands, applying to demands) requires an **approved** account and buyers only see approved farmers' produce. Set `ENFORCE_APPROVAL_FOR_TRADING=false` in `.env` to disable during demos. Landing-page claims about "escrow" were removed because no escrow exists.

## 5. Tests
`npm test` (in `backend/`) runs 20 end-to-end groups against the real Express app and real Mongoose using an in-memory driver, so no MongoDB is needed: registration/OTP, auth spoofing, KYC privacy, approvals, uploads, marketplace filters, concurrent orders, order lifecycle, quotes, cart/checkout, applications, reviews/ratings, profile/password reset, static-file exposure.
