# Nine Digits Lead Finder

Internal tool for Nine Digits (9dgits.com): find businesses anywhere by category, collect their public business
contact details, score them as leads and track outreach.

**Stack:** Next.js 16 (App Router, Cache Components) · TypeScript · MongoDB Atlas (official driver) · Auth.js v5 ·
Tailwind CSS 4 · Motion · react-globe.gl · Zod · Vitest.

## Quick start

```bash
npm install
cp .env.example .env.local     # then fill it in (see below)
npm run db:indexes             # create MongoDB indexes
npm run dev                    # http://localhost:3000
```

| Script | What it does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` · `npm run typecheck` · `npm test` | ESLint · tsc · Vitest |
| `npm run db:indexes` | Creates all indexes (idempotent, safe on every deploy) |

## Environment variables

Only `MONGODB_URI`, `AUTH_SECRET`, Google OAuth and `ALLOWED_EMAILS` are needed to use the app. Every data provider
except OpenStreetMap is optional and is hidden in the UI when its key is empty.

### 1. MongoDB Atlas
1. Create a free **M0** cluster at <https://cloud.mongodb.com>.
2. **Database Access** → add a database user with a password (role: *Read and write to any database*).
3. **Network Access** → add your IP. For Vercel, add `0.0.0.0/0` (Vercel has no fixed IPs) and rely on the strong password.
4. **Connect → Drivers** → copy the `mongodb+srv://…` string, put your password in it → `MONGODB_URI`.
5. `MONGODB_DB=ninedigits` (any name works).

### 2. Auth secret
```bash
npx auth secret      # or: openssl rand -base64 32
```
Put the value in `AUTH_SECRET`. (In `npm run dev` a fallback is used if it's empty. Production requires it.)

### 3. Google login
1. <https://console.cloud.google.com> → create or select a project → **APIs & Services → OAuth consent screen**.
   Choose *Internal* if your team uses Google Workspace, otherwise *External* and add the team as test users.
2. **Credentials → Create credentials → OAuth client ID → Web application.**
3. Authorised redirect URIs:
   - `http://localhost:3000/api/auth/callback/google`
   - `https://<your-domain>/api/auth/callback/google`
4. Copy the client ID and secret → `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`.
5. `ALLOWED_EMAILS=you@9dgits.com,teammate@9dgits.com`. Anyone not on this list is refused, and removing an email
   revokes that person's access the next time their session refreshes. An empty list means nobody can sign in.

**Dev login without Google:** set `AUTH_DEV_LOGIN=true` and the login page shows a passwordless form that accepts any
allowlisted email. It only works under `npm run dev` and is ignored in production builds.

### 4. Other values
- `OVERPASS_URLS`: optional comma-separated Overpass endpoints, e.g. a self-hosted server. When empty, the four
  public servers are used in rotation.
- `CONTACT_EMAIL`: a real contact address. It goes into the User-Agent sent to OpenStreetMap's Overpass and Nominatim
  services, as their usage policies require.
- `DEFAULT_COUNTRY_CODE`: ISO code used for phone normalisation when a business has no country (default `LK`).
- `CRON_SECRET`: a long random string (`openssl rand -hex 32`). Vercel sends it as `Authorization: Bearer …` to the
  enrichment cron; without it the cron endpoint refuses to run.

### 5. Optional data providers
Each provider appears as a source toggle in the command bar once its key is set. Keys are only read on the server.

**Geoapify** (OSM-based, free plan 3,000 credits/day, 1 credit per 20 places)
1. Sign up at <https://myprojects.geoapify.com>, create a project, copy the API key into `GEOAPIFY_API_KEY`.
2. It's also used automatically as a fallback when every Overpass server is down.
3. The free plan requires the "Powered by Geoapify" credit, which the app shows whenever Geoapify results are on screen.

**Foursquare** (new Places API, `places-api.foursquare.com`)
1. Create a project at <https://foursquare.com/developers>, generate a **Service Key** and put it in `FOURSQUARE_API_KEY`.
2. Phone, email, website and socials are "Pro" fields and are always requested. Rating, review count and opening
   hours are "Premium" fields that cost more, so they're only requested when **Rich details** is ticked.
3. Check your plan's free allowance at <https://foursquare.com/pricing/> and set `FOURSQUARE_MONTHLY_REQUESTS`.

**Google Places API (New)**
1. In Google Cloud, enable **Places API (New)** with billing on, create an API key, and restrict it to that API.
2. Put it in `GOOGLE_PLACES_API_KEY`.
3. Phone, website and rating put each request on the *Text Search Enterprise* SKU: 1,000 free requests a month, then
   about $35 per 1,000 (check the live pricing page). Each query follows up to 3 pages of 20 (60 results), and every
   page is a request. The command bar shows the worst-case cost, and asks for a second click above 15 requests.
4. `GOOGLE_MONTHLY_REQUESTS` (default 1000) stops calls at the free tier. Raise it if you're happy to pay.

**Usage** is counted per provider per day in `apiUsage` and shown on **Settings**, with the caps above.

## How search works

1. **Place:** autocomplete uses Photon (waits until you stop typing for 400 ms). Pressing Enter on free text geocodes
   with Nominatim (1 request/second) and falls back to Photon. `City, Country` and raw `lat,lon` both work.
2. **Search** (`POST /api/search`) streams NDJSON events. The UI shows partial results as they arrive.
3. **OpenStreetMap / Overpass:** one query per group of 3 categories, `[out:json][timeout:25]`, named places only.
   Radii above 10 km are split into ~20 km tiles. Only one Overpass request runs at a time per server instance.
   429/502/503/504, timeouts and network errors are retried with backoff (1 s, 2 s, 4 s + jitter, honouring
   `Retry-After`), then the next server is tried: overpass-api.de → kumi.systems → private.coffee → mail.ru.
4. **Geoapify / Foursquare / Google** run in parallel with OSM. Foursquare and Google take one text query per
   category ("vegan cafes"); Geoapify uses its documented category codes with a circle filter. Results outside the
   radius are dropped, as are closed places.
5. Results are **merged/de-duplicated** (same normalised name within ~100 m, or the same phone or website within 2 km),
   matched against records **already in the database** by the same rules (so a place saved from OSM last week and
   found on Google today stays one record with both sources), **upserted** into `businesses` (enrichment data is
   kept), **scored**, and cached in `searches` for 7 days. Use **Refresh** to bypass the cache.
6. Without `MONGODB_URI`, search still works: results are scored in memory and nothing is saved.

## How enrichment works

Map data usually has a phone and a website but rarely an email. **Enrich** (per row, in the drawer, or "Enrich 50"
in the results panel) looks up public business contact details:

1. **Queue:** `POST /api/enrich` adds one job per business to `enrichmentJobs` (status `pending → running →
   done/failed`, `attempts`, `lastError`; at most one open job per business).
2. **Work:** the browser keeps calling `POST /api/enrich/run`, which processes a small batch (≤45 s, 5 websites in
   parallel) and returns progress and the updated records. A daily Vercel Cron (`vercel.json`) calls
   `/api/enrich/cron`, which queues up to 25 saved businesses that were never enriched and works the queue.
   Abandoned jobs are picked up again after 2 minutes; a job fails after 3 attempts.
3. **Crawl** (`lib/enrich/crawl.ts`): `robots.txt` first (RFC 9309; disallowed paths are skipped, an unreachable
   robots.txt means no crawl), then the homepage and up to 4 contact/about pages (links found in English and
   common local languages, then `/contact`, `/contact-us`, `/about`, `/about-us`). 1 request/second per domain,
   8 s timeout, 1 MB max, ≤3 redirects. The User-Agent names the crawler and `CONTACT_EMAIL`.
4. **Extract** (`lib/enrich/extract.ts`, cheerio): emails from `mailto:`, visible text, Cloudflare
   `data-cfemail`, and `[at]`/`(dot)` patterns (image names, placeholders and tracking addresses dropped); phones
   from `tel:`, WhatsApp links and visible text (only numbers libphonenumber considers valid, as E.164); Facebook,
   Instagram, LinkedIn, TikTok, YouTube and X profile links; and the website signals used for scoring and pitch
   notes (https, mobile viewport, Facebook Pixel, Google Analytics, GTM, copyright year, title).
5. **Email check:** syntax + DNS MX lookup (`valid_mx`, `no_mx`, `unknown`). No SMTP probing.
6. Results are merged into the record (existing socials are never overwritten) and the lead is **re-scored**.

**Safety:** websites come from third-party data, so the fetcher refuses non-http(s) URLs, non-standard ports,
credentials in URLs and internal hostnames, and checks every resolved IP **at connect time** (private, loopback,
link-local/metadata, CGNAT and other reserved ranges are blocked), including after each redirect.

For businesses without a website, use **Find socials** (a Google search) and **Add a contact you found** in the
drawer to paste an email, phone, social link or website by hand.

## Pipeline, outreach and templates

- **Save to pipeline** from a result row, the drawer, or in bulk from the results panel (selected rows, or up to 200
  shown). A saved lead starts as **New** and is owned by whoever saved it.
- **Outreach buttons** (WhatsApp, email, call) open the app with a message filled from a template and log the contact:
  a **New** lead moves to **Contacted**, and a business that wasn't saved yet is added to the pipeline automatically.
- **Pipeline** (`/pipeline`): a Kanban board (drag-and-drop, also by keyboard) or a sortable table, with search, an owner
  filter, conversion tiles (Contacted, Replied, Won) and a **Follow-ups due** filter (due today or earlier, open leads
  only). Each lead keeps its owner, follow-up date, notes and a history of every change. Moving a lead to Won or Lost
  clears its follow-up.
- **Opt-out / Do not contact**: marking a business opted-out hides its outreach buttons and the API refuses to log any
  further contact (HTTP 409). It can be undone from the lead panel.
- **Templates** (`/templates`): WhatsApp and email messages in a version for businesses with and without a website,
  using `{business}`, `{category}`, `{city}`, `{my_name}` and `{company}`. Four starter templates are created the
  first time the page loads. The live preview uses real businesses from your searches.
- **Export**: results and the pipeline export to XLSX or CSV. Cells are always written as text, never formulas, and
  CSV cells that start with `=`, `+`, `-` or `@` are prefixed with `'` so spreadsheets don't execute them.

## Project structure

```
app/(auth)/login      Sign-in page (Google + optional dev login)
app/(app)/…           Signed-in app: search, pipeline, templates, settings, styleguide
app/api/…             Route Handlers (all external API calls are server-side)
auth.ts               Auth.js config + email allowlist
proxy.ts              Optimistic redirect for signed-out users (Next 16's replacement for middleware)
components/ui         Base components (shadcn-style: cva + tailwind-merge)
components/brand      Logo, lead badges, category icons, backdrops
lib/env.ts            Zod-validated env, read lazily so builds don't need secrets
lib/mongodb.ts        Cached MongoClient (global cache in dev)
lib/db                Typed collections + index definitions
lib/providers         Overpass, Geoapify, Foursquare and Google adapters
lib/search            Search service, merge/dedup, persistence + cache
lib/enrich            Enrichment: safe fetch, robots.txt, extraction, MX check, job queue
lib/scoring           Lead scoring (Hot / Warm / Marketing prospect / Cold)
lib/leads             Pipeline leads, outreach logging, opt-outs
lib/templates         Message templates, placeholders, the four defaults
lib/export            CSV and XLSX export
types/                Zod schemas and TypeScript types
scripts/              db:indexes
```

## Data & compliance notes
- Only **business** contact details are stored, never information about private individuals.
