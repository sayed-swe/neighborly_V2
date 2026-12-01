# Neighborly (MERN)

This folder is the MERN version of Neighborly. The repository root holds the separate React + Supabase version.

A hyper-local community platform: verified residents see, post and act on what's happening within 1–10 km of home. MERN stack (MongoDB, Express, React via Next.js, Node), designed to run at $0 on free tiers.

> **Status:** Phases 1 and 2 complete, most of Phase 3 built (messages, notifications, emergency alerts). Remaining: realtime sockets, push notifications, PWA offline mode, dark mode, Bangla, deployment. See [../docs/ROADMAP.md](../docs/ROADMAP.md).

## Quick start

Requirements: Node 20+. Run everything from this `mern/` folder.

```bash
cd mern
npm install
cp server/.env.example server/.env      # then set JWT_ACCESS_SECRET (command is in the file)
npm run dev                             # API on :4000, web on :3000
```

Open http://localhost:3000.

- **No database setup needed in development.** If `MONGODB_URI` is empty, the API starts a local MongoDB that saves to `server/.data/`. The first run downloads the MongoDB binary (~80 MB).
- **Emails are printed in the API terminal** when SMTP isn't configured. Copy the confirmation or reset link from there.
- **Create an admin** (admins can't be chosen at sign-up). Run this while `npm run dev` is running:

  ```bash
  MONGODB_URI=mongodb://127.0.0.1:27027/neighborly npm run seed:admin -- --email you@example.com --name "Your Name" --password "a-long-password-1"
  ```

  With Atlas, use your normal `MONGODB_URI` instead.
- **Load demo content** (14 neighbours in Dhanmondi/Gulshan, 39 posts, comments, reactions, shares, reports and an activity log) so the feed and admin console aren't empty. Re-running replaces the demo data and never touches real accounts:

  ```bash
  MONGODB_URI=mongodb://127.0.0.1:27027/neighborly npm run seed:demo
  ```

  Every demo account uses the password `demo-pass-2026`: `rahim@demo.neighborly.test` (resident), `karim@…` (provider), `tanvir@…` (moderator).

| Command | What it does |
|---|---|
| `npm run dev` | API + web with live reload |
| `npm test` | API test suite (62 tests, in-memory MongoDB) |
| `npm run build` | Production build of the web app |
| `npm run seed:admin` | Create or promote an admin |
| `npm run seed:demo` | Load (or reload) demo neighbours, posts and reports |

## Private buildings and resident verification

Besides the open area feed, each apartment building can have a **private space** (announcements, posts, events and a residents list) that only its verified residents can open.

1. **An admin creates the building** (Admin → Buildings) and assigns its **managers**: the owner, a caretaker or an authorised service provider, by their Neighborly account email.
2. **A resident applies** at `/join` ("Join Your Neighborhood"). Signed out, the form also creates their account; signed in, it is just the application. They give their phone, national ID number, unit, address, owner's details, rental dates and, if the building asks for it, a rental agreement or other proof (PDF, JPEG or PNG). Status: **Pending verification**.
3. **The building's managers review it** at `/communities/manage`: view the details, open the proof, then **Approve**, **Reject** (with a reason) or **Request more information**. Applications from sign-ups appear once the email is confirmed.
4. **On approval** the resident gets a unique **resident ID** (`NB-<building code>-<6 characters>`) and access to that building only. Rejected applicants see the reason and can correct their details and apply again.
5. **Access ends** when a manager marks someone as moved out, or automatically on the rental end date.

| Rule | How it is enforced |
|---|---|
| Only verified residents see private content | Every private route checks on the server for a verified, unexpired membership of *that* building (or an assigned manager); otherwise it answers 404, so a guessed or edited ID reveals nothing |
| Managers act only on their own buildings | Every review route checks the application's building against the manager list |
| ID numbers | Encrypted (AES-256-GCM); nobody, managers included, sees more than the last 4 digits; left out of data exports |
| Proof documents | Encrypted in the database, never in the public uploads folder; served only to the applicant, that building's managers and admins, with `no-store`; deleted 30 days after a decision |
| Rental end | Access stops at once on the date; the daily job marks the membership expired and tells the resident |

Set `DATA_ENCRYPTION_KEY` in production (see `server/.env.example`). The test community includes four buildings with managers, verified residents and applications in every state.

## Test community (local)

A ready-made community for exploring and testing every feature: **441 synthetic accounts** across 27 Dhaka neighbourhoods (Dhanmondi, Lalmatia, Mohammadpur, Shyamoli, Mirpur 1/2/10, Pallabi, Uttara 4/7/11, Gulshan 1/2, Banani, Baridhara, Bashundhara, Badda, Rampura, Mohakhali, Tejgaon, Farmgate, Malibagh, Khilgaon, Motijheel, Wari, Lalbagh), with six weeks of activity: posts of every type, comments, replies, reactions, shares, RSVPs, help offers, 70 service providers in every category with reviews and bookings, conversations, notifications, emergency alerts, reports and moderation history.

```bash
# with `npm run dev` running (it starts the local database on port 27027)
MONGODB_URI=mongodb://127.0.0.1:27027/neighborly npm run seed:community            # once; safe to run again
MONGODB_URI=mongodb://127.0.0.1:27027/neighborly npm run seed:community -- --reset # rebuild from scratch
npm run check:community   # 40 end-to-end checks against the running API; cleans up after itself
```

- **It persists.** The data lives in the local database (`server/.data/db`), so restarting the app keeps it. Running the seed again does nothing unless you pass `--reset`.
- **Sign in** with any address ending in `@community.neighborly.test` and the password `demo-pass-2026`. `admin@community.neighborly.test` is the admin; the seed prints a moderator, a provider and a resident for each area when it finishes.
- **Everything is synthetic.** Names are random combinations, avatars and photos are generated patterns, and the emails use a reserved test domain, so nothing can reach a real person. The seed never touches accounts outside that domain.
- Special cases for testing the admin tools are included: suspended spammers with hidden and removed posts, unconfirmed accounts, a locked-out account, and open and handled reports.

## Google sign-in & real emails

Both are configured in `server/.env` (git-ignored). Restart `npm run dev` after editing it. The API terminal prints whether each is working.

**Google sign-in** ([Google Cloud Console](https://console.cloud.google.com/apis/credentials) → your OAuth 2.0 Web client)
- Authorised JavaScript origins: `http://localhost:3000`
- Authorised redirect URIs: `http://localhost:3000/api/auth/google/callback`
- OAuth consent screen in *Testing* mode: add each Google account that will sign in under **Test users**
- Production: add the same two entries with your deployed domain

**Real emails via Gmail**
1. Turn on 2-Step Verification for the Gmail account
2. Create an App Password at https://myaccount.google.com/apppasswords
3. In `server/.env` set `SMTP_USER=<that gmail address>` and `SMTP_PASS=<the 16-character app password>`

## Architecture

```
Browser ──► Next.js (client/) ──/api/* rewrite──► Express API (server/) ──► MongoDB
             pages, UI, proxy.js redirects         auth, RBAC, validation       2dsphere geo indexes
```

- **One origin for the browser.** Next.js forwards `/api/*` to Express. Auth cookies stay first-party (`SameSite=Strict`) and no CORS is needed in production.
- **Modular monolith.** Each feature is a folder in `server/src/modules/` (auth, users, admin, geo, map, audit, posts, uploads, services, messages, notifications, alerts, push) with its own routes, schemas and models.

The full write-up (architecture and data-model diagrams, security summary, test results, known limits) is in [`docs/REPORT.md`](docs/REPORT.md).

```
server/src/
  config/        env (validated with zod), db, permissions (RBAC table)
  middleware/    auth (authenticate, requirePermission), validate, security, error
  modules/       auth/ users/ admin/ geo/ map/ audit/ posts/ uploads/ services/ messages/ notifications/ alerts/ push/
  utils/         mailer, crypto, geo (location privacy), AppError
client/
  app/           (auth)/ login, register, verify… · (app)/ home, feed, post/[id], onboarding, settings, admin/*, soon/[feature]
  components/    ui kit, Modal, AppShell, LocationPicker, map/, landing/, feed/, admin/
  lib/           api client (token refresh), AuthProvider, permissions, schemas
  proxy.js       redirects signed-out visitors away from app pages
```

## Feed & admin console (Phase 2)

- **Feed** (`/feed`): posts from verified neighbours within your radius, newest first, with infinite scroll, type filters (news, help, buy & sell, lost & found, events), search and "your posts".
- **Posts**: text plus up to 4 photos, type and price for items for sale; edit, delete, copy link, report.
- **Reactions**: Like plus Love / Haha / Wow / Sad (hover, long-press or keyboard-focus the Like button).
- **Comments**: replies one level deep, comment likes, delete (by the author, the post owner or a moderator), report.
- **Share**: share now, share with a message, or copy the link; sharing a share points to the original.
- **Admin console** (`/admin`): overview with 14-day charts, members, posts (hide / remove / restore), comments, a report queue (dismiss or remove; every report about the same item closes together) and the full activity log. Moderators see everything except the overview and the activity log.
- **Safety**: photos are re-encoded in the browser and stripped of EXIF/GPS on the server; suspended members' posts disappear from feeds; per-action rate limits; ownership checks on every edit/delete.

## Community features

| Page | What people can do |
|---|---|
| **Buy & sell** (`/marketplace`) | List items for sale, wanted, exchange or free, with price, condition and photos; mark reserved / sold; message the seller |
| **Lost & found** (`/lost-found`) | Report lost or found items with place and date; mark reunited; “I’ve seen it” / “It’s mine” messages the poster |
| **Events** (`/events`) | Create events with time, place and an optional capacity; RSVP going / interested (capacity enforced); see who’s coming |
| **Services** (`/services`) | Directory of providers near you with star reviews and an admin-verified badge; request a service and track it (pending → accepted → done); help requests with “I can help” offers |
| **Map** (`/map`) | Everything nearby on OpenStreetMap, filterable by type, with a nearest-first list. Pins are approximate areas only |
| **Messages** (`/messages`) | Private 1-to-1 chat with unread badges (refreshes every few seconds) |
| **Alerts** (`/alerts`) | Moderators send emergency alerts to everyone whose home is within a chosen radius; a banner appears across the app; all notifications in one list |
| **Profiles** (`/u/:id`) | Public profile with posts, services and about; never shows email or exact location |

The notification bell covers reactions, comments, replies, shares, RSVPs, help offers, reviews, service requests and alerts.

## Security (Phase 1)

| Area | What's implemented |
|---|---|
| Passwords | bcrypt (cost 12); minimum 10 chars with letters + numbers; strength meter |
| Breached passwords | Sign-up, reset and change reject passwords found in public breaches via the [Have I Been Pwned](https://haveibeenpwned.com/API/v3#PwnedPasswords) range API. Only a 5-character SHA-1 prefix leaves the server; if the service is down the check is skipped. `PWNED_PASSWORD_CHECK=false` turns it off |
| New-device alerts | Signing in from a browser not used in the last 30 days emails the owner the device, IP and time, with a link to sign that device out |
| Download my data | Settings → Account exports everything the account created as one JSON file (5 per hour, logged in security activity); secrets, the exact home point and other people's messages are left out |
| Sessions | 15-min JWT access token kept **in memory only**. 30-day refresh token in an **httpOnly, SameSite=Strict** cookie scoped to `/api/auth`, stored **hashed** |
| Token theft | Refresh tokens **rotate** on every use. Replaying an old one revokes that device's whole session family. Concurrent tabs are handled safely |
| Instant revocation | `tokenVersion` on the user: suspension, role change, password change and "sign out everywhere" invalidate access tokens immediately |
| Brute force | Per-IP rate limits on auth routes; per-inbox limits on email-sending routes; 15-min account lockout after 5 failures |
| Enumeration | Register, forgot-password and resend give identical responses whether or not the email exists; login does constant-time work for unknown emails |
| Email tokens | 256-bit random, stored as SHA-256, single-use, expiring (24 h verify / 1 h reset) |
| Authorization | Central permission table; moderator/admin can't be self-selected; admins can't demote themselves or remove the last admin; ownership checks on sessions |
| Input | Strict zod schemas (unknown fields rejected), `$`/dotted keys rejected anywhere, 20 KB body limit, escaped regex search |
| CSRF | SameSite=Strict cookies + Origin allow-list on cookie-authenticated endpoints |
| Headers | Helmet on the API; CSP (production), X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS on the web app |
| Privacy | Exact home is `select: false` and stripped from every response; others see a deterministic ~500 m grid cell; geocoding goes through the server, so user IPs aren't sent to third parties |
| Audit | Security events (logins, failures, lockouts, password changes, role changes…) logged for 90 days and shown to the user |
| Open redirect | `?next=` only accepts same-site relative paths |

## Weekly demo script (Phase 1)

1. Landing page: scroll through, drag the radius demo, resize to mobile.
2. Register as a provider → show the confirmation email in the API terminal → open the link → auto sign-in.
3. Onboarding: search an area or tap the map → set radius → land on Home.
4. Home: change the radius live; open a "Soon" feature.
5. Settings → Security: change password, show the device list and activity log, revoke a device.
6. Sign in as admin → Members: promote the provider to Moderator, suspend a user (their session dies instantly).
7. Show security: wrong password 5× → lockout; `npm test` → all green.

## Deployment (Phase 3)

MongoDB Atlas M0 · Vercel for both apps · Cloudinary for photos · Brevo/Resend SMTP. All free tiers.

| Vercel project | Folder (Root Directory) | URL |
|---|---|---|
| `neighborlybd-api` | `mern/server` (runs `api/index.js` as a serverless function) | https://neighborlybd-api.vercel.app |
| `neighborlybd` | `mern/client` (`API_URL` = the API URL) | https://neighborlybd.vercel.app |

Deploy by hand from each folder with `npx vercel deploy --prod`, API first. For deploys on every push, set each project's Root Directory to the folder above in Vercel.

### Push notifications

Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` on the API (`npx web-push generate-vapid-keys` makes a pair). Members then turn push on per device under Settings → Notifications. Emergency alerts are pushed to everyone in range; comments, replies, RSVPs and reviews follow. Without keys, push is off and in-app notifications keep working.

### Event reminders

Everyone who RSVP'd "going" or "interested" gets a notification (and a push, if on) when an event starts within 24 hours, once per event. A local or Render server checks every hour by itself. On Vercel, `vercel.json` schedules `/api/jobs/event-reminders` daily at 12:00 UTC (18:00 in Dhaka); set `CRON_SECRET` on the API project so only Vercel Cron can call it. Without the secret the endpoint returns 404.

### Photo storage

Photos are stripped of EXIF/GPS data and then saved by `server/src/modules/uploads/storage.js`:

- **Cloudinary** (free tier) when `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` are set. Use this in production: Render's disk is wiped on every deploy, so photos saved there disappear. Uploads are signed on the server, so the API secret never reaches the browser.
- **Local disk** (`server/uploads/`) otherwise, for development and tests.

Posts only accept photo URLs this server issued: `/api/uploads/…` or files in your own Cloudinary cloud and folder.

Moving to Cloudinary after photos were already uploaded locally:

```bash
cd server
npm run migrate:uploads -- --dry-run   # shows how many photos would move
npm run migrate:uploads                # uploads them and updates the posts
```
