# DisasterOps (Pune Division)

DisasterOps is a disaster risk monitoring, incident reporting, and relief operations coordination platform for **Pune Division, Maharashtra** (5 districts, 58 talukas), built with **Next.js 14 (App Router)**, **Python FastAPI**, and **Supabase (Auth + PostgreSQL + RLS + Storage)**.

---

## Repository Structure

```text
Disaster/
├── web/                        # Next.js 14 frontend (deployed to Vercel)
│   ├── app/                    # App Router pages & same-origin API routes
│   ├── components/             # Shared UI, Leaflet map, charts, forms
│   ├── lib/                    # Auth, RBAC, validation, API helpers
│   ├── public/geo/             # Pune Division district GeoJSON boundaries
│   ├── middleware.ts           # Server-side session, MFA cookie & RBAC checks
│   ├── package.json            # Node 20 LTS engines + dependencies
│   └── .env.example            # Frontend env var template (no service keys)
├── api/                        # Python FastAPI service (deployed to Render)
│   ├── main.py                 # Auth/OTP service, CORS, healthcheck, internal endpoints
│   ├── ingest.py               # Open-Meteo & USGS earthquake ingestion
│   ├── prediction/             # 6-hazard pure rule-based risk engine
│   ├── scripts/                # History backfill, backtest & demo seed CLIs
│   ├── requirements.txt        # Pinned Python dependencies
│   ├── runtime.txt             # Python 3.11 runtime pin
│   └── .env.example            # Backend env var template
├── supabase/
│   ├── migrations/             # Sequential SQL migrations (001 through 007)
│   └── seed/                   # Demo shelters, stock & teams seed script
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
8. *(Optional demo data)* `supabase/seed/demo_resources.sql`

### 2. Backend (`api/`)
```bash
cd api
python -m pip install -r requirements.txt
cp .env.example .env   # fill in SUPABASE_URL, SUPABASE_SERVICE_KEY, MFA_SECRET, etc.
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```
Health check: `GET http://localhost:8000/health` → `{"status":"ok"}`.

For local development without Twilio credentials, set `DEMO_MODE=true` and `ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`.

### 3. Frontend (`web/`)
```bash
cd web
npm install
cp .env.example .env.local   # fill in NEXT_PUBLIC_SUPABASE_URL, ANON_KEY, NEXT_PUBLIC_API_URL, MFA_SECRET
npm run dev
```
Open `http://localhost:3000`.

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
   - `DEMO_MODE`: `true` (logs OTP in server logs without SMS) or `false` (sends SMS via Twilio)
   - `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`: Required only when `DEMO_MODE=false`

### 2. Frontend on Vercel
1. In **Vercel Dashboard → Add New Project**, import your GitHub repository.
2. Under **Root Directory**, click **Edit** and set it to **`web`**.
3. Configure the **Environment Variables** (never add any `service_role` key to Vercel):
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
