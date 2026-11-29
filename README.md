# IMAT — Infrastructure Maintenance Awareness Team

A campus infrastructure operations platform for the Federal University of Technology, Akure (FUTA). Students and staff report broken infrastructure in public; IMAT tracks every report from submission to verified repair — with photo evidence, a public tracker, and a campus map.

**Live site:** https://imat-futa.vercel.app

## The problem

Campus infrastructure complaints usually end up as scattered messages with no follow-through. Nobody knows whether a report was seen, who is handling it, or whether the fix actually happened.

IMAT treats every report like trackable engineering work:

1. **Report** — anyone files a defect in public, with photos and a map pin (GPS or tap-to-place).
2. **Verify** — officers assess severity, assign it, and track its status.
3. **Route** — the report reaches the right team, including the Works Department.
4. **Resolve** — repairs are proven with before/after photo evidence, published only once the linked defect is resolved.

## What the platform does

### For the public (no sign-in needed)

- **Report a defect** — photos, category, location picker, offline-safe queue for unstable networks, and a tracking ID to follow the report later.
- **Public issue tracker** — every defect with its status, zone, category, and history; filterable, searchable, and shareable by URL.
- **Campus map** — defects pinned on the FUTA campus in 2D (Leaflet + OpenStreetMap) and 3D (MapLibre), with named landmarks, search, and directions via our own map (OSRM), FUTA Navigator, or Google Maps.
- **Evidence gallery** — before/after proof of completed repairs, linked to the defect they prove.
- **Newsroom** — announcements and advocacy updates, with browser push alerts for subscribers.
- **Site-wide search** — defects, news, knowledge base, evidence, and members.
- **Campus analytics** — public defect trends by zone, category, and severity, plus resolution times.
- **Apply to join** — application form with working groups, position preferences, and intake management.

### For members (signed in)

- **Role-based dashboard** — 15 roles, from Owner and Admin down to Member and Applicant, each with its own permissions.
- **Defect lifecycle** — status timeline, assessments, reassignment, duplicate warnings, comments, and follow notifications.
- **Approvals queue** — news, wiki, evidence, and reports go through owner/admin review, with notes on anything returned for changes.
- **Reports** — period reports with per-defect exclusion, drafts, and CSV/PDF export.
- **Wiki** — internal knowledge base with version history and restore.
- **Applications & intake** — review, accept, waitlist, or reject applicants; direct invites; intake cycles.
- **Volunteer hours** — logging, verification, leaderboard, and totals by role and activity.
- **Contact inbox & mail log** — reply to contact messages from the dashboard and retry failed sends.
- **Analytics & SLA** — overdue tracking against severity targets, average resolution time, per-officer workload, and CSV/PDF exports.

## Tech stack

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router) + React 18 + TypeScript |
| Styling | Tailwind CSS + custom design tokens, light/dark/system themes |
| Backend | Supabase (Postgres + Auth + Row Level Security) |
| Email | Resend (`noreply@imat.codeflowx.dev`) |
| Media | Cloudinary (unsigned upload presets) |
| Maps | Leaflet + OpenStreetMap (2D), MapLibre GL (3D), OSRM directions |
| Push | Web Push (VAPID) for newsroom alerts |
| Security | Cloudflare Turnstile, honeypot, server rate limiting, input sanitization |
| Deployment | Vercel (push to `main` deploys) |

## Getting started

Prerequisites: Node.js 18+ and npm.

```bash
git clone https://github.com/Kamarudeen-Balogun/imat-project.git
cd imat-project/imat-web
npm install
cp .env.example .env.local   # fill in your values (see below)
npm run dev
```

The dev server defaults to port 3001 when available (`npm run dev` prints the URL). Other scripts: `npm run build`, `npm run start`, `npm run lint`, `npm run clean`, `npm run build:clean`, `npm run optimize:images`.

## Environment variables

Copy `.env.example` to `.env.local`. Never commit `.env.local`.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (server-only) |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_PHOTOS` | Upload preset for defect/evidence photos |
| `NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_ANNOUNCEMENTS` | Upload preset for announcement images |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push keys |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL (defaults to https://imat-futa.vercel.app) |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | Search Console verification token |
| `GOOGLE_APPS_SCRIPT_APPLY_URL` / `GOOGLE_APPS_SCRIPT_CONTACT_URL` | Google Sheets logging for applications and contact messages |
| `RESEND_API_KEY` / `EMAIL_FROM` | Resend email sending (default sender: `noreply@imat.codeflowx.dev`) |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional Redis resilience for rate limiting |

Application emails (receipt, acceptance with invite link, rejection) are sent via the Resend REST API from `imat-web/src/lib/email.ts`. Supabase email is not used for these flows.

## Database setup

The database is Supabase (Postgres 17). Apply the schema before first use:

```bash
# Full schema (idempotent where possible) — run in the Supabase SQL editor:
supabase_schema.sql

# Incremental changes live in supabase_migrations/ (e.g. role and status updates)
```

The schema covers users and roles (with RLS policies), defects and their history, announcements, evidence, wiki pages and versions, reports, applications, intake cycles, campus zones, volunteer logs, contact messages, email logs, notifications, and push subscriptions.

## Project structure

```text
imat-project/
├── imat-web/                 # Next.js app
│   ├── src/
│   │   ├── app/              # Routes (public pages, dashboard, API routes, sitemap, robots)
│   │   ├── components/       # UI: layout, dashboard, map, directions, content, list
│   │   └── lib/              # Business logic: access, email, SEO, SLA, drafts, directions
│   ├── public/               # Static assets (logo, icons)
│   ├── scripts/              # Dev server, cache cleaning, image optimization
│   ├── .env.example          # Environment variable template
│   ├── history.md            # Implementation timeline
│   └── README.md             # Detailed product + setup documentation
├── supabase_schema.sql       # Full database schema
└── supabase_migrations/      # Incremental schema changes
```

## SEO and discoverability

- Dynamic sitemap (`/sitemap.xml`): all public routes plus published news articles and public defect pages.
- Robots (`/robots.txt`): dashboard, portal landing, auth, and API routes excluded; public analytics allowed.
- Per-page titles, descriptions, canonical URLs, Open Graph and Twitter cards (via `src/lib/seo.ts`).
- Server-generated 1200×630 link preview image at `/og-image.png`.
- Structured data (Organization, WebSite, Article) in the root layout.

## Deployment

Push to `main` deploys to Vercel automatically. There is no preview deployment for this project — pushes go straight to `main` only after the build passes (`tsc`, `lint`, `build`).

Scheduled broadcasts use a GitHub Actions workflow (`.github/workflows/publish-scheduled.yml`) that calls the app's publish endpoint every 15 minutes.

## Documentation

- **Product + setup detail:** [imat-web/README.md](imat-web/README.md)
- **Implementation timeline:** [imat-web/history.md](imat-web/history.md)
- **Database schema and policies:** [supabase_schema.sql](supabase_schema.sql)

## Contact

- **Email:** codeflowx1@gmail.com
- **Issues:** https://github.com/Kamarudeen-Balogun/imat-project/issues

Built by [Balogun Kamarudeen](https://codeflowx.dev) — a FUTA Civil Engineering graduate who wanted infrastructure advocacy to move from noise to measurable action.
