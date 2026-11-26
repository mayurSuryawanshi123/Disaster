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
- **Real WhatsApp mode (Fast2SMS WhatsApp API, ~₹0.25/message)**:
  - In Fast2SMS **WhatsApp Manager**, link your WhatsApp Business number and get your **Authentication OTP template** (`{{1}}` = 6-digit code) and **Alert template** (`{{1}}` = alert text) approved.
  - Set `FAST2SMS_API_KEY`, `FAST2SMS_WA_PHONE_NUMBER_ID`, `FAST2SMS_WA_OTP_MESSAGE_ID`, and `FAST2SMS_WA_ALERT_MESSAGE_ID` on Render.
  - Set `OTP_SMS_PROVIDER=whatsapp` and/or `ALERT_SMS_PROVIDER=whatsapp`.
  - If required credentials or template IDs are missing, the API fails fast at startup with a clear error.
  - In both `fast2sms` and `whatsapp` modes, OTP codes are **never** returned in API responses or written to logs.
  - **Unicode / Marathi auto-detection:** Per `docs.fast2sms.com`, Fast2SMS `bulkV2` Quick SMS (`route="q"`) automatically detects English vs. Unicode (Marathi/Devanagari) from the UTF-8 `message` payload — no extra `language` or `unicode` parameter is needed.
- **Marathi 70 UTF-16 Code Unit Rule**:
  - Critical alert SMS defaults to Marathi (`preferred_language = 'mr'`, English fallback `<= 160` GSM chars for `'en'`).
  - Every Marathi SMS is strictly capped at **70 UTF-16 code units** (`sms_units(text) <= 70`) via automatic template fallback (`mr_full` → `mr_short` → `mr_min` → dropped level) so each recipient alert costs **1 Unicode SMS segment** across all 58 Pune Division talukas.
- **Allowlist safety (`SMS_ALLOWLIST`)**:
  - Set `SMS_ALLOWLIST=9876543210,9876543211` (comma-separated 10-digit Indian numbers) during testing/demos so real SMS is sent **only** to those numbers and all other numbers are silently skipped (`skip_reason='not allowlisted'`).
  - Leave `SMS_ALLOWLIST=` empty in production to deliver to all eligible recipients.

---

## Demo Checklist (College Project Submission)

1. Run `supabase/migrations/008_alerts.sql` and `supabase/seed/marathi_names.sql` in the Supabase SQL Editor (and review/proofread `marathi_names.sql` with a Marathi speaker).
2. Create **3–5 consenting test users** registered in different talukas (e.g., Karvir, Mulshi, Baramati, Satara, Pandharpur) via `/register` (selecting their home taluka, preferred language, and valid `+91` Indian mobile numbers).
3. Keep `OTP_SMS_PROVIDER=demo` and `ALERT_SMS_PROVIDER=demo` during development and rehearsal.
4. Before the live demo, set `FAST2SMS_API_KEY` on Render, top up Fast2SMS balance, set `SMS_ALLOWLIST` strictly to your team's 10-digit test numbers, and switch `OTP_SMS_PROVIDER=fast2sms` and `ALERT_SMS_PROVIDER=fast2sms`.
5. Use `/admin` (or `/dashboard/admin`) → **Simulate critical flood** to demonstrate live prediction escalation, Critical banner, Realtime bell count update, and SMS delivery; click **Clear simulation** afterwards to leave zero fake rows behind.
6. Switch `OTP_SMS_PROVIDER=demo` and `ALERT_SMS_PROVIDER=demo` back after the demo to avoid unintended SMS spend.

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
