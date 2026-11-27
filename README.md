# DisasterOps (Pune Division)

DisasterOps is a disaster risk monitoring, incident reporting, alerting, and relief operations coordination platform for **Pune Division, Maharashtra** (5 districts, 58 talukas), built with **Next.js 14 (App Router)**, **Python FastAPI**, and **Supabase (Auth + PostgreSQL + RLS + Realtime + Storage)**.

---

## Repository Structure

```text
Disaster/
├── web/                        # Next.js 14 frontend (deployed to Vercel)
│   ├── app/                    # App Router pages & same-origin API routes
│   ├── components/             # Shared UI, Leaflet map, alerts, notifications, forms
│   ├── hooks/                  # Live Realtime + polling notification hooks
│   ├── lib/                    # Auth, RBAC, Zod validation, i18n-alerts, API helpers
│   ├── public/geo/             # Pune Division district GeoJSON boundaries
│   ├── middleware.ts           # Server-side session, MFA cookie & RBAC checks
│   ├── package.json            # Node 26.x engines + dependencies
│   └── .env.example            # Frontend env var template (no service keys)
├── api/                        # Python FastAPI service (deployed to Render)
│   ├── main.py                 # Auth/OTP service, CORS, healthcheck, internal endpoints
│   ├── sms.py                  # Fast2SMS bulkV2 client & Indian mobile normalization
│   ├── alerts/                 # Alert outbox consumer, Marathi/English templates, simulation
│   ├── ingest.py               # Open-Meteo weather ingestion
│   ├── prediction/             # 6-hazard pure rule-based risk engine
│   ├── scripts/                # History backfill, backtest & demo seed CLIs
│   ├── requirements.txt        # Pinned Python dependencies
│   ├── runtime.txt             # Python 3.11 runtime pin
│   └── .env.example            # Backend env var template
├── supabase/
│   ├── migrations/             # Sequential SQL migrations (001 through 008_alerts.sql)
│   └── seed/                   # Marathi geography seed + demo shelters, stock & teams
├── .github/workflows/
│   ├── ci.yml                  # Web lint, typecheck & build on PR / push to main
│   └── ingest.yml              # 3-hourly scheduled weather & prediction trigger
├── tests/                      # Python & Node verification suites
├── render.yaml                 # Render Blueprint for disasterops-api
└── .gitignore
```

---

## Local Development Setup

### 1. Supabase Database Migrations
Run the SQL files in order inside the **Supabase Dashboard → SQL Editor**:
1. `supabase/migrations/001_auth.sql`
2. `supabase/migrations/002_core.sql`
3. `supabase/migrations/003_seed_talukas.sql`
4. `supabase/migrations/004_weather.sql`
5. `supabase/migrations/005_predictions.sql`
6. `supabase/migrations/006_history_helpers.sql`
7. `supabase/migrations/007_resources.sql`
8. `supabase/migrations/008_alerts.sql`
9. `supabase/seed/marathi_names.sql` *(proofread by a Marathi speaker before production use)*
10. *(Optional demo data)* `supabase/seed/demo_resources.sql`

### 2. Backend (`api/`)
```bash
cd api
python -m pip install -r requirements.txt
cp .env.example .env   # fill in SUPABASE_URL, SUPABASE_SERVICE_KEY, MFA_SECRET, etc.
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
Health check: `GET http://localhost:8000/health` → `{"status":"ok"}`.

For local development without Fast2SMS credits, keep `OTP_SMS_PROVIDER=demo` and `ALERT_SMS_PROVIDER=demo` with `ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`.

### 3. Frontend (`web/`)
```bash
cd web
npm install
cp .env.example .env.local   # fill in NEXT_PUBLIC_SUPABASE_URL, ANON_KEY, NEXT_PUBLIC_API_URL, MFA_SECRET
npm run dev
```
Open `http://localhost:3000`.

---

## SMS Configuration (Demo vs Real Fast2SMS Mode)

`FAST2SMS_API_KEY` must live **ONLY on Render** (and your local `api/.env`), never in Vercel or `web/`.

- **Demo mode (default, zero SMS cost)**:
  - `OTP_SMS_PROVIDER=demo`
  - `ALERT_SMS_PROVIDER=demo`
  - No Fast2SMS requests are made; `send_otp_sms` / `send_alert_sms` return `"demo"`. `/otp/send` returns `demo_code` so the `/verify` page displays it in an amber demo box. Critical alert SMS rows are recorded in `notifications` as `skipped` with `skip_reason='demo'`.
- **Real SMS mode (Fast2SMS Quick route `"q"`)**:
  - Set `FAST2SMS_API_KEY=<your-fast2sms-key>` on Render.
  - Set `OTP_SMS_PROVIDER=fast2sms` and/or `ALERT_SMS_PROVIDER=fast2sms`.
  - If either flag is `fast2sms` and `FAST2SMS_API_KEY` is missing, the API fails at startup with a clear error.
  - In `fast2sms` mode, OTP codes are **never** returned in API responses or written to logs.
  - **Unicode / Marathi auto-detection:** Per `docs.fast2sms.com`, Fast2SMS `bulkV2` Quick SMS (`route="q"`) automatically detects English vs. Unicode (Marathi/Devanagari) from the UTF-8 `message` payload — no extra `language` or `unicode` parameter is needed.
- **Marathi 70 UTF-16 Code Unit Rule**:
  - Critical alert SMS defaults to Marathi (`preferred_language = 'mr'`, English fallback `<= 160` GSM chars for `'en'`).
  - Every Marathi SMS is strictly capped at **70 UTF-16 code units** (`sms_units(text) <= 70`) via automatic template fallback (`mr_full` → `mr_short` → `mr_min` → dropped level) so each recipient alert costs **1 Unicode SMS segment** across all 58 Pune Division talukas.
- **Allowlist safety (`SMS_ALLOWLIST`)**:
  - Set `SMS_ALLOWLIST=9876543210,9876543211` (comma-separated 10-digit Indian numbers) during testing/demos so real SMS is sent **only** to those numbers and all other numbers are silently skipped (`skip_reason='not allowlisted'`).
  - Leave `SMS_ALLOWLIST=` empty in production to deliver to all eligible recipients.

---

## Demo Checklist (College Project Submission)

1. Run `supabase/migrations/008_alerts.sql`, `supabase/seed/marathi_names.sql`, and `supabase/migrations/009_public_views.sql` in the Supabase SQL Editor (and review/proofread `marathi_names.sql` with a Marathi speaker).
2. Verify `/public` loads without logging in, defaults to Marathi (`?lang=mr`), switches cleanly to English (`?lang=en`), and keeps links working cleanly without cookies or `localStorage`.
3. Create **3–5 consenting test users** registered in different talukas (e.g., Karvir, Mulshi, Baramati, Satara, Pandharpur) via `/register` (selecting their home taluka, preferred language, and valid `+91` Indian mobile numbers).
4. Keep `OTP_SMS_PROVIDER=demo` and `ALERT_SMS_PROVIDER=demo` during development and rehearsal.
5. Before the live demo, set `FAST2SMS_API_KEY` on Render, top up Fast2SMS balance, set `SMS_ALLOWLIST` strictly to your team's 10-digit test numbers, and switch `OTP_SMS_PROVIDER=fast2sms` and `ALERT_SMS_PROVIDER=fast2sms`.
6. Use `/admin` (or `/dashboard/admin`) → **Simulate critical flood** to demonstrate live prediction escalation, Critical banner, Realtime bell count update, and SMS delivery; click **Clear simulation** afterwards to leave zero fake rows behind.
7. Switch `OTP_SMS_PROVIDER=demo` and `ALERT_SMS_PROVIDER=demo` back after the demo to avoid unintended SMS spend.

---

## Public Citizen Portal (`/public`)

The unauthenticated citizen portal exposes strictly safe, read-only database views (`supabase/migrations/009_public_views.sql`) queried via the `anon` key with a 60-second Next.js cache (`unstable_cache`):

- **Read-only Views (`GRANT SELECT ... TO anon, authenticated` only)**:
  - `public_risk_latest`: newest hazard prediction per `(taluka, type)`, excluding simulated rows.
  - `public_alerts_active`: sent, non-expired, non-cancelled alerts without internal notes or `created_by`.
  - `public_shelters`: active shelters only; omits `contact_phone` unless `shelters.show_public_contact = true`.
  - `public_incidents_verified`: verified/in-progress non-guest incidents only, with `lat`/`lon` rounded to 2 decimal places (~1.1 km) and no free-text title, description, photo, or reporter info.
  - `public_weather_latest`: per-taluka weather & 24–72h rainfall forecast.
  - `public_status`: last prediction and weather ingestion timestamps.
- **Guest SOS (`/public/sos` → `POST /api/public/sos` → FastAPI `/internal/public/sos`)**:
  - Salted SHA-256 IP-hash rate limiting (`3/hour` and `10/day` per IP hash via `sos_rate_events`, auto-pruned after 7 days), global `100/hour` circuit breaker, silent honeypot field, HTML tag stripping, URL rejection, and optional Cloudflare Turnstile verification (active only when both `TURNSTILE_SECRET_KEY` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` are configured).
  - Guest reports are saved with `is_guest = true`, `reporter_id = NULL`, and `status = 'reported'`; `guest_contact_phone` is visible only to `authority` / `admin` on `/dashboard/incidents/[id]` and never appears on public pages.
- **Shelter Geolocation Privacy (`/public/shelters`)**:
  - "Find nearest shelter" computes Haversine distance strictly inside the visitor's browser; coordinates are never sent to the server, logged, or stored.

### Public Portal Screenshot Checklist
- `/public?lang=mr` & `/public?lang=en` (status strip, division counts, active alert banner)
- `/public/map` (interactive risk circles, district boundaries, shelters toggle, tap detail drawer)
- `/public/risk` & `/public/taluka/[id]` (58-taluka filterable table + 6-hazard & 24–72h weather breakdown)
- `/public/shelters` (nearest shelter sorting + privacy note)
- `/public/sos` (112 warning + guest report confirmation) & `/dashboard/incidents` (`Guest SOS (unverified)` badge)

---

## Production Deployment

### 1. Backend on Render (using `render.yaml`)
1. In **Render Dashboard → Blueprints → New Blueprint Instance**, connect your GitHub repository.
2. Render automatically reads `render.yaml` (`name: disasterops-api`, `runtime: python`, `rootDir: api`, `startCommand: uvicorn main:app --host 0.0.0.0 --port $PORT`, `healthCheckPath: /health`).
3. Set the required environment variables (marked `sync: false` in `render.yaml`):
   - `SUPABASE_URL`: Your Supabase project URL
   - `SUPABASE_SERVICE_KEY`: Your Supabase `service_role` secret key (**backend only**)
   - `MFA_SECRET`: 64-char random hex (`openssl rand -hex 32`) — **must match Vercel**
   - `INGEST_SECRET`: 64-char random hex — **must match GitHub Actions**
   - `ALLOWED_ORIGINS`: Comma-separated Vercel URLs with no trailing slash (e.g. `https://disasterops.vercel.app`)
   - `FAST2SMS_API_KEY`: Fast2SMS API key (**Render only**, required when either provider is `fast2sms`)
   - `OTP_SMS_PROVIDER`: `demo` or `fast2sms` (default `demo`)
   - `ALERT_SMS_PROVIDER`: `demo` or `fast2sms` (default `demo`)
   - `SMS_ALLOWLIST`: Optional comma-separated 10-digit numbers for safe testing

### 2. Frontend on Vercel
1. In **Vercel Dashboard → Add New Project**, import your GitHub repository.
2. Under **Root Directory**, click **Edit** and set it to **`web`**.
3. Configure the **Environment Variables** (never add any `service_role` key or `FAST2SMS_API_KEY` to Vercel):
   - `NEXT_PUBLIC_SUPABASE_URL`: Your Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: Your Supabase public `anon` key
   - `NEXT_PUBLIC_API_URL`: Your Render service URL with no trailing slash (e.g. `https://disasterops-api.onrender.com`)
   - `MFA_SECRET`: Exact same 64-char hex value configured on Render
   - `SOS_IP_SALT`: Random 64-char hex salt for SHA-256 IP hashing in `/api/public/sos`
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`: *(Optional)* Cloudflare Turnstile site key
   - `TURNSTILE_SECRET_KEY`: *(Optional)* Cloudflare Turnstile secret key (must be paired with site key)
4. Deploy. Once Vercel assigns your production domain, add it to `ALLOWED_ORIGINS` in Render and redeploy Render if needed.

### 3. GitHub Actions Scheduler & CI
- **Web CI (`.github/workflows/ci.yml`)**: Automatically runs `npm ci`, `npm run lint`, `npx tsc --noEmit`, and `npm run build` in `web/` on every pull request and push to `main`.
- **Weather Ingestion (`.github/workflows/ingest.yml`)**: Runs every 3 hours (`0 */3 * * *`) and on manual `workflow_dispatch`.
  - In **GitHub Repo → Settings → Secrets and variables → Actions → New repository secret**, add:
    - `API_URL`: Your Render URL (e.g. `https://disasterops-api.onrender.com`)
    - `INGEST_SECRET`: Exact same secret configured on Render

---

## GitHub Branch Protection (`main`)
To protect `main` after the initial push:
1. Open **GitHub Repo → Settings → Branches → Add branch protection rule**.
2. Set **Branch name pattern** to `main`.
3. Enable **Require a pull request before merging**.
4. Enable **Require status checks to pass before merging** and select `build-web` (from `Web CI`).
5. Save changes and use feature branches (`git checkout -b feat/...`) for subsequent changes.

---

## Staff Roles, Scoped Permissions & Task Workflow (`010` & `011`)

### Migration Order
Run in the Supabase SQL Editor in strict sequence:
1. `supabase/migrations/010a_role_enum.sql` *(adds `officer`, `shelter_manager`, `rescue_manager` to `user_role`)*
2. `supabase/migrations/010_roles_permissions.sql` *(seeds `role_permissions`, creates `staff_scopes`, adds `is_active` / suspension fields, updates RLS + `has_permission()` / `in_scope_*()` helpers)*
3. `supabase/migrations/011_tasks.sql` *(creates `tasks`, `task_events`, and workflow-enforced SQL RPCs)*

### Permission Matrix Summary
| Role | Scope | Permissions |
| --- | --- | --- |
| `admin` | Global | All 20 permissions (including `predictions.run`, `audit.view`, audited phone reveal, granting `admin`) |
| `authority` | District(s) | All except `predictions.run` & `audit.view`; manages `officer`, `shelter_manager`, `rescue_manager`, `volunteer`, `citizen` in own district |
| `officer` | District(s) | `incidents.view_all`, `incidents.verify`, `tasks.create`, `tasks.assign`, `tasks.view_all`, `resources.request`, `teams.assign` (+ read-only `/dashboard/users` in scope) |
| `shelter_manager` | Shelter(s) / District | `shelters.manage`, `shelters.update_occupancy`, `resources.request`, `tasks.update_own`, `tasks.create` (`shelter_ops` & `supply_delivery` only) |
| `rescue_manager` | Team(s) / District | `teams.manage`, `teams.assign`, `resources.request`, `tasks.update_own`, `tasks.create` (`rescue` & `medical` only) |
| `volunteer` | Assigned tasks / team | `tasks.update_own` (`/dashboard/my-tasks`) |
| `citizen` | Personal reports | Incident reporting, personal notifications, division monitoring |

### Verification & Testing Guide
- **Backend RBAC, Matrix Parity, Privilege Escalation & Task Workflow Tests**:
  ```powershell
  pytest -v tests/test_rbac_phase_a.py tests/test_roles_tasks.py tests/test_public_portal.py tests/test_predictions.py
  ```
- **Frontend Lint, Typecheck & Build**:
  ```powershell
  cd web; npm run lint; npx tsc --noEmit; npm run build
  ```
- **Manual End-to-End Role Setup**:
  1. Register normal accounts via `/register` for test users (`officer`, `shelter_manager`, `rescue_manager`, `volunteer`).
  2. Sign in as `admin`, open `/dashboard/users`, promote each user (with a reason) and assign their district/shelter/team scope rows.
  3. Walk through `/dashboard` (Officer verification queue) → `/dashboard/tasks/new` → `/dashboard/rescue-ops` → `/dashboard/my-tasks` → `/dashboard/shelter-ops` → `/dashboard/authority`.
