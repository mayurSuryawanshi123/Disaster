# DisasterOps — College Submission Readiness & Viva Guide

**Confidence Key:** `verified` (verified against current code/files), `partially verified` (dependent on running pending migrations `010a`–`011` and fixing `api/main.py:251` before live demo).

---

## 1. Pre-Demo Checklist & Seed Data Status

### 1.1 Seed & Demo Data Status (`verified`)
| Asset | Source File | Status | Purpose |
| --- | --- | --- | --- |
| 5 Districts & 58 Talukas | `supabase/migrations/003_seed_talukas.sql` | Seeded in schema | Base Pune Division geography (`is_ghat`, `river_basin`, `seismic_zone`, `elevation_m`) |
| Marathi Display Names | `supabase/seed/marathi_names.sql` | Standalone seed SQL | `name_mr` for 5 districts & 58 talukas *(verify proofread header comment)* |
| 12 Resource Types | `supabase/migrations/007_resources.sql` | Seeded in migration | Food Packets, Drinking Water, First-Aid Kits, Blankets, Tents, Boats, etc. |
| 8 Shelters, 6 Teams, Stock | `supabase/seed/demo_resources.sql` | Standalone seed SQL | Prefixed `Demo:` across Pune, Satara, Sangli, Solapur, Kolhapur |
| 4 Legacy Demo Accounts | `api/scripts/seed_demo.py` | CLI seed script | `citizen@demo.com`, `volunteer@demo.com`, `authority@demo.com`, `admin@demo.com` (`Demo@1234`) |
| New Staff Role Accounts | *(Manual via `/register` + `/dashboard/users`)* | **Pending setup** | Register accounts and promote 1 each to `officer`, `shelter_manager`, `rescue_manager` after `010a`–`011` |
| Historical Weather Archive | `api/scripts/backfill_history.py`, `backtest_report.md` | **Needs run** | `backtest_report.md` currently shows `NO_DATA` (`0 / 0` evaluated events) |

### 1.2 Pre-Demo Warm-Up (Run 10 Minutes Before Viva)
1. **Confirm SQL migrations `009`, `010a`, `010`, `011` + `marathi_names.sql` + `demo_resources.sql`** have been executed in Supabase SQL Editor.
2. **Wake Render FastAPI** by opening `https://<render-url>/health` in a browser tab (prevents 30–50s free-tier cold start mid-demo).
3. **Verify `OTP_SMS_PROVIDER` / `ALERT_SMS_PROVIDER`:**
   - Use `demo` for rehearsal (amber OTP box visible on `/verify`, ₹0 SMS cost).
   - If demonstrating live Fast2SMS, set `SMS_ALLOWLIST` strictly to your team's 10-digit numbers so zero external numbers receive SMS.
4. *(Critical prerequisite)* Ensure `api/main.py:251` (`send_otp_sms`) bug is fixed before attempting live login!

---

## 2. Five-Minute Live Demo Script

| Time | Step | Actor / Account | Route / Action | What to Point Out |
| --- | --- | --- | --- | --- |
| **0:00–0:50** | **1. No-Login Public Portal** | Anonymous Citizen (Incognito) | Open `/public` → toggle `मराठी` / `English` → `/public/map` → `/public/shelters` → `/public/sos` | Cookie-free `?lang=mr|en`, 60s cached read-only views, browser-only Haversine shelter sorting (privacy note), Guest SOS `112` warning & abuse guards. |
| **0:50–1:40** | **2. Auth & Live Flood Simulation** | `admin@demo.com` (`admin`) | `/login` → `/verify` (2FA) → `/admin` → select `Mulshi` → click **Simulate critical flood** | Critical flood alert triggered, `alert_events` outbox consumed, real-time bell unread badge increments, Marathi SMS preview `<= 70` Unicode units. |
| **1:40–2:30** | **3. Guest SOS & Officer Triage** | Test `officer` (Pune scope) | `/dashboard` (Verification Queue) → click **Verify** on Guest SOS → click **Create task** (`/dashboard/tasks/new`) | Officer sees `"Guest SOS (unverified)"` badge + callback phone; auto-suggestions recommend nearest team & open shelter in district. |
| **2:30–3:20** | **4. Field Responder Mobile Workflow** | `volunteer@demo.com` (`volunteer`) | `/dashboard/my-tasks` (narrow/mobile viewport `375px`) | Zero horizontal scroll; large touch buttons: **Accept** → **Start** → **Mark Done**; creator receives in-app notification & timeline updates. |
| **3:20–4:15** | **5. Shelter & Authority Approvals** | `shelter_manager` → `authority@demo.com` | `/dashboard/shelter-ops` (`+5` occupancy + supply request) → `/dashboard/authority` (**Approve** allocation) | Atomic SQL `FOR UPDATE` stock deduction + `audit_logs` occupancy history. |
| **4:15–5:00** | **6. Scoped RBAC & Audit Governance** | `admin@demo.com` | `/dashboard/users` → `/dashboard/users/[id]` → **Reveal** masked phone → `/admin` **Clear simulation** | Masked `******1234` phones, admin-only audited reveal, scope editor, last-admin protection, clean teardown leaving zero fake simulation rows. |

---

## 3. Screenshots Checklist for Project Report
1. `/public?lang=mr` & `/public?lang=en` (status freshness strip, critical banner, division risk counts).
2. `/public/map` (OSM basemap, Pune Division 5-district boundaries, risk circles, open shelter markers, tap detail drawer).
3. `/public/shelters` (nearest shelter distance sorting + privacy note) & `/public/sos` (Guest SOS form).
4. `/verify` (6-digit 2FA OTP entry + Demo OTP amber banner).
5. `/dashboard` (Officer verification queue / Overview 58×6 stats & top 10 risks).
6. `/dashboard/map` (authenticated full map with incidents, USGS earthquakes, teams, and district drawer).
7. `/dashboard/alerts` (Marathi SMS preview with Unicode unit counter `<= 70`).
8. `/dashboard/tasks` (Kanban Board + overdue highlight) & `/dashboard/my-tasks` at `375px` mobile width.
9. `/dashboard/shelter-ops` (occupancy bar + quick `+/-` + log) & `/dashboard/rescue-ops`.
10. `/dashboard/users` (masked phones + scope summary) & `/dashboard/users/[id]` (role/scope/audit history).

---

## 4. College Report Section-to-Repo Mapping (`verified`)

| Report Chapter | Supporting Repo Files / Evidence |
| --- | --- |
| **Introduction & Problem Statement** | `README.md`, `data/known_events.csv` (2014 Malin, 2019/2021 Kolhapur-Sangli floods) |
| **System Architecture & Stack** | `web/package.json`, `api/requirements.txt`, `render.yaml`, `.github/workflows/ingest.yml` |
| **Database & Schema Design** | `supabase/migrations/001`–`011`, `docs/PROJECT_ANALYSIS.md` ER diagram |
| **Authentication & Security** | `web/middleware.ts`, `web/lib/auth-server.ts`, `api/main.py` (`/otp/send`, `/otp/verify`), `009_public_views.sql` |
| **Role-Based Access & Scoping** | `010a_role_enum.sql`, `010_roles_permissions.sql`, `web/lib/permissions.ts`, `api/permissions.py`, `docs/ACCESS_CONTROL.md` |
| **Risk Prediction Methodology** | `api/prediction/config.py`, `api/prediction/scorers.py`, `api/prediction/features.py`, `api/prediction/engine.py` |
| **Alerting & Marathi Localization** | `api/alerts/__init__.py`, `api/alerts/messages.py`, `api/sms.py`, `supabase/seed/marathi_names.sql`, `web/lib/i18n-alerts.ts` |
| **Resource & Task Coordination** | `007_resources.sql`, `011_tasks.sql`, `web/app/api/incidents/[id]/suggestions/route.ts` |
| **Testing & Validation** | `tests/test_predictions.py`, `tests/test_public_portal.py`, `tests/test_rbac_phase_a.py`, `tests/test_roles_tasks.py`, `tests/test_alerts_sms.py` |

---

## 5. Honest Limitations to State Clearly
1. **Rule-Based Screening (`rules-v1`), Not Trained ML:** Scores use IMD-inspired rainfall thresholds (`api/prediction/config.py`) and heuristic basin/elevation weights rather than ML trained on local river gauge/dam release data.
2. **Dam Discharge Not Ingested:** Koyna, Khadakwasla, and Ujani reservoir release volumes are not fetched; flood risk relies on upstream ghat taluka rainfall (`+0.3 * upstream_ghat_rain_72h`).
3. **Earthquake Non-Predictive:** Earthquake scores reflect static seismic zones (`III`/`IV`) plus recent USGS tremors (`is_informational = true`).
4. **Historical Backtest Limitation:** `backtest.py` uses daily rainfall totals without soil moisture and relies on a perfect-forecast assumption; `backtest_report.md` currently shows `0/0` evaluated events until `backfill_history.py` is run.
5. **Academic Disclaimer:** Portal is not a 24×7 dispatch center; emergency notices direct citizens to **112**.

---

## 6. Live Demo Backup Plan (If Render Sleeps or Fast2SMS Fails)
- **If Render is sleeping (`503` on first click):** Wait 30–45 seconds while calling `GET /health` in a separate tab, then retry once.
- **If Fast2SMS credits run out or rate-limits (`429` / `502`):** Switch `OTP_SMS_PROVIDER=demo` and `ALERT_SMS_PROVIDER=demo` in Render Environment Variables (or local `api/.env`); `demo_code` will appear in the amber box on `/verify` and `sms_preview_mr` will still show on `/admin` and `/dashboard/alerts` without spending credits.
- **If live internet drops during demo:** Pre-capture screenshots (Checklist §3) and run local `uvicorn main:app` + `next dev` / `next start` against Supabase, or show `pytest -v` unit/integration tests demonstrating all offline assertions.

---

## 7. Likely Viva Questions & Grounded Answers (18 Q&As)

1. **Q: Why split the backend into FastAPI on Render and Next.js on Vercel instead of using only Next.js API routes?**  
   *A:* Two reasons (`api/main.py`, `README.md`): (1) `SUPABASE_SERVICE_KEY` stays strictly on the FastAPI backend and is never placed in Vercel (`web/` has zero service-role keys); (2) Python handles Open-Meteo/USGS batch ingestion, deterministic hazard scoring (`api/prediction/`), Fast2SMS dispatch (`api/sms.py`), and Supabase Admin session revocation cleanly.
2. **Q: How do Vercel API routes authenticate internal calls to FastAPI without exposing `SUPABASE_SERVICE_KEY`?**  
   *A:* Next.js server routes verify the user via `getVerifiedUserContext()` and sign a short-lived HS256 JWT (`type: "internal_service"`, `sub: userId`) using shared `MFA_SECRET`, passed in `X-Internal-Token` (`web/lib/api-url.ts`, `api/main.py:_verify_internal_token`).
3. **Q: How is 2FA OTP stored and verified securely?**  
   *A:* `api/main.py` generates a 6-digit code with `secrets.randbelow(1_000_000)`, stores only its HMAC-SHA256 hash (`hash_code`) in `otp_codes` with a 5-minute TTL, max 3 wrong attempts, max 3 sends/hour (`>=60s` cooldown), single-use locking, and compares with `hmac.compare_digest`.
4. **Q: What prevents someone from bypassing 2FA by copying a Supabase session cookie?**  
   *A:* `web/middleware.ts` checks BOTH `supabase.auth.getUser()` AND an `httpOnly`, `sameSite=lax` HS256 JWT cookie named `mfa` (`type === "mfa"`, `sub === user.id`, 8h expiry) before allowing any `/dashboard/*` or `/admin/*` request.
5. **Q: How do you prevent client-side role spoofing?**  
   *A:* Roles are never read from cookies, headers, or request bodies; `middleware.ts`, `getVerifiedUserContext()`, FastAPI `_load_actor_context()`, and Postgres `get_my_role()`/`has_permission()` always read `role` and `is_active` directly from `public.profiles`.
6. **Q: Why is `010a_role_enum.sql` separate from `010_roles_permissions.sql`?**  
   *A:* PostgreSQL rejects referencing newly added `ALTER TYPE ... ADD VALUE` enum labels inside the same uncommitted transaction block (`55P04`), so adding `'officer'`, `'shelter_manager'`, and `'rescue_manager'` is isolated in `010a_role_enum.sql` first.
7. **Q: How is the `/public` portal protected from exposing citizen PII?**  
   *A:* `009_public_views.sql` grants `anon` `SELECT` **only** on 6 curated views (`public_risk_latest`, `public_alerts_active`, `public_shelters`, `public_incidents_verified`, `public_weather_latest`, `public_status`). `public_incidents_verified` restricts to `verified`/`in_progress`, excludes `is_guest`, rounds `lat`/`lon` to 2 decimals (~1.1 km), and omits titles, descriptions, photos, and reporter IDs.
8. **Q: How do you prevent Guest SOS spam on `/public/sos` without forcing login?**  
   *A:* Multi-layered defense (`api/public/sos/route.ts` + `api/main.py:/internal/public/sos`): hidden honeypot field (silent drop), HTML tag stripping & URL regex rejection, optional Cloudflare Turnstile verification, salted SHA-256 `ip_hash` rate limits (`3/hr`, `10/day` in `sos_rate_events`), and a `100/hr` global circuit breaker (`503`).
9. **Q: How does the "Find nearest shelter" button on `/public/shelters` preserve location privacy?**  
   *A:* `PublicSheltersView` calls `navigator.geolocation.getCurrentPosition` and computes `haversineKm()` strictly in client React state (`web/components/public/public-shelters-view.tsx`); visitor coordinates are never sent in any API call or stored.
10. **Q: Why use `alert_events` as an outbox instead of sending SMS directly inside `engine.py`?**  
    *A:* Decoupling prediction scoring from alert delivery keeps scoring deterministic and idempotent (`api/prediction/engine.py` queues `alert_events` only on `high`/`critical`), while `api/alerts/__init__.py` handles 12-hour cooldowns, risk escalations, multi-hazard grouping, and allowlists independently.
11. **Q: Why is a Marathi SMS limited to 70 characters while English allows 160?**  
    *A:* Standard GSM-7 ASCII fits 160 characters per single SMS segment, whereas Marathi/Devanagari requires UCS-2/UTF-16 encoding, which allows 70 characters (units) per single SMS segment (`api/alerts/messages.py:MARATHI_SMS_MAX_UNITS = 70`).
12. **Q: How do you ensure Fast2SMS costs stay controlled during college demos?**  
    *A:* `api/sms.py` supports `OTP_SMS_PROVIDER=demo` / `ALERT_SMS_PROVIDER=demo` defaults plus `SMS_ALLOWLIST` (when set, real `bulkV2` requests are sent ONLY to allowlisted 10-digit team numbers, skipping all others cleanly).
13. **Q: How does the flood scorer model upstream river propagation in Pune Division?**  
    *A:* In `api/prediction/features.py` & `scorers.py`, `score_flood` checks if a taluka lies in `Krishna`, `Koyna`, `Panchganga`, or `Warna` basins and adds `0.3 * max_upstream_ghat_rain_72h`, plus a `1.15x` multiplier when `soil_moisture > 0.35`.
14. **Q: How do you prevent race conditions when deducting relief stock or updating shelter occupancy?**  
    *A:* `007_resources.sql` and `010_roles_permissions.sql` execute `allocate_resource` and `adjust_shelter_occupancy` inside `SECURITY DEFINER` PostgreSQL functions using `SELECT ... FOR UPDATE` row locks before validating bounds/stock and updating tables atomically.
15. **Q: How is the task workflow (`assigned -> accepted -> in_progress -> done`) enforced?**  
    *A:* Direct client `INSERT`/`UPDATE`/`DELETE` on `tasks` and `task_events` are revoked (`011_tasks.sql`). All transitions pass through `transition_task_status_guarded()`, which forbids skipping steps, moving backward, blocking without a `blocked_reason`, or editing tasks assigned to someone else.
16. **Q: What happens immediately when an admin or authority suspends a staff member?**  
    *A:* `api/users.py` updates `profiles.is_active = false`, writes `audit_logs`, and revokes active Supabase sessions (`sb.auth.admin.sign_out`); `middleware.ts`, `getVerifiedUserContext()`, and `/otp/send` all reject `is_active === false` with sign-out / `403`.
17. **Q: How is the permission matrix kept consistent across database, backend, and frontend?**  
    *A:* Defined in three mirrored places — `role_permissions` seed in `010_roles_permissions.sql`, `ROLE_PERMISSIONS` in `web/lib/permissions.ts`, and `ROLE_PERMISSIONS` in `api/permissions.py` — and verified by `tests/test_rbac_phase_a.py::test_permission_matrix_identical_across_sql_ts_py`.
18. **Q: How did you verify guest vs verified incident isolation on the database?**  
    *A:* `tests/test_public_portal.py::test_live_supabase_anon_views_if_deployed` queries live Supabase using only `NEXT_PUBLIC_SUPABASE_ANON_KEY`, asserting HTTP `200` on all 6 `public_*` views and empty/denied responses on private base tables (`profiles`, `incidents`, `otp_codes`, `audit_logs`, etc.).
