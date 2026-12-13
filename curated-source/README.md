# Curated Art (curated-art.shop)

A full-stack, multi-vendor luxury marketplace for original art, collectible design and objects. It offers escrow-protected acquisitions, vendor onboarding, and a full admin control panel.

- **Frontend:** React 19 + TypeScript + Tailwind CSS v4, built by Vite into `./dist`
- **Backend:** Node.js / Express 5 REST API with role-based access control
- **Database:** SQLite through Drizzle ORM (versioned SQL migrations in `server/db/migrations`)
- **Media:** uploads are processed with `sharp`. Each upload gets a web-optimised master image (≤2400px) and an automatically generated thumbnail (≤720px).

## Saved versions

| Name | Where | What it contains |
|---|---|---|
| **Marketplace Base 1** | branch `marketplace-base-1` on GitHub (devsatya47/openzeppelin-contracts), made 13 Dec 2026 | The complete marketplace up to "Showcase mode": catalogue, galleries, escrow, Stripe Connect payments and payouts, admin and Go-live tools, forgot password. Kept unchanged as the starting point for new projects. |
| **Marketplace Base 2 (with tours and events)** | branch `marketplace-base-2-with-tours-and-events`, made 13 Dec 2026 | Base 1 plus the 15% + 4.5% fees, the Tour Organiser Agreement, Painting Tours (15% booking fee, pop-up, marketing page) and the worldwide Events calendar. No video courses. |

## Quick start

```bash
npm install
cp .env.example .env      # edit JWT_SECRET etc.
npm run seed              # builds the database and renders demo artwork (~30s)
npm run dev               # API on :4000, web on :5173 (proxied)
```

Open http://localhost:5173. The login page has one-click buttons for each demo role.

### Demo accounts (created by `npm run seed`)

| Role        | Email                               | Password         |
|-------------|-------------------------------------|------------------|
| Super-Admin | `admin@curated-source.com`          | `Admin#2026`     |
| Sub-Admin   | `moderator@curated-source.com`      | `Moderator#2026` |
| Seller      | `lumiere@curated-source.com`        | `Seller#2026` (Atelier Lumière) |
| Seller      | `noir@curated-source.com`           | `Seller#2026` (Noir Gallery) |
| Seller      | `formvoid@curated-source.com`       | `Seller#2026` (Form & Void Studio) |
| Seller      | `pending.seller@curated-source.com` | `Seller#2026` (Maison Verre, awaiting approval) |
| Buyer       | `buyer@curated-source.com`          | `Buyer#2026`     |
| Buyer       | `collector@curated-source.com`      | `Buyer#2026`     |

The seed contains:
- 5 root categories and 11 subcategories, plus 1 pending user-suggested subcategory
- 3 approved galleries and 1 pending gallery
- 18 listings. Their high-resolution images are generated procedurally in varied aspect ratios, so the demo needs no external image hosting.
- Orders at every escrow stage, including an open dispute, plus reviews, Q&A threads and payouts

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | API (tsx watch) and Vite dev server together |
| `npm run build` | `vite build` → `./dist`, plus the API bundle → `./build/server.js` |
| `npm start` | Runs the production server (serves the API, `/uploads` and the SPA from `dist/`) |
| `npm run seed` | **Wipes** and reseeds the database and uploads. Refuses to run in production without `--force`. |
| `npm run db:generate` | Generates a new SQL migration after editing `server/db/schema.ts` |
| `npm run db:migrate` | Applies migrations. The server also applies them on boot. |

Set `AUTO_SEED_DEMO=true` to have the server load the demo data itself on first boot when the database is empty (used by the Render Blueprint).
| `npm test` | API integration tests (`node:test`): full escrow lifecycle and RBAC |
| `npm run typecheck` | TypeScript checks for the client and the server |

## Features

**Catalog & discovery**
- Cinematic hero with an "Enter Gallery" CTA
- Mega-menu and a cascading sidebar for categories (root → subcategory)
- Faceted filters: price range and presets, medium, dimensions (small/medium/large by longest edge), gallery
- Global search with debounced, keyboard-navigable autocomplete across works, artists, galleries and categories
- Featured gallery showcases
- `ArtFrame` presents every aspect ratio and media type (image or video) inside a consistent gallery matte, without cropping

**Listing detail**
- Full-bleed media viewer with thumbnails and a fullscreen lightbox
- Gold price tag, provenance, edition and certificate of authenticity
- Public Q&A with the vendor
- Escrow guarantee badge and the "Acquire Piece" CTA
- Live shipping calculator: domestic or international flat rate, chosen by destination vs. origin country

**Vendor onboarding & listing**
- `/sell` creates the account and the gallery in a single form, then goes straight to the first listing
- Drag-and-drop uploader (images and video), with reorder, choose cover and remove; thumbnails are generated server-side
- Cascading category selection with a **"Suggest a new subcategory"** fallback. The suggestion is created as `pending` for admin review. Until it is approved, the work is still discoverable under the parent category. If the suggestion is rejected, its works move to the parent.
- Flat-rate domestic and international shipping fields
- **Inventory control:** drag works up or down (or use the arrows) to set their order on the public gallery page; hide a work from public view and show it again; permanently delete a work that has never been ordered (works with orders can only be hidden)
- **Price on request:** a work can hide its price. Collectors send an enquiry instead of buying online, and the gallery answers from the **Price enquiries** tab
- **Public gallery page** (`/galleries/:slug`) lists every work on view in the gallery's chosen order. Its banner is either an uploaded cover image or one of the gallery's own works, picked under **Gallery profile**

**Painting tours & events**
- `/tours`: painting tours listed by organisers who accept the Tour Organiser Agreement and are approved per tour (Admin → Tours). The price shown is the organiser's price plus the booking fee; participants book by paying only the fee online and pay the rest at the destination. A floating invitation to the tours appears 30 seconds into a visit.
- `/events`: art fairs, expos, biennales and festivals worldwide. Anyone signed in can submit one; it appears after approval (Admin → Events). Past events drop off automatically.

**Learner's Hub (courses)**
- `/learn`: video courses taught by sellers, created in **Vendor portal → Courses** and approved per course (Admin → Courses). Free preview lessons; enrolled students keep access even if the course is taken off sale.
- Videos upload straight from the teacher's browser to **Bunny Stream** (resumable TUS upload) and play through Bunny's player with signed, expiring links. Settings: `BUNNY_STREAM_LIBRARY_ID`, `BUNNY_STREAM_API_KEY`, `BUNNY_STREAM_TOKEN_KEY` (Token Authentication on in the library's Security tab). Without them, lessons can be built but videos cannot be uploaded.
- Students pay Curated Art via Stripe; the teacher's share (`COURSE_TEACHER_SHARE`, 0.5) is transferred to their Stripe account `COURSE_PAYOUT_DAYS` (14) days after each sale. The Super-Admin can refund a sale until then.

**Escrow, orders & dashboards**
- Escrow state machine (`server/lib/escrow.ts`): `pending → in_escrow → dispatched → delivered → released`, with off-ramps:
  - `cancelled`: unpaid reservations expire automatically after 30 minutes
  - `refunded`: the seller declines, or an admin refunds
  - `disputed`: an admin resolves it by releasing or refunding
- Every transition is validated for actor and source state, runs in a single transaction, and writes an order event. Money movements (hold, release, commission, refund) are written to the `escrow_transactions` ledger.
- Vendor portal: analytics (gross, net, 12-month chart, conversion), inventory management, orders needing dispatch, Q&A inbox, balance and payout withdrawal requests, gallery profile
- Admin control panel:
  - Vendor approvals and featuring
  - Taxonomy moderation of user-suggested categories
  - Dispute resolution
  - All orders
  - Payout processing (super-admin only)
  - User role and suspension management (super-admin only)
  - Paginated audit log and escrow ledger

## Brand, company details and policies

- **Brand and company details** live in `client/src/lib/site.ts`. Curated Art is a trading name of FITMORF LTD. UK law requires the company number and registered office to be shown, so fill those placeholders before going live.
- **Policy pages** are in `client/src/pages/legal/docs.tsx`, served at `/legal/terms`, `/legal/seller-agreement`, `/legal/shipping`, `/legal/refunds` and `/legal/privacy`, plus a `/contact` page.
- **Recorded acceptance:** checkout and gallery sign-up require ticking a box. The API rejects orders and applications without it, and records the accepted `POLICIES_VERSION` (`server/lib/legal.ts`) in the audit log. When the policies change materially, bump that version and the "last updated" date in `site.ts`.
- **Fees:** `PLATFORM_COMMISSION` (default 0.15) of the price of each work, plus `PLATFORM_TRANSFER_FEE` (default 0.045) of the total the buyer paid (price + shipping), both deducted from the gallery's payout and shown on every order. Painting tours: the total shown is the organiser's price plus a `TOUR_BOOKING_FEE` (default 0.15 of the organiser's price); participants book by paying only that fee online and pay the organiser's price at the destination; organisers accept the **Tour Organiser Agreement** (`/legal/organiser-agreement`).
- **Price cap (`MAX_PRICE_USD`, default 10000).** No work can be listed above this price. A buyer's purchases from one gallery are also capped at this amount within 90 days, because linked purchases count too. Works already above the cap show "Enquire about this work" instead of "Acquire Piece". US$10,000 keeps every sale below €10,000, the threshold at which UK Art Market Participant anti-money-laundering rules apply. Raise the cap only after registering with HMRC.
- These are carefully drafted templates, not legal advice; have them reviewed by a UK solicitor before taking real payments.

## Account security

- **Account settings** (`/account/settings`): every user can change their name, email and password. Changing the email or password asks for the current password. Admin passwords must be at least 12 characters.
- **Changing a password signs out every other device.** Each session token records the password it was issued under, so older tokens stop working.
- **Brute-force protection:** after `MAX_FAILED_LOGINS` (50) failed sign-ins, the account is locked for `LOGIN_LOCK_HOURS` (48), and even the right password is refused. The sending IP address is blocked for the same period. A Super-Admin can unlock accounts under **Admin → Users**. If the only Super-Admin is locked out, run `npm run unlock-user -- their@email` from Render's **Shell** tab.
- **Forgot password:** the sign-in page links to `/forgot-password`. It emails a one-time link (valid 60 minutes, at most 3 per account per hour); the reply never reveals whether an email has an account. Resetting signs out every other device. Email is sent over SMTP: set `SMTP_HOST`, `SMTP_PORT` (465 or 587), `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`. Until SMTP is set, the link is written to the server log (Render → Logs) instead.
- **Forgotten admin email or password:** in Render's **Shell** tab, run `npm run reset-admin` to list the admin emails, then `npm run reset-admin -- that@email` to print a one-time temporary password. Sign in and change it under Account settings.
- **Demo sign-in buttons** are hidden in production unless `SHOW_DEMO_LOGINS=true`.
- **First thing after deploying a seeded site:** sign in as each staff account and change its email and password. The demo passwords are public.

## Social sign-in (Google, Facebook)

"Continue with Google / Facebook" uses the OAuth authorization-code flow (`server/routes/oauth.ts`).
- **Buttons:** they appear only when a provider's credentials are set.
- **Existing accounts:** an existing account with the same verified email is linked.
- **Admin accounts** are refused and must use email and password.
- **Accounts created this way** can set a password in Account settings.

Callback URLs to register with each provider:
- Google: `https://www.curated-art.shop/api/auth/oauth/google/callback`
- Facebook: `https://www.curated-art.shop/api/auth/oauth/facebook/callback`

Environment: `PUBLIC_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`.

Instagram is not offered: Meta retired Instagram sign-in for personal accounts in December 2024.

## Payments (Stripe)

Curated Art uses Stripe Connect with *separate charges and transfers* (`server/lib/payments.ts`):

1. **Buyer pays** on Stripe's hosted Checkout page (card, Apple Pay, Google Pay, Link). The money is held in the platform's Stripe balance and the order moves to `in_escrow`, confirmed by webhook or when the buyer returns.
2. **Escrow is released:** the gallery's share (price + shipping − commission) is transferred to its Stripe Express account, which pays out to its bank. If the gallery hasn't connected Stripe yet, the transfer is sent as soon as it has.
3. **Declines and refunds** return the full amount to the buyer's card. Cancelling a reservation closes its payment page.

Galleries connect their bank under **Vendor portal → Payouts → Connect bank account with Stripe**. Stripe collects their identity and bank details, so they never reach this server.

Environment variables (set in Render → Environment):
- `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY`: test keys (`sk_test_`/`pk_test_`) first, then live keys
- `STRIPE_WEBHOOK_SECRET`: from the webhook destination `https://www.curated-art.shop/api/stripe/webhook`, listening to `checkout.session.completed` and `checkout.session.async_payment_succeeded`
- `STRIPE_PLATFORM_COUNTRY`: country of the platform's Stripe account (default `GB`)

Test with card `4242 4242 4242 4242`, any future expiry date and any CVC.

## RBAC

Permissions are declared in one matrix (`server/lib/rbac.ts`) and enforced by `requirePermission()` on every route. The client hides UI the same way, but the server is the source of truth.

| | Buyer | Seller | Sub-Admin | Super-Admin |
|---|:-:|:-:|:-:|:-:|
| Buy, ask questions, review | ✓ | ✓ | ✓ | ✓ |
| Open a gallery | ✓ | | | |
| Manage listings, request payouts | | ✓ | | |
| Approve vendors, moderate taxonomy and listings, resolve disputes, read audit | | | ✓ | ✓ |
| Process payouts, manage users and roles | | | | ✓ |

Order actions are also checked against the actor's relationship to the order: buyer, owning seller, or admin.

## Data model

`users`, `galleries` (vendors), `categories` (self-referencing tree with an approval status), `listings`, `listing_media`, `questions`, `orders`, `order_events`, `escrow_transactions`, `disputes`, `reviews`, `payouts`, `audit_logs`. See `server/db/schema.ts`.

## Deployment

### Easiest: Render (one-click Blueprint)

The repository root contains `render.yaml`, which describes the whole setup:
- a web service built from `curated-source/`
- a 1 GB persistent disk for the database and uploads
- a generated `JWT_SECRET`
- `AUTO_SEED_DEMO=true`, so the demo catalogue loads on the very first boot

1. Create an account at https://render.com and sign in with GitHub.
2. **New → Blueprint**, pick this repository, then click **Apply**. Disks need a paid instance (Starter plan).
3. Wait for the first deploy (about 3–5 minutes). The demo catalogue appears about a minute after the service goes live.
4. Open the `…onrender.com` URL Render shows. To use your own domain, go to **Settings → Custom Domains**, add `curated-source.com`, and copy the DNS records Render gives you into your domain registrar.

Data on the disk survives restarts and redeploys. The demo is only loaded while the database is empty.

> **Going live:** sign in as your own Super-Admin and open **Admin → Go live**. **Keep as showcase** leaves the demo galleries visible, marked "Showcase": prices hidden, nothing for sale or enquiry, invented reviews and Q&A hidden, demo logins locked. **Remove demo content** It deletes the demo accounts, galleries, works, orders and their images, suspends demo staff accounts that still use their public password, and keeps your own accounts, real galleries and the categories. Also set `AUTO_SEED_DEMO=false` in Render.

> **Public demo accounts:** while the demo accounts exist, anyone can sign in as Super-Admin with the published credentials (the login page has one-click buttons). That suits a showcase, but before real use set `AUTO_SEED_DEMO=false` and start from a fresh disk. Add your own admin first by registering, then promote that account with a one-off SQL update or a seed of your own.

### Option A: single Node server (VPS, Hostinger VPS, Fly…)

```bash
npm ci && npm run build
NODE_ENV=production JWT_SECRET=<64+ random chars> npm start
```

The server serves the SPA, `/api` and `/uploads` on one port. Put it behind a reverse proxy with TLS. Persist `data/` and `uploads/`.

### Option B: static frontend on shared hosting (Hostinger `public_html`), API elsewhere

1. Deploy the API (option A) on a Node-capable host, e.g. `https://api.curated-source.com`. Set `CORS_ORIGINS=https://curated-source.com`.
2. Build the frontend against it:
   ```bash
   VITE_API_URL=https://api.curated-source.com npm run build:web
   ```
3. Upload the **contents** of `dist/` into `public_html/`. The bundled `.htaccess` rewrites deep links such as `/listing/...` to `index.html` for client-side routing, and sets long-lived caching for hashed assets.

To serve from a sub-folder, build with `VITE_BASE=/subfolder/` and adjust `RewriteBase` in `client/public/.htaccess`.

### Production checklist

- **Payments:** see *Payments (Stripe)* below. Without Stripe keys the checkout runs in demo mode and no money moves.
- Set a strong `JWT_SECRET`. The server refuses to boot in production without one.
- Back up `data/curated-source.db*` and `uploads/`. Uploads can move to object storage by swapping `server/lib/images.ts`.
- SQLite in WAL mode is fine for a single instance. To scale horizontally, move to PostgreSQL by switching the Drizzle dialect.
