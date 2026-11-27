2# DisasterOps — Repository Architecture, Feature & Quality Audit

**Audit Type:** Read-Only Technical Audit  
**Scope:** Full repository (`web/`, `api/`, `supabase/`, `.github/`, `tests/`, `boundary-data/`)  
**Confidence Key:** `verified` (directly inspected in source/test output), `partially verified` (checked structurally; not executed against live external APIs/DB), `inferred` (deduced from surrounding code without runtime trace).

## Executive Summary
DisasterOps is a disaster risk prediction, alerting, and emergency response platform covering the **5 districts and 58 talukas of Pune Division, Maharashtra**. It combines a **Next.js 14** web application (Vercel), a **FastAPI** backend service (Render), **Supabase** (PostgreSQL + RLS, Auth, Storage, Realtime), and **GitHub Actions** (`0 */3 * * *`) ingesting Open-Meteo weather forecasts and USGS seismic feeds. Six deterministic rule-based hazard scorers feed an `alert_events` outbox supporting bilingual Marathi/English in-app and Fast2SMS alerts, alongside a no-login `/public` citizen portal, scoped 7-role RBAC (`admin`, `authority`, `officer`, `shelter_manager`, `rescue_manager`, `volunteer`, `citizen`), task workflows, and shelter/team operations.

**Key verified strengths:** Strict Supabase service-key isolation (`api/` only), magic-byte image validation, hashed single-use OTPs (`hmac.compare_digest`), salted IP-hash Guest SOS rate limits/circuit breaker, 6 read-only anonymous public views (`009_public_views.sql`), atomic PostgreSQL `SECURITY DEFINER` resource/task RPCs, and 41 passing offline pytest assertions + clean `next build`.  
**Critical blockers before live demo/submission:**
1. **Live OTP sending fails (`api/main.py:251`)**: `send_otp_sms(phone, sms_message, code=code)` passes a stale `code=` kwarg rejected by `api/sms.py:207`, raising `TypeError` and breaking 2FA login (`verified`).
2. **Database migrations `010a`–`011` pending execution**: Live Supabase DB does not yet have `role_permissions`, `staff_scopes`, or `tasks` (`verified` by skipped live test).
3. **Zero live backtest coverage (`backtest_report.md`)**: `weather_daily_history` was unpopulated (`0 / 0` evaluated events) when the backtest report was generated (`verified`).

---

## Table of Contents
1. [Project Overview](#1-project-overview)
2. [Feature Inventory & Gaps](#2-feature-inventory-with-status)
3. [Quality, Security & Reliability Review](#4-quality-security-and-reliability-review)
4. [Gap Analysis & Prioritized Summary](#5-gap-analysis-and-roadmap)
5. [Open Questions & Unverified Items](#open-questions--unverified-items)

---

## 1. Project Overview

### 1.1 Purpose & Scope (`verified`)
DisasterOps monitors hydrometeorological and seismic hazards across **Pune Division** (`Pune`, `Satara`, `Sangli`, `Solapur`, `Kolhapur` — 58 talukas), computes 24–72 hour indicative risk scores across 6 hazard types (`heavy_rain`, `flood`, `landslide`, `fire`, `earthquake`, `cyclone`), dispatches bilingual alerts (`mr` / `en`) via in-app notifications and Fast2SMS, coordinates field verification/tasks/shelters/teams under district/entity scopes, and exposes a no-login citizen portal at `/public`.

### 1.2 Tech Stack & Exact Versions (`verified`)

| Layer | Technology / Package | Exact Version / Config | Source |
| --- | --- | --- | --- |
| Frontend Framework | Next.js / React | `next ^14.2.24` (built `14.2.35`), `react ^18.3.1` | `web/package.json` |
| Language & Validation | TypeScript / Zod | `typescript ^5.8.2`, `zod ^4.6.7`, `jose ^5.9.6` | `web/package.json` |
| Styling & Icons | Tailwind CSS / Lucide | `tailwindcss ^3.4.17`, `lucide-react ^0.477.0` | `web/package.json` |
| Maps & Charts | Leaflet / React-Leaflet / Recharts | `leaflet ^1.9.4`, `react-leaflet ^4.2.1`, `recharts ^3.11.1` | `web/package.json` |
| Supabase Clients | `@supabase/ssr`, `@supabase/supabase-js` | `^0.5.2`, `^2.49.1` | `web/package.json` |
| Frontend Runtime | Node.js | `26.x` (`package.json` engines) / `20` (GitHub CI) | `web/package.json`, `.github/workflows/ci.yml` |
| Backend API | FastAPI / Uvicorn / Starlette / Pydantic | `fastapi==0.165.0`, `uvicorn==0.54.0`, `starlette==1.10.0`, `pydantic==2.14.4` | `api/requirements.txt` |
| Backend Auth & HTTP | PyJWT / httpx / supabase-py | `PyJWT==2.15.1`, `httpx==0.28.1`, `supabase==2.34.1` | `api/requirements.txt` |
| Backend Runtime | Python | `3.11.11` (`render.yaml`); local tests ran on `3.13.2` | `render.yaml`, pytest output |
| Database & BaaS | Supabase | Postgres + RLS + Auth + Storage (`incident-photos`) + Realtime | `supabase/migrations/*.sql` |
| Hosting | Vercel (frontend) & Render (free tier API) | Root dirs `web/` and `api/` | `README.md`, `render.yaml` |
| Scheduler / CI | GitHub Actions | `ci.yml` (push/PR `main`), `ingest.yml` (`0 */3 * * *`) | `.github/workflows/` |
| External APIs | Open-Meteo, USGS, Fast2SMS, Tiles, Turnstile | Forecast + Archive APIs, USGS GeoJSON, Fast2SMS `bulkV2`, OSM + Esri tiles, optional Cloudflare Turnstile | `api/ingest.py`, `api/prediction/config.py`, `api/sms.py`, `web/components/*leaflet-map.tsx` |

*Note on WhatsApp OTP (`verified`):* WhatsApp OTP code was previously reverted (`git log`: `a603e67`), leaving only SMS (`demo` or `fast2sms`) in `api/sms.py` and leftover `"whatsapp"` strings in `api/main.py:247-295`.

### 1.3 System Architecture & Data Flows (`verified`)

```mermaid
flowchart TB
    subgraph Scheduler_And_Ingestion["1. Ingestion & Risk Engine (Every 3h via GitHub Actions)"]
        GHA["GitHub Actions (0 */3 * * *)"] -->|"POST /ingest/run + X-Ingest-Secret"| FAPI["FastAPI on Render"]
        FAPI -->|"58 taluka lat/lon batches"| OMET["Open-Meteo Forecast API"]
        FAPI -->|"BBOX 15-20N, 72.5-76.5E"| USGS["USGS Earthquake API"]
        FAPI -->|"Service Role Key upsert"| DB_W["weather_snapshots & weather_daily_history"]
        FAPI -->|"6 Rule Scorers (58 x 6)"| DB_P["predictions & alert_events outbox"]
        FAPI -->|"process_alert_events() on High/Critical"| DB_A["alerts & notifications"]
        FAPI -->|"Marathi/English SMS if ALERT_SMS_PROVIDER=fast2sms"| F2S["Fast2SMS bulkV2"]
    end

    subgraph Auth_Flow["2. Two-Factor Auth Flow"]
        USR["User Browser"] -->|"Email + Password"| SUPA_A["Supabase Auth"]
        USR -->|"/api/otp/send -> FastAPI /otp/send"| OTP_DB["otp_codes (HMAC-SHA256 hash)"]
        USR -->|"6-digit code -> /api/otp/verify"| MFA_C["httpOnly 'mfa' HS256 JWT Cookie (8h)"]
        MFA_C -->|"Verified + is_active + role check"| MW["web/middleware.ts -> /dashboard/*"]
    end

    subgraph Public_Portal["3. Unauthenticated Public Portal (/public/*)"]
        PUB["Citizen Browser"] -->|"GET /public/* (SSR revalidate=60s)"| NEXT["Next.js Server (Anon Key ONLY)"]
        NEXT -->|"SELECT on 6 views only"| VIEWS["public_risk_latest, public_alerts_active, public_shelters, public_incidents_verified, public_weather_latest, public_status"]
        PUB -->|"POST /api/public/sos (honeypot + Turnstile + IP hash)"| FAPI_SOS["FastAPI /internal/public/sos -> incidents(is_guest=true)"]
    end
```

### 1.4 Repository Folder Structure (`verified`)

| Path | Purpose |
| --- | --- |
| `.github/workflows/` | `ci.yml` (Web lint/typecheck/build) and `ingest.yml` (3-hourly weather trigger) |
| `api/` | FastAPI backend (`main.py`, `users.py`, `ingest.py`, `sms.py`, `permissions.py`, `prediction/`, `alerts/`, `scripts/`) |
| `api/prediction/` | Rule-based 6-hazard scorers (`config.py`, `features.py`, `scorers.py`, `levels.py`, `engine.py`) |
| `api/alerts/` | Outbox consumer, notification fan-out, cooldowns, simulation (`__init__.py`) and Marathi/English templates (`messages.py`) |
| `api/scripts/` | Offline utilities (`backfill_history.py`, `backtest.py`, `filter_districts.py`, `seed_demo.py`) |
| `boundary-data/` | Source Pune Division district boundary processing manifest & sync script |
| `data/` | Known historical disasters dataset (`known_events.csv`, 6 events) |
| `supabase/migrations/` | Ordered SQL schema, RLS policies, RPCs, views, and RBAC/task migrations (`001`–`011`) |
| `supabase/seed/` | Seed scripts (`marathi_names.sql` for 5 districts/58 talukas; `demo_resources.sql`) |
| `tests/` | Python (`pytest`) acceptance suites and Node (`.mjs`) verification scripts |
| `web/` | Next.js 14 App Router UI (`app/`), shared components (`components/`), domain helpers (`lib/`), and `middleware.ts` |

### 1.5 Environment Variables by Platform (`verified`)

| Platform | Variable Name | Sensitivity | Purpose | Source |
| --- | --- | --- | --- | --- |
| Vercel (`web/`) | `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL for browser & SSR | `web/.env.example` |
| Vercel (`web/`) | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase `anon` key (RLS-bound) | `web/.env.example` |
| Vercel (`web/`) | `NEXT_PUBLIC_API_URL` | Public | FastAPI backend base URL on Render | `web/.env.example` |
| Vercel (`web/`) | `MFA_SECRET` | **Secret** | HS256 secret verifying `mfa` cookie & signing `X-Internal-Token` | `web/.env.example` |
| Vercel (`web/`) | `SOS_IP_SALT` | **Secret** | Salt for SHA-256 IP hashing in `/api/public/sos` | `web/.env.example` |
| Vercel (`web/`) | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Public | Optional Cloudflare Turnstile site key | `web/.env.example` |
| Vercel (`web/`) | `TURNSTILE_SECRET_KEY` | **Secret** | Optional Turnstile server verification key | `web/.env.example` |
| Vercel (`web/`) | `NEXT_PUBLIC_SITE_URL` / `VERCEL_URL` | Public | Canonical URL for `robots.ts` & `sitemap.ts` | `web/app/robots.ts`, `sitemap.ts` |
| Render (`api/`) | `SUPABASE_URL` | Public/Config | Supabase project URL | `api/.env.example`, `render.yaml` |
| Render (`api/`) | `SUPABASE_SERVICE_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) | **Secret** | Supabase `service_role` key (bypass RLS; backend only) | `api/.env.example`, `api/main.py` |
| Render (`api/`) | `MFA_SECRET` (or `JWT_SECRET`) | **Secret** | Must match Vercel `MFA_SECRET` | `api/.env.example`, `api/main.py` |
| Render (`api/`) | `INGEST_SECRET` | **Secret** | Shared secret for `X-Ingest-Secret` cron triggers | `api/.env.example`, `render.yaml` |
| Render (`api/`) | `ALLOWED_ORIGINS` (or `FRONTEND_URL`) | Config | Comma-separated CORS origins | `api/.env.example`, `api/main.py` |
| Render (`api/`) | `FAST2SMS_API_KEY` | **Secret** | Fast2SMS `authorization` header key | `api/.env.example`, `api/sms.py` |
| Render (`api/`) | `OTP_SMS_PROVIDER` / `ALERT_SMS_PROVIDER` | Config | `"demo"` (default) or `"fast2sms"` | `api/.env.example`, `api/sms.py` |
| Render (`api/`) | `SMS_ALLOWLIST` | Config | Optional 10-digit mobile allowlist for safe SMS demos | `api/.env.example`, `api/sms.py` |
| Render (`api/`) | `OPEN_METEO_FORECAST_URL` | Config | Optional override for Open-Meteo endpoint | `api/ingest.py` |
| GitHub Actions | `API_URL`, `INGEST_SECRET` | **Secret** | Used by `.github/workflows/ingest.yml` | `.github/workflows/ingest.yml` |

### 1.6 Database Schema & Migrations Overview (`verified`)

#### Ordered Migrations
1. `001_auth.sql` — `user_role` enum (`citizen`, `volunteer`, `authority`, `admin`), `profiles`, `otp_codes`, `handle_new_user()` trigger.
2. `002_core.sql` — Enums (`disaster_type`, `severity_level`, `incident_status`, `risk_level`), `get_my_role()`, `districts`, `talukas`, `incidents`, `incident_updates`, `weather_snapshots` (initial), `predictions` (initial), `audit_logs`, `incident-photos` storage policies.
3. `003_seed_talukas.sql` — Seeds the 5 districts and 58 talukas of Pune Division with basin, elevation, seismic zone (`III`/`IV`), and `is_ghat`.
4. `004_weather.sql` — Unique `(taluka_id, forecast_for)` constraint on `weather_snapshots`, `weather_daily_history`, `ingestion_runs`, `taluka_weather_latest` view (`security_invoker = true`).
5. `005_predictions.sql` — `prediction_runs`, extends `predictions`, `earthquake_events`, `alert_events`, `predictions_latest` view (`security_invoker = true`).
6. `006_history_helpers.sql` — Prediction indexes + `predictions_with_prev` window-function view (`security_invoker = true`).
7. `007_resources.sql` — Resource enums, `shelters`, `resource_types` (12 seeded), `resource_stock`, `rescue_teams`, `team_members`, `allocations`, `allocation_events`, and atomic `SECURITY DEFINER` RPCs (`allocate_resource`, `approve_shelter_allocation`, `approve_team_allocation`, `adjust_shelter_occupancy`, `cancel_allocation`, `advance_allocation_status`).
8. `008_alerts.sql` *(Note: `008_alerts_simple.sql` exists as an earlier simpler variant without Marathi `name_mr` / `hazards[]`)* — `name_mr` columns, profile language/alert opt-ins, `alerts`, `notifications`, Supabase Realtime publication.
9. `009_public_views.sql` — `shelters.show_public_contact`, Guest SOS columns on `incidents`, `sos_rate_events`, 6 `anon`-readable read-only public views (`public_risk_latest`, `public_alerts_active`, `public_shelters`, `public_incidents_verified`, `public_weather_latest`, `public_status`).
10. `010a_role_enum.sql` — Adds `officer`, `shelter_manager`, `rescue_manager` to `user_role` outside transaction block.
11. `010_roles_permissions.sql` — Profile suspension columns, nullable `notifications.alert_id`, `role_permissions`, `staff_scopes`, `has_permission()`, `in_scope_*()`, `can_manage_role()`, updated RLS & `adjust_shelter_occupancy`.
12. `011_tasks.sql` — Task enums, `tasks`, `task_events`, `notifications.task_id`, guarded workflow RPCs (`create_task_guarded`, `assign_task_guarded`, `transition_task_status_guarded`, `add_task_comment_guarded`).

#### Entity Relationship Diagram (`verified`)

```mermaid
erDiagram
    districts ||--o{ talukas : contains
    talukas ||--o{ profiles : home_taluka
    talukas ||--o{ weather_snapshots : hourly
    talukas ||--o{ weather_daily_history : daily
    talukas ||--o{ predictions : scores
    talukas ||--o{ incidents : location
    talukas ||--o{ shelters : hosts
    talukas ||--o{ rescue_teams : stationed
    talukas ||--o{ resource_stock : depot
    talukas ||--o{ tasks : area

    profiles ||--o{ staff_scopes : scoped_by
    profiles ||--o{ incidents : reports
    profiles ||--o{ otp_codes : verifies
    profiles ||--o{ notifications : receives
    profiles ||--o{ audit_logs : performs

    incidents ||--o{ incident_updates : timeline
    incidents ||--o{ allocations : requires
    incidents ||--o{ tasks : spawns

    shelters ||--o{ allocations : reserves
    shelters ||--o{ tasks : target
    rescue_teams ||--o{ team_members : has
    rescue_teams ||--o{ allocations : deploys
    rescue_teams ||--o{ tasks : assigned_to

    resource_types ||--o{ resource_stock : stocked_as
    resource_types ||--o{ allocations : requests

    predictions ||--o{ alert_events : queues
    alerts ||--o{ notifications : fans_out
    tasks ||--o{ task_events : history
    tasks ||--o{ notifications : notifies
    allocations ||--o{ allocation_events : history
```

---

## 2. Feature Inventory with Status

### 2.1 Implemented Features Matrix (`verified` unless noted)

| Module | Feature | Frontend / API / DB Implementation | Status | Notes & Confidence |
| --- | --- | --- | --- | --- |
| Auth & 2FA | Register & Taluka/Lang Signup | `web/app/register/page.tsx`, `/api/auth/register`, `handle_new_user()` | **Complete** | Validates Indian mobile (`+91`), requires home taluka & language (`mr`/`en`) (`verified`) |
| Auth & 2FA | Email + Password Login | `web/app/login/page.tsx` (`signInWithPassword`) | **Complete** | Redirects to `/verify`; blocks suspended accounts on `403` (`verified`) |
| Auth & 2FA | SMS OTP Send / Verify | `web/app/verify/page.tsx`, `/api/otp/send`, `/api/otp/verify`, `api/main.py`, `otp_codes` | **Partial (Broken)** | Hash/expiry/rate-limit logic complete, **but `api/main.py:251` passes unexpected `code=` to `send_otp_sms()`, causing `TypeError`** (`verified`) |
| Auth & 2FA | Demo OTP Mode | `api/sms.py`, `api/main.py:303`, `web/app/verify/page.tsx` | **Partial** | Amber demo box works when `OTP_SMS_PROVIDER=demo`, blocked by same `send_otp_sms` signature mismatch (`verified`) |
| Auth & 2FA | Fast2SMS Integration | `api/sms.py` (`bulkV2`, `route=q`, allowlist, startup validation) | **Complete** | Direct `send_sms` & `send_alert_sms` unit tests pass with mocked HTTP (`verified`) |
| Auth & 2FA | Role & MFA Middleware | `web/middleware.ts`, `web/lib/auth-server.ts`, `web/lib/rbac.ts` | **Complete** | Verifies Supabase session + HS256 `mfa` cookie + DB `role` + `is_active` (`verified`) |
| RBAC & Users | 7-Role Matrix & Scopes | `010a_role_enum.sql`, `010_roles_permissions.sql`, `permissions.ts`, `permissions.py` | **Partial (Unmigrated)** | Code & tests pass locally (`test_rbac_phase_a.py`), **pending execution of `010a`/`010` on live Supabase** (`verified`) |
| RBAC & Users | Staff Directory & Profiles | `/dashboard/users`, `/dashboard/users/[id]`, `/api/users/*`, `api/users.py` | **Partial (Unmigrated)** | Masked phones, admin-only audited reveal, scope editor, last-admin guard, session revocation (`verified` in mocks) |
| Incidents | Create / List / Detail / Photos | `/dashboard/incidents*`, `/api/incidents*`, `/api/incidents/upload`, `002_core.sql` | **Complete** | Magic-byte MIME validation (JPEG/PNG/WebP/GIF <= 5 MB); server audit logs (`verified`) |
| Incidents | Verification & Status Workflow | `/api/incidents/[id]` (`PATCH`), `incident-status-form.tsx`, `officer-queue-panel.tsx` | **Complete** | Supports `reported -> verified/in_progress/resolved/rejected` + scoped officer verification (`verified`) |
| Incidents | Guest SOS (Public) | `/public/sos`, `/api/public/sos`, `api/main.py:/internal/public/sos`, `009_public_views.sql` | **Complete** | Honeypot, URL/HTML strip, salted IP hash (`3/hr`, `10/day`), `100/hr` breaker, optional Turnstile (`verified`) |
| Weather | Automated Ingestion | `api/ingest.py`, `.github/workflows/ingest.yml`, `weather_snapshots`, `ingestion_runs` | **Complete** | Open-Meteo batched (10 talukas, 3 retries), 14-day pruning, chains daily aggregation + predictions (`verified`) |
| Weather | Weather UI & Taluka Detail | `/dashboard/weather`, `/dashboard/weather/[talukaId]`, `taluka_weather_latest` | **Complete** | Recharts charts & 24–72h metrics (`partially verified` — page exists; UI details inferred from nav/routes) |
| Weather | Historical Backfill CLI | `api/scripts/backfill_history.py`, `weather_daily_history` | **Complete (Tool)** | CLI exists for Open-Meteo archive (`verified`); archive not yet populated in DB per `backtest_report.md` (`verified`) |
| Predictions | 6 Rule-Based Scorers | `api/prediction/` (`config.py`, `features.py`, `scorers.py`, `levels.py`, `engine.py`) | **Complete** | Deterministic 0–100 scores for 58×6 pairs; USGS feed integration; 26 pytest cases pass (`verified`) |
| Predictions | Backtest Script & Report | `api/scripts/backtest.py`, `data/known_events.csv`, `backtest_report.md` | **Partial** | Script implemented, but committed report shows `0 / 0` evaluated events (`NO_DATA`) (`verified`) |
| Predictions | Risk Dashboard & History Export | `/dashboard`, `/dashboard/predictions`, `/dashboard/history`, `/api/history*` | **Complete** | Server pagination, `predictions_with_prev` lag view, 180-day CSV export (`verified`) |
| Map | Live Map, Layers & Boundaries | `/dashboard/map`, `/api/map`, `leaflet-map.tsx`, `pune-division-districts.geojson` | **Complete** | District boundaries, risk circles, incident markers, USGS quakes, shelters, teams (`verified`) |
| Alerts | Auto Outbox & Manual Broadcast | `api/alerts/__init__.py`, `messages.py`, `/dashboard/alerts`, `/api/alerts*` | **Complete** | 12h cooldown + escalation override, bilingual Marathi (`<=70` Unicode SMS units)/English, in-app + SMS (`verified`) |
| Alerts | In-App Bell & Realtime | `use-notifications-live.ts`, `notifications-bell.tsx`, `/dashboard/notifications` | **Complete** | Supabase Realtime subscription + 60s poll + `alerts`/`role_change`/`task` rendering (`verified`) |
| Resources | Shelters, Stock, Teams, Allocations | `/dashboard/shelters`, `/resources`, `/teams`, `/allocations`, `/rescue`, `007_resources.sql` | **Complete** | Atomic SQL RPCs (`FOR UPDATE` stock/occupancy locks, auto status trigger, incident auto-suggestions) (`verified`) |
| Tasks | Task Board, Detail, My Tasks | `/dashboard/tasks*`, `/dashboard/my-tasks`, `/api/tasks*`, `011_tasks.sql` | **Partial (Unmigrated)** | Code & SQL RPC workflow complete (`created/assigned/accepted/in_progress/blocked/done/cancelled`); pending DB migration `011` (`verified`) |
| Managers | Shelter Ops, Rescue Ops, Help | `/dashboard/shelter-ops`, `/dashboard/rescue-ops`, `/dashboard/authority`, `/dashboard/help/roles` | **Partial (Unmigrated)** | Code built (`next build` green); relies on `010a`/`010`/`011` in Supabase (`verified`) |
| Public Portal | `/public/*` No-Login Portal | `/public`, `/map`, `/risk`, `/taluka/[id]`, `/shelters`, `/alerts`, `/safety`, `/sos`, `009_public_views.sql` | **Complete** | Anon-key-only 6 views (`60s` cache), cookie-free `?lang=mr|en`, OpenStreetMap tiles, `robots.ts`, `sitemap.ts` (`verified`) |
| Admin | Simulate Flood & Manual Run | `/admin`, `/dashboard/admin`, `/api/admin/simulate`, `/api/predictions/run` | **Complete** | Isolated `is_simulated` simulation & clean delete (`verified`) |
| DevOps | CI & Deployment | `.github/workflows/ci.yml`, `ingest.yml`, `render.yaml`, `README.md` | **Partial** | Web CI builds cleanly, but **does not run `pytest`** (`verified`) |

### 2.2 Referenced, Partially Wired, or Unimplemented Items (`verified`)
1. **WhatsApp OTP remnants (`api/main.py:247-295`)**: OTP send route checks `otp_provider == "whatsapp"` and returns WhatsApp error copy even though `api/sms.py:16` only permits `("demo", "fast2sms")`.
2. **`/otp/send` runtime breakage (`api/main.py:251`)**: Calls `send_otp_sms(phone, sms_message, code=code)` which raises `TypeError` against `api/sms.py:207`.
3. **Audit Logs UI Viewer (`Missing`)**: `audit_logs` table and `audit.view` permission exist, and user detail (`/dashboard/users/[id]`) shows user-scoped audit rows, but there is **no standalone `/dashboard/audit` or `/admin` audit-log browser page**.
4. **Admin Alert Simulation / Draft Alerts**: `AuthorityCommandView` shows pending `alert_events`; `alerts` has no `'draft'` state (only `'sent'` and `'cancelled'`).
5. **Backfill & Backtest Execution (`Incomplete Data`)**: `backtest_report.md` confirms the historical backfill has not been run against the database referenced during report generation.
6. **Duplicate Migration Artifact (`supabase/migrations/008_alerts_simple.sql`)**: Coexists beside `008_alerts.sql` as a historical alternative.
7. **Alert Delivery Receipts / Twilio legacy naming**: `otp_codes.twilio_sid` column name remains from pre-Fast2SMS Twilio implementation (`001_auth.sql:31`); no Fast2SMS delivery webhooks exist (explicitly scoped out).
8. **Admin Settings / Retention Cleanup Jobs**: `weather_snapshots` auto-prunes >14 days inside `api/ingest.py:348`, and `sos_rate_events` prunes >7 days inside `/internal/public/sos`; **no pruning exists for `otp_codes`, `predictions` (>180d constant unused in cleanup), or `audit_logs`**.

---

## 4. Quality, Security and Reliability Review

### 4.1 Security Findings (`verified` unless marked)

| Severity | Finding & Location | Why It Matters | Suggested Fix | Effort |
| --- | --- | --- | --- | --- |
| **Critical** | **Broken 2FA `/otp/send` signature mismatch** (`api/main.py:251` vs `api/sms.py:207`) | Passing `code=code` raises `TypeError` on every login (`demo` and `fast2sms`), blocking authentication and failing `test_alerts_sms.py` tests 3 & 4 (`verified`). | Remove `code=code` from `api/main.py:251` and clean dead WhatsApp branches (`lines 247-295`). | **S** |
| **High** | **Hardcoded role checks bypass `is_active` & `has_permission` in Python routers** (`api/ingest.py:471`, `api/prediction/engine.py:343`) | Direct calls to Render `/ingest/status` or `/predict/run-admin` with a valid Supabase JWT only check `role`, ignoring `profiles.is_active = false` until Supabase token expires (`verified`). | Query `role, is_active`, enforce `is_active is True`, and check `role_has_permission` via `api/permissions.py`. | **S** |
| **High** | **Migrations `010a`/`010`/`011` not yet applied to live Supabase** (`tests/test_roles_tasks.py`) | Until run in Supabase SQL Editor, new role enums (`officer`, `shelter_manager`, `rescue_manager`), `staff_scopes`, and `tasks` tables/RPCs do not exist on production DB (`verified`). | Execute `010a_role_enum.sql`, `010_roles_permissions.sql`, `011_tasks.sql` in order and re-run `test_roles_tasks.py`. | **S** |
| **High** | **FastAPI Swagger/OpenAPI exposed in production** (`api/main.py:76`) | `/docs`, `/redoc`, and `/openapi.json` reveal all internal endpoint paths (`/internal/users/*`, `/internal/admin/simulate`, `/internal/public/sos`) to unauthenticated scanners (`verified`). | Set `docs_url=None, redoc_url=None, openapi_url=None` when `ENV=production` (or non-dev). | **S** |
| **Medium** | **Public storage bucket for `incident-photos`** (`supabase/migrations/002_core.sql:322-325`) | `TO public USING (bucket_id = 'incident-photos')` allows anyone with a photo URL to download citizen incident photos without login (`verified`). | Make bucket private and serve via short-lived signed URLs in `/api/incidents/[id]`. | **M** |
| **Medium** | **Authenticated `/api/map` leaks shelter `contact_phone` to citizens** (`web/app/api/map/route.ts:44`) | Citizens logged into `/dashboard/map` receive raw `contact_name` and `contact_phone` for all active shelters, bypassing the privacy mask used in `/public` & `/api/users` (`verified`). | Omit or mask `contact_phone` for non-staff roles unless `shelters.show_public_contact` is true. | **S** |
| **Medium** | **Dev fallback salt on Guest SOS IP hashing** (`web/app/api/public/sos/route.ts:19`) | If `SOS_IP_SALT` is omitted in deployment, hashes fall back to hardcoded `"disasterops-dev-sos-salt"`, enabling rainbow-table reversal against `sos_rate_events` if leaked (`verified`). | Fail closed (`503`) in production if `SOS_IP_SALT` is unset. | **S** |
| **Medium** | **Overbroad CORS headers & Swagger exposure** (`api/main.py:86-92`) | `allow_headers=["*"]` with `allow_credentials=True` is broader than needed (`Authorization`, `Content-Type`, `X-Internal-Token`, `X-Ingest-Secret`) (`verified`). | Restrict `allow_headers` to the exact required headers and verify `ALLOWED_ORIGINS` has no `*`. | **S** |
| **Low** | **`demo_code` stored in browser `sessionStorage`** (`web/app/login/page.tsx:78`, `web/app/verify/page.tsx:29`) | Acceptable for demo mode (never sent when `OTP_SMS_PROVIDER=fast2sms`), but any XSS could read `sessionStorage` in demo mode (`verified`). | Ensure `OTP_SMS_PROVIDER=fast2sms` in live production demos. | **S** |
| **Low** | **Auth/MFA Cookie Flags & JWT Handling** (`web/app/api/otp/verify/route.ts:84-90`) | `mfa` cookie properly uses `httpOnly: true`, `sameSite: "lax"`, `secure: NODE_ENV === "production"`, `maxAge: 8h`, HS256 verified in `middleware.ts` and `auth-server.ts` (`verified`). | Also enforce rate limiting on `/otp/verify` IP/user beyond 3 attempts per OTP row if needed. | **S** |
| **Low** | **No `service_role` key in `web/`** (`Select-String` scan + `test_public_portal.py`) | Zero occurrences of `SUPABASE_SERVICE_KEY` / `SUPABASE_SERVICE_ROLE_KEY` in `web/` (`verified`). | Keep Vercel strictly free of service keys. | — |
| **Low** | **PII in Logs (`api/sms.py`, `api/users.py`)** | `sms.py` never logs phones/OTPs/keys; `users.py` redacts phones from audit logs (`user.phone_revealed` logs note only) (`verified`). | Maintain redaction guard in future endpoints. | — |

### 4.2 Data & Prediction Quality Review (`verified`)
- **What the scorers do (`api/prediction/scorers.py` & `config.py`):** Pure deterministic rules (`MODEL_VERSION = "rules-v1"`, `PREDICTION_VALID_HOURS = 6`, `PREDICTION_HORIZON_HOURS = 24`, plus 72h basin accumulation):
  - `heavy_rain`: Linear piece-wise scaling across IMD-inspired 24h bands (`<35`, `35–64.4`, `64.5–115.5`, `>115.5–250 mm`) using `max(forecast_24h, observed_24h)`.
  - `flood`: `rain_72h + 0.8 * forecast_rain_72h`, scaled `+15%` when `soil_moisture > 0.35`, plus `+0.3 * upstream_ghat_rain_72h` for `Krishna`, `Koyna`, `Panchganga`, `Warna` basins.
  - `landslide`: `rain_72h + 1.5 * forecast_24h`; non-ghat talukas `<= 700 m` elevation capped at score `25` (`low`).
  - `fire`: Additive index (`max_temp` up to 30 + `min_humidity` up to 30 + `max_gust` up to 20 + `days_since_rain` up to 20, defaulting to `7` days when missing), capped at `20` if wet (`rain_72 > 20` or `forecast_24 > 10`).
  - `earthquake`: Static seismic zone baseline (`III -> 30`, `IV -> 45`), marked `is_informational = true`; escalates (`III -> 45`, `IV -> 65`) on USGS M>=3.0 (<=50 km, 72h) or M>=4.0 (<=100 km, 7d).
  - `cyclone`: Gust-scaled `0–100` but capped at `55` (moderate) unless BOTH `pressure_drop_24h >= 6 hPa` AND `forecast_24h > 50 mm`.
- **Known limitations:**
  - Not trained ML models and not hydrologically calibrated to dam releases (Koyna/Khadakwasla/Ujani reservoir discharges are not ingested).
  - Backtest limitation (`backtest_report.md`): Archive uses daily totals with a **perfect-forecast assumption** (actual next 1d/3d rain), lacks soil moisture, and currently shows **`0 / 0` evaluated events (`NO_DATA`)** because `weather_daily_history` was unpopulated when run.
- **Honest report wording:** Describe predictions strictly as *"indicative, rule-based hazard screening using IMD-inspired rainfall classes and open weather/seismic feeds (non-predictive for earthquakes; indirect influence for cyclones; not a dam-release or official NDMA/IMD warning substitute)."*

### 4.3 Reliability (`verified`)
- **Scheduled Ingestion:** `.github/workflows/ingest.yml` runs `0 */3 * * *` and retries HTTP calls (`--retry 3 --retry-delay 30 --max-time 120`) to wake Render free-tier instances cleanly (`verified`).
- **Idempotency & Chaining:** `weather_snapshots` deduplicates/upserts on `(taluka_id, forecast_for)`; if Open-Meteo fails completely (`failed`), `record_skipped_prediction_run()` logs a `skipped` run rather than scoring stale weather (`api/ingest.py:390`). Alert outbox deduplicates via 12h `(taluka_id, disaster_type)` cooldown unless risk escalates (`api/alerts/__init__.py`).
- **Gaps:** No retry worker for failed `alert_events` (`status = 'failed'`); **zero automated database backup/restore configuration exists in the repository** (relies solely on Supabase platform tier snapshots).

### 4.4 Testing Overview (`verified`)

| Test File | Kind | Coverage | Current Status | Runs in CI? |
| --- | --- | --- | --- | --- |
| `tests/test_predictions.py` | Unit/Integration (mocked DB) | 26 cases: bands, modifiers, ghat caps, USGS quakes, cyclone gate, 58×6 run | **26/26 Passed** | **No** |
| `tests/test_public_portal.py` | Unit + Live Anon DB probe | 7 cases: 009 SQL grants/views, cookie-free i18n, SOS limits/breaker, live anon views | **7/7 Passed** (incl. live `anon` check) | **No** |
| `tests/test_rbac_phase_a.py` | Unit/Parity/Regression | 4 cases: SQL/TS/PY matrix diff, enum split, 4 legacy roles, suspension | **4/4 Passed** | **No** |
| `tests/test_roles_tasks.py` | Integration (mocked DB + Live check) | 4 cases: escalation, last-admin, scope isolation, phone reveal, task SQL | **3 Passed, 1 Skipped** (live `010`/`011` pending) | **No** |
| `tests/test_alerts_sms.py` | Unit/Integration (mocked Fast2SMS/DB) | 15 cases: `normalize_in`, bulkV2, OTP limits/secrecy, 70-unit Marathi SMS, cooldown | **13 Passed, 2 Failed** (`api/main.py:251` `TypeError`) | **No** |
| `tests/verify_*.py` & `*.mjs` | Live script checks (6 files) | Acceptance, weather, district GeoJSON, incidents, map/history, resources | **Not run** in this audit | **No** |

### 4.5 Performance, Accessibility/UX, Code Quality & Cost (`verified` / `partially verified`)
- **Performance (`verified`):** Next.js `First Load JS` shared baseline is `88.1 kB`; public pages range `97 kB`–`146 kB` (`public/map` is `200 kB` due to UI controls + map wrapper, with Leaflet dynamically loaded). Public fetches cache 60s (`unstable_cache`). **N+1 / full-scan smell in `api/users.py`**: `_safe_select_all(sb, ...)` loads full `profiles`, `staff_scopes`, `audit_logs`, `talukas`, `shelters`, `rescue_teams` into Python memory per call (fine at college demo scale <1,000 rows, would degrade at multi-district scale without SQL-side `LIMIT`/filters). Missing composite index on `audit_logs (action, created_at DESC)` and `audit_logs (entity_id, created_at DESC)`.
- **Accessibility & UX (`partially verified`):** Full Marathi + English support with Devanagari typography, semantic badges, `EmptyState`/`ErrorState` components, `375px` touch-friendly `/dashboard/my-tasks` & `/public/*` layouts (`verified` in JSX). Headless Chrome Lighthouse Accessibility scores were **not measured** in this audit (`not verified`).
- **Code Quality (`verified`):** Zero `TODO`/`FIXME` comments found in `web/app`, `web/components`, `web/lib`, or `api/`. Minor duplication: `008_alerts_simple.sql` alongside `008_alerts.sql`; `/admin` and `/dashboard/admin` duplicate route entry points; large single files (`007_resources.sql` 1,029 lines, `api/alerts/__init__.py` 1,062 lines, `api/users.py` ~965 lines).
- **Cost & Demo Limits (`verified`):**
  - Render free tier spins down after inactivity (15 min idle), causing 30–50s cold-start on `/otp/send` or `/api/public/sos`.
  - Fast2SMS Quick SMS (`route=q`, visible ₹7.00/SMS rate in earlier screenshot / free promo limits) requires `SMS_ALLOWLIST` + `OTP_SMS_PROVIDER=demo` outside live demo slots to prevent balance drain.
  - Supabase free tier pauses after 7 days of zero traffic and limits storage/Realtime connections.

---

## 5. Gap Analysis and Roadmap
*(Full prompt-ready backlog is in `docs/ROADMAP.md`.)*

### 5.1 Must-Have Before Submission (`verified`)
1. **Fix `send_otp_sms` call in `api/main.py:251`** and strip dead `"whatsapp"` branches (otherwise login 2FA throws `500 TypeError`).
2. **Execute migrations `010a_role_enum.sql`, `010_roles_permissions.sql`, `011_tasks.sql`** in Supabase SQL Editor and verify `test_roles_tasks.py` passes live.
3. **Run `backfill_history.py` + `backtest.py`** and commit updated `backtest_report.md` so the ML/prediction evaluation table is backed by real historical metrics instead of `NO_DATA`.
4. **Update `api/ingest.py:471` and `api/prediction/engine.py:343`** to check `is_active` and `api/permissions.py` rather than hardcoded roles.
5. **Add `pytest` step to `.github/workflows/ci.yml`** and align Node engine (`20.x` or `26.x`) between `web/package.json` and CI.

### 5.2 Assessment of Candidate Enhancements (Scope Filter)
- **Include (High Value):** *Audit log viewer UI* (reuses `audit_logs` + `audit.view` for demo visibility), *Admin settings / retention cleanup* (prune `otp_codes` & expired `predictions`), *Monitoring/Health check ping* (prevents Render sleep), *API documentation polish* (after gating Swagger to dev only).
- **Include only as Honest Note / Future:** *Trained ML model* (beyond rule-based v1; requires labelled flood outcomes absent in `known_events.csv`), *Automated Supabase backups* (enable Pro plan/pg_dump action), *SMS delivery webhooks* & *Evacuation routing* (high complexity / cost for college submission).
- **Skip for College Submission:** *PWA offline sync*, *PDF generation*, *Citizen post-incident feedback*, *Self-service volunteer onboarding* (staff promotion flow already replaces this cleanly).

### 5.3 Top 10 Improvements by Impact
1. Fix `api/main.py:251` `send_otp_sms` `code=` mismatch so 2FA login succeeds (`S`).
2. Run `010a`/`010`/`011` in Supabase SQL Editor to activate scoped RBAC and tasks live (`S`).
3. Populate `weather_daily_history` (`backfill_history.py`) and regenerate `backtest_report.md` (`M`).
4. Enforce `is_active` + `role_has_permission` in `api/ingest.py` & `api/prediction/engine.py` (`S`).
5. Disable FastAPI `/docs` and `/redoc` in production and tighten CORS `allow_headers` (`S`).
6. Remove `contact_phone` leakage for citizens in `/api/map` and fail closed on missing `SOS_IP_SALT` (`S`).
7. Add `pytest` execution to `.github/workflows/ci.yml` (`S`).
8. Lock down `incident-photos` storage bucket to authenticated signed URLs (`M`).
9. Add `/dashboard/audit` viewer for `admin` (`audit.view` already exists) (`M`).
10. Replace full-table Python loads in `api/users.py` with filtered SQL queries and add `audit_logs` indexes (`M`).

---

## Open Questions & Unverified Items
1. **Live Production Deployment & DB Migration State (`not verified` for `010`/`011`):** `test_live_supabase_anon_views_if_deployed` confirmed `009_public_views.sql` is live, whereas `010a`, `010`, and `011` were not yet applied when `pytest` ran (`test_live_supabase_010_011_if_deployed` skipped).
2. **Vercel & Render Runtime Env Values (`not inspected`):** By rule, live secrets on Vercel/Render dashboards were not inspected (only `.env.example` and `render.yaml` schemas were read).
3. **Mobile Lighthouse Scores (`not verified`):** No headless Chrome/Lighthouse run was executed during this audit.
4. **Live External API Calls (`not executed`):** No live Open-Meteo, USGS, Fast2SMS, or Turnstile HTTP calls were triggered (read-only rule).
