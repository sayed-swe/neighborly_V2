# Neighborly: final report

Neighborly is a neighbourhood app for Bangladesh. Verified residents see local news, help requests, a marketplace, lost and found, events, trusted service providers and emergency alerts within 1–10 km of home, without anyone's exact address being revealed.

This report covers the MERN build in `mern/`: what was delivered against the 3-phase plan in [`docs/ROADMAP.md`](../../docs/ROADMAP.md), the architecture, the data model, security, testing and deployment.

Live: web <https://neighborlybd.vercel.app> · API <https://neighborlybd-api.vercel.app/api/health>

---

## 1. Delivered against the plan

| Phase | Planned | Delivered |
|---|---|---|
| **1. Foundation** | Landing, auth, RBAC, security, location, home | All of it: sign-up as resident or provider, email verification, password reset, Google sign-in, per-device sessions, RBAC with an admin console, map-based onboarding with location privacy, home dashboard |
| **2. Community** | Geo feed, six content types, services and reviews, comments, reactions, photos, search, reports | All of it: feed within your radius with search and filters, news, help requests, buy & sell, lost & found and events with their own fields, services directory with reviews, comments and reactions, metadata-stripped photo uploads (Cloudinary or disk), reports, public profiles, **profile photos** |
| **3. Real-time, safety, launch** | Chat, notifications, emergency alerts, moderation, PWA, dark mode, Bangla, accessibility, deploy, CI, seed data, report | Chat with **read receipts** and a **typing indicator**, in-app notifications, emergency alerts to everyone in range with **Web Push**, moderation queue and audit trail, profanity filter (English and Bangla), admin charts, installable PWA with an **offline feed**, **dark mode**, **Bangla language option**, **WCAG AA pass**, **clustered map**, **download my data**, Vercel deploy, GitHub Actions CI, demo seed script, this report |

### Where the build differs from the plan

- **Real-time uses short polling, not Socket.IO.** Both apps run on Vercel serverless functions, which cannot hold socket connections open. Chat refreshes every 4 seconds while a conversation is open, and typing and read state are stored on the conversation. Emergency alerts also go out instantly as Web Push, so they don't depend on the app being open.
- **The API is on Vercel, not Render.** That puts both projects on one platform. Photos go to Cloudinary because serverless disks don't persist.
- **Bangla covers the most-used screens.** Navigation, top bar, menus, notifications, the feed, post cards and all of Settings are translated. Other pages fall back to English, string by string; nothing breaks. See [§7](#7-known-limits).

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph Device
    B[Browser / installed PWA]
    SW[Service worker<br/>offline shell, push]
  end
  subgraph Vercel
    W[Next.js 16 web app<br/>neighborlybd]
    A[Express 5 API<br/>neighborlybd-api]
  end
  DB[(MongoDB Atlas<br/>2dsphere indexes)]
  C[(Cloudinary<br/>photos)]
  P[Browser push services<br/>FCM, Mozilla, Apple]
  M[SMTP<br/>verification, alerts]
  N[OpenStreetMap<br/>tiles, Nominatim]

  B -- pages --> W
  B -- "/api/* (same origin)" --> W
  W -- rewrite --> A
  A --> DB
  A -- signed uploads --> C
  A -- VAPID --> P --> SW
  A --> M
  A -- geocoding proxy --> N
  B -- map tiles --> N
```

- **One origin for the browser.** Next.js forwards `/api/*` to Express, so auth cookies stay first-party (`SameSite=Strict`) and the browser never needs CORS.
- **Modular monolith.** Each feature is a folder in `server/src/modules/` with its own routes, validation and models: auth, users, admin, geo, map, audit, posts, uploads, services, messages, notifications, alerts, push.
- **Location privacy by design.** The exact home point is stored but never returned by the API. Everyone else, and every post, uses a deterministic ~500 m grid cell. Distance queries that need precision, such as who receives an emergency alert, run on the server only.

---

## 3. Data model

17 MongoDB collections. The diagram shows the main relationships; full field lists are in each `*.model.js` / `models.js`.

```mermaid
erDiagram
  User ||--o{ Session : "signs in on"
  User ||--o{ AuditEvent : "security log"
  User ||--o{ Post : writes
  User ||--o{ Comment : writes
  User ||--o{ Reaction : gives
  User ||--o{ Report : files
  User ||--o{ Notification : receives
  User ||--o{ PushSubscription : "devices"
  User ||--o{ Service : "offers (provider)"
  User ||--o{ Review : writes
  User ||--o{ ServiceRequest : sends
  User }o--o{ Conversation : "member of (2)"
  Conversation ||--o{ Message : contains
  Post ||--o{ Comment : has
  Post ||--o{ Reaction : has
  Post ||--o{ Rsvp : "event RSVPs"
  Post ||--o{ HelpOffer : "help offers"
  Post ||--o{ Report : "reported in"
  Service ||--o{ Review : has
  Service ||--o{ ServiceRequest : receives
  User ||--o{ Alert : "broadcasts (moderator)"

  User {
    string email UK
    string role "resident|provider|moderator|admin"
    point location_home "exact, never returned"
    point location_approx "~500 m cell"
    int radiusKm "1-10"
    string avatarUrl
  }
  Post {
    string category "general|news|help|sale|lost-found|event"
    point location "author's approx cell"
    object listing_lost_event_help "per-category fields"
    string[] images
  }
  Conversation {
    string key UK "sorted member ids"
    map unread "per member"
    map readAt "per member: read receipts"
    map typingAt "per member: typing indicator"
  }
  Alert {
    string severity "low|medium|high|critical"
    point location
    int radiusKm
    date expiresAt
  }
```

Indexes worth noting: `2dsphere` on user and post locations; a text index for feed search; unique compound indexes enforce one reaction, one RSVP, one review and one report per person per item. TTL indexes expire audit events (90 days) and notifications (60 days).

---

## 4. Security summary

The full table is in the [README](../README.md#security-phase-1). In short:

| Threat | Mitigation |
|---|---|
| Stolen session | 15-minute access token in memory only; refresh token in an httpOnly `SameSite=Strict` cookie, stored hashed, rotated on every use, with reuse detection that revokes the whole device session |
| Password attacks | bcrypt cost 12, breached-password check (Have I Been Pwned, k-anonymity), rate limits, 15-minute lockout after 5 failures, new-device sign-in emails |
| Privilege escalation | One permission table; moderator and admin can't be self-assigned; `tokenVersion` kills access tokens immediately on role change, suspension or password change |
| Injection | Strict zod schemas (unknown fields rejected), `$`/dotted keys rejected anywhere, escaped regex, 20 KB body limit |
| CSRF / clickjacking | `SameSite=Strict` + Origin allow-list; CSP, `X-Frame-Options: DENY`, HSTS |
| Location leaks | Exact home never leaves the server; photos are re-encoded in the browser and stripped of EXIF/GPS again on the server; geocoding is proxied so user IPs don't reach third parties |
| Abuse | Rate limits on posting, comments, uploads, reports and data export; profanity filter for English and Bangla; reports queue with moderator actions and an audit trail |
| Data rights | Download-my-data export (secrets, exact home and other people's messages left out); account deletion with password confirmation |
| Push | Subscriptions accept only `https` endpoints; a browser moves to whoever signs in on it; signing out unsubscribes; dead endpoints are removed |

---

## 5. Testing

**85 automated API tests in 9 files, all passing.** They run against an in-memory MongoDB and execute on every push in GitHub Actions, together with a production build of the web app.

| File | Tests | Covers |
|---|---:|---|
| `auth.test.js` | 19 | Register, verify, login, refresh rotation and reuse detection, lockout, reset, CSRF, NoSQL injection |
| `posts.test.js` | 19 | Feed stays inside the radius and never leaks coordinates, ownership, moderation, search, uploads strip metadata, profile photos |
| `features.test.js` | 13 | Typed posts, RSVPs, services and reviews, messages (privacy, unread, read receipts, typing), alerts and notifications |
| `authorization.test.js` | 8 | RBAC table, admin rules, last-admin protection |
| `accountSecurity.test.js` | 7 | Breached passwords, new-device alerts, data export |
| `google.test.js` | 6 | Google sign-in and account linking |
| `storage.test.js` | 5 | Cloudinary signing and accepted photo URLs |
| `profanity.test.js` | 4 | English and Bangla filtering |
| `push.test.js` | 4 | Push key, alert delivery to devices in range, dead subscriptions, ownership |

**Accessibility.** 13 pages (landing, login, home, feed, map, marketplace, services, lost & found, events, messages, alerts, two Settings tabs) were scanned with axe-core against WCAG 2.0/2.1 A and AA in both light and dark mode. All pass with zero violations.

**Manual checks in a real browser.** Signed in as two demo accounts at once to confirm read receipts and the typing indicator work live; checked dark mode, the Bangla option, map clusters and the mobile layout from screenshots.

---

## 6. Running it

```bash
cd mern
npm install
npm run seed:demo     # demo users, posts, services, conversations, an active alert
npm run dev           # web on :3000, API on :4000
npm test              # 85 API tests
```

Demo accounts use the password `demo-pass-2026`: `tanvir@demo.neighborly.test` (moderator), `karim@demo.neighborly.test` (provider), `rahim@demo.neighborly.test` (resident).

Optional features switch on with environment variables (see `server/.env.example`): SMTP for real emails, Google sign-in, Cloudinary for photos, and VAPID keys for push notifications.

---

## 7. Known limits

- **Real-time is polling.** Messages arrive within about 4 seconds rather than instantly. Moving the API to a host that keeps processes running (e.g. Render or Railway) would allow Socket.IO with no change to the data model.
- **Bangla is partial.** The screens listed in §1 are translated; the remaining pages, server error messages and emails are still English. New strings only need an entry in `client/lib/i18n.bn.js`.
- **Push needs VAPID keys** set on the API project. Without them, Settings → Notifications says push isn't available, and in-app notifications keep working.
- **Automated accessibility checks don't cover everything.** axe-core catches structural and contrast problems; a manual screen-reader pass on a phone is still worth doing.
