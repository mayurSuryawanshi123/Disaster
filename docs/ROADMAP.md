# DisasterOps — Prioritized Backlog & Implementation Roadmap

Each backlog task below is self-contained and formatted to copy-paste directly into an AI coding agent prompt.

---

## Five-Day Pre-Submission Execution Plan

| Day | Focus | Tasks Included | Exit Criteria |
| --- | --- | --- | --- |
| **Day 1** | Unblock Auth & Live DB | `P0-1` (Fix `send_otp_sms` signature + strip WhatsApp remnants), `P0-2` (Apply `010a`/`010`/`011` + verify live pytest) | All `test_alerts_sms.py` & `test_roles_tasks.py` pass; live login 2FA succeeds |
| **Day 2** | Prediction Evidence & CI | `P0-3` (Run Open-Meteo historical backfill + regenerate `backtest_report.md`), `P0-4` (Add `pytest` to `.github/workflows/ci.yml`) | Real Hit/Miss table in `backtest_report.md`; GitHub CI green on both web & Python |
| **Day 3** | API & Storage Hardening | `P0-5` (`is_active` + permission checks in `ingest.py`/`engine.py`/`alerts`), `P1-1` (Disable prod Swagger, tighten CORS, fail closed on `SOS_IP_SALT`) | Security parity verified across FastAPI & Next.js |
| **Day 4** | Privacy & Ops Polish | `P1-2` (Mask `contact_phone` in `/api/map` + private signed URLs for `incident-photos`), `P1-3` (`/dashboard/audit` viewer + DB indexes) | Zero PII leakage across citizen/public surfaces; audit logs browsable |
| **Day 5** | Rehearsal & Demo Prep | Seed 1 account per role, run 5-min demo script twice, capture all 10 report screenshots, run mobile `375px` & Lighthouse checks | Demo deck + screenshots + `SUBMISSION_READINESS.md` verified |

---

## P0 — Must-Have Before Submission

### Task P0-1: Fix `/otp/send` `send_otp_sms()` Signature Mismatch & Remove Dead WhatsApp Branches
- **Why:** `api/main.py:251` calls `await send_otp_sms(phone, sms_message, code=code)`, which raises `TypeError` against `api/sms.py:207` (`no code parameter`) and breaks `test_alerts_sms.py` tests 3 & 4.
- **Files:** `api/main.py`
- **Effort:** 0.5 hours | **Risk:** Critical (login 2FA broken without it) | **Dependencies:** None
- **Agent Prompt:**
  > In `api/main.py` around lines 247–306 (`/otp/send`), remove the unexpected `code=code` keyword argument from `await send_otp_sms(phone, sms_message)` so it matches `api/sms.py`. Remove dead `otp_provider == "whatsapp"` branches and update comments to reflect SMS (`demo` or `fast2sms`) only. Run `pytest -v tests/test_alerts_sms.py` and confirm all 15 tests pass.

### Task P0-2: Apply Migrations `010a`, `010`, `011` & Verify Live Supabase Tests
- **Why:** Scoped RBAC (`officer`, `shelter_manager`, `rescue_manager`), `staff_scopes`, and `tasks` do not exist in live Supabase until executed in order (`test_live_supabase_010_011_if_deployed` is currently skipped).
- **Files:** `supabase/migrations/010a_role_enum.sql`, `010_roles_permissions.sql`, `011_tasks.sql`, `supabase/seed/marathi_names.sql`
- **Effort:** 1 hour | **Risk:** High | **Dependencies:** Supabase SQL Editor access
- **Agent Prompt:**
  > Verify live Supabase state after running `010a_role_enum.sql`, `010_roles_permissions.sql`, `011_tasks.sql`, and `marathi_names.sql` in strict order. Execute `pytest -v tests/test_roles_tasks.py tests/test_public_portal.py` and verify `test_live_supabase_010_011_if_deployed` passes (not skipped). Add an automated RLS integration test using authenticated test JWTs to prove Pune officer cannot verify Satara incidents.

### Task P0-3: Populate `weather_daily_history` & Regenerate `backtest_report.md`
- **Why:** Committed `backtest_report.md` currently shows `Evaluated taluka-days: 0` and `NO_DATA` for all 6 events in `data/known_events.csv`.
- **Files:** `api/scripts/backfill_history.py`, `api/scripts/backtest.py`, `backtest_report.md`, `backtest_report.csv`
- **Effort:** 2 hours | **Risk:** Medium (report credibility) | **Dependencies:** Supabase service key & Open-Meteo archive access
- **Agent Prompt:**
  > Run `python api/scripts/backfill_history.py --start 2014-07-01 --end 2024-10-31` against Supabase, then run `python api/scripts/backtest.py` to regenerate `backtest_report.md` and `backtest_report.csv`. Document actual Hit/Miss counts, monsoon flag rates, and any threshold calibration observations without modifying `known_events.csv`.

### Task P0-4: Enforce `is_active` & Permission Matrix in `api/ingest.py`, `api/prediction/engine.py` & `api/alerts/__init__.py`
- **Why:** Direct FastAPI endpoints (`ingest.py:471`, `engine.py:343`, `alerts/__init__.py:101`) check hardcoded role strings without checking `profiles.is_active` or `api/permissions.py`.
- **Files:** `api/ingest.py`, `api/prediction/engine.py`, `api/alerts/__init__.py`, `tests/test_rbac_phase_a.py`
- **Effort:** 1.5 hours | **Risk:** High (suspended user bypass on direct FastAPI endpoints) | **Dependencies:** None
- **Agent Prompt:**
  > Update `get_ingestion_status` (`api/ingest.py`), `run_predict_admin_endpoint` (`api/prediction/engine.py`), and `_require_role` (`api/alerts/__init__.py`) to read `role, is_active` from `profiles`, reject `is_active is False` with HTTP `403 Account suspended`, and check `role_has_permission` from `api/permissions.py`. Add FastAPI regression tests in `tests/test_rbac_phase_a.py` verifying suspended admin/authority tokens get `403` on `/predict/run-admin` and `/ingest/status`.

### Task P0-5: Add Python `pytest` Job & Align Node Version in `.github/workflows/ci.yml`
- **Why:** `.github/workflows/ci.yml` currently validates only `web/` (`lint`, `tsc`, `build`) and uses Node 20 while `web/package.json` sets `"node": "26.x"`. Python tests never run in CI.
- **Files:** `.github/workflows/ci.yml`, `web/package.json`
- **Effort:** 0.5 hours | **Risk:** Medium | **Dependencies:** `P0-1`
- **Agent Prompt:**
  > Update `.github/workflows/ci.yml` to add a `test-api` job using Python 3.11 (matching `render.yaml`), installing `api/requirements.txt` + `pytest`, and running `pytest -v tests/test_predictions.py tests/test_alerts_sms.py tests/test_public_portal.py tests/test_rbac_phase_a.py tests/test_roles_tasks.py`. Align the Node version in `ci.yml` and `web/package.json` `engines.node` cleanly (`20.x` or `22.x`).

---

## P1 — Should-Have (Hardening & Core Completeness)

### Task P1-1: Production FastAPI Hardening (Disable Swagger, Tighten CORS, Fail Closed on `SOS_IP_SALT`)
- **Why:** `/docs`, `/redoc`, and `/openapi.json` are enabled in production (`api/main.py:76`), CORS uses `allow_headers=["*"]`, and `web/app/api/public/sos/route.ts:19` falls back to a hardcoded dev salt if `SOS_IP_SALT` is unset.
- **Files:** `api/main.py`, `web/app/api/public/sos/route.ts`, `api/.env.example`, `render.yaml`
- **Effort:** 1 hour | **Risk:** Medium | **Dependencies:** None
- **Agent Prompt:**
  > Gate FastAPI `docs_url`, `redoc_url`, and `openapi_url` off when `ENV=production` in `api/main.py`, and restrict `CORSMiddleware` `allow_headers` to `["Authorization", "Content-Type", "X-Internal-Token", "X-Ingest-Secret"]`. In `web/app/api/public/sos/route.ts`, return HTTP `503` in `NODE_ENV === "production"` if `SOS_IP_SALT` is empty instead of using a static fallback salt.

### Task P1-2: Fix Citizen Phone Leakage on `/api/map` & Lock Down `incident-photos` Storage Bucket
- **Why:** `/api/map` returns raw `shelters.contact_phone` to signed-in citizens (`route.ts:44`), and `002_core.sql:323` allows unauthenticated public `SELECT` on `incident-photos`.
- **Files:** `web/app/api/map/route.ts`, `supabase/migrations/012_storage_privacy.sql`, `web/app/api/incidents/[id]/route.ts`, `web/app/dashboard/incidents/[id]/page.tsx`
- **Effort:** 2.5 hours | **Risk:** Medium | **Dependencies:** `010_roles_permissions.sql`
- **Agent Prompt:**
  > Strip or mask `contact_name`/`contact_phone` in `web/app/api/map/route.ts` unless `ctx.role !== "citizen"` or `show_public_contact` is true. Add migration `012_storage_privacy.sql` restricting `storage.objects` SELECT on `incident-photos` to authenticated users in scope/reporter, and update `incidents/[id]` to generate short-lived signed URLs (`createSignedUrl`) for photo display.

### Task P1-3: Add Admin Audit Log Viewer (`/dashboard/audit`) & Indexes
- **Why:** `audit.view` permission exists in the matrix (`admin` only) and dozens of actions write `audit_logs`, but no dedicated audit browser UI or composite `(action, created_at)` index exists.
- **Files:** `web/app/dashboard/audit/page.tsx`, `web/components/audit-logs-view.tsx`, `web/app/api/audit/route.ts`, `web/lib/rbac.ts`, `web/components/dashboard-nav.tsx`, `supabase/migrations/012_audit_retention.sql`
- **Effort:** 3 hours | **Risk:** Low | **Dependencies:** `010_roles_permissions.sql`
- **Agent Prompt:**
  > Create `/dashboard/audit` (`admin`-only via `hasPermission(ctx, "audit.view")`) with server-side filters (action, entity, date range, actor) and pagination over `audit_logs`, link it under `Manage` in `dashboard-nav.tsx`, and add indexes on `audit_logs (action, created_at DESC)` and `(entity_id, created_at DESC)`. Ensure phone digits are never exposed.

### Task P1-4: Add District Scope Enforcement Inside `007_resources.sql` Allocation RPCs
- **Why:** `010_roles_permissions.sql` updated `adjust_shelter_occupancy()` with `in_scope_shelter()`, whereas `allocate_resource`, `approve_shelter_allocation`, `approve_team_allocation`, and `cancel_allocation` still only check `_assert_caller_role(ARRAY['authority', 'admin'])`.
- **Files:** `supabase/migrations/012_allocation_scopes.sql`, `tests/test_roles_tasks.py`
- **Effort:** 1.5 hours | **Risk:** Medium | **Dependencies:** `010_roles_permissions.sql`
- **Agent Prompt:**
  > Create a follow-up migration updating `allocate_resource`, `approve_shelter_allocation`, `approve_team_allocation`, and `cancel_allocation` to enforce `public.has_permission('resources.approve') AND public.in_scope_taluka(...)` inside the PostgreSQL `SECURITY DEFINER` bodies, preserving existing behavior for legacy global authority and admin.

### Task P1-5: Replace Full-Table Python Scans in `api/users.py` with Filtered DB Queries
- **Why:** `api/users.py` uses `_safe_select_all` across `profiles`, `staff_scopes`, and `audit_logs`, which scales poorly past a few thousand rows.
- **Files:** `api/users.py`
- **Effort:** 2 hours | **Risk:** Low | **Dependencies:** None
- **Agent Prompt:**
  > Refactor `internal_list_users` and `internal_get_user_detail` in `api/users.py` to push role/status/pagination/search filters and `audit_logs` `or_(entity_id.eq...,user_id.eq...)` + `.limit(25)` directly into PostgREST queries rather than loading entire tables into memory. Keep all existing pytest assertions passing.

---

## P2 — Nice-to-Have (Polish & Hygiene)

### Task P2-1: Remove Legacy `008_alerts_simple.sql` & Consolidate Duplicate `/dashboard/admin` Alias
- **Why:** Reduces developer confusion around which alerts migration to apply and cleanly keeps one canonical admin route.
- **Files:** `supabase/migrations/008_alerts_simple.sql`, `web/app/dashboard/admin/page.tsx`
- **Effort:** 0.5 hours | **Risk:** Low | **Dependencies:** None
- **Agent Prompt:**
  > Archive or document deprecation notice at the top of `008_alerts_simple.sql` (without breaking historical runs) and confirm `/admin` is the single canonical admin console link in docs and tests.

### Task P2-2: Automated Retention Cleanup & Alert Outbox Retry Worker
- **Why:** `otp_codes` and expired `predictions` (`>180d`) have no cleanup job, and failed `alert_events` are not retried automatically.
- **Files:** `api/ingest.py`, `api/alerts/__init__.py`
- **Effort:** 2 hours | **Risk:** Low | **Dependencies:** None
- **Agent Prompt:**
  > Extend `api/ingest.py` post-ingestion maintenance to delete expired `otp_codes` older than 24 hours and `predictions` older than `PREDICTION_RETENTION_DAYS` (180), and retry up to 10 `alert_events` with `status = 'failed'` created within the last 6 hours.

### Task P2-3: Automated Mobile (`375px`) & Lighthouse Accessibility Audit Script
- **Why:** Mobile layout and Lighthouse Accessibility `>=90` across `/public/*`, `/dashboard/my-tasks`, and `/dashboard/shelter-ops` have not yet been measured in headless Chrome.
- **Files:** `tests/verify_lighthouse.mjs`
- **Effort:** 2 hours | **Risk:** Low | **Dependencies:** Local `next start` + Chromium/Lighthouse CLI
- **Agent Prompt:**
  > Add `tests/verify_lighthouse.mjs` to start `next start`, test horizontal scroll (`document.documentElement.scrollWidth <= 375`) at `375×812` across `/public`, `/public/map`, `/public/shelters`, `/public/sos`, and `/dashboard/my-tasks`, and run Lighthouse mobile Performance & Accessibility audits.

---

## P3 — Future / Production Beyond College Submission

### Task P3-1: Live Hydrological Dam & Gauge Calibration (Replacing Pure Heuristic Flood Weights)
- **Why:** True flood prediction in Krishna/Bhima basins depends on real-time reservoir discharges (Koyna, Khadakwasla, Panshet, Ujani) and river gauge telemetry rather than rainfall proxies alone.
- **Files:** New ingestor in `api/ingest.py`, `api/prediction/features.py`, `api/prediction/scorers.py`
- **Effort:** 2–4 weeks | **Risk:** High (external agency data access) | **Dependencies:** Maharashtra WRD / CWC data feed

### Task P3-2: Database Backups, Error Monitoring (Sentry) & Render Always-On Worker
- **Why:** Eliminates Render free-tier cold starts (`30–50s`), adds error telemetry across Next.js/FastAPI, and configures automated PITR / daily `pg_dump` backups.
- **Files:** `.github/workflows/backup.yml`, `render.yaml`, `api/main.py`, `web/`
- **Effort:** 4–8 hours | **Risk:** Low | **Dependencies:** Paid Render/Supabase Pro or S3 backup target

---

## Long-Term Architectural Roadmap
1. **Quarter 1 (Hardening & Telemetry):** Fix CI test gates, private signed photo storage, automated `pg_dump` retention, Sentry alerting, and Render keep-alive / always-on tier.
2. **Quarter 2 (Data & ML Calibration):** Integrate CWC/Maharashtra WRD dam discharge APIs, build labeled historical flood dataset (2014–2025), train & cross-validate probabilistic flood/landslide models against `rules-v1` baseline.
3. **Quarter 3 (Field Comms & Scale):** Add Fast2SMS/DLT template compliance for production SMS, delivery webhook status tracking, and regional multi-division tenancy beyond Pune Division.
