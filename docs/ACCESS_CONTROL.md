# DisasterOps — Access Control & Security Enforcement Audit

**Confidence Key:** `verified` (directly verified in SQL policies, middleware, API routes, and components), `partially verified` (enforced in code, pending live DB migration `010a`/`010`/`011` execution).

---

## 1. Role Hierarchy & Assignment Model (`verified`)

DisasterOps defines **7 roles** in `public.user_role` (`001_auth.sql` + `010a_role_enum.sql`, mirrored in `web/lib/permissions.ts` and `api/permissions.py`):

| Role | Rank | Scope Model | How Assigned |
| --- | --- | --- | --- |
| `admin` | 5 | **Global** (all 5 districts, 58 talukas; requires no `staff_scopes` rows) | Seeded (`seed_demo.py`) / SQL or promoted by existing `admin` with `"MAKE ADMIN"` typed confirmation (`/api/users/[id]/role`) |
| `authority` | 4 | **District(s)** via `staff_scopes` *(legacy fallback: global if 0 `staff_scopes` rows)* | Assigned by `admin` only (`can_manage_role`) |
| `officer` | 3 | **District(s) / Taluka(s)** via `staff_scopes` | Promoted by `admin` or in-scope `authority` |
| `shelter_manager` | 2 | **Shelter(s)** (or District/Taluka) via `staff_scopes` | Promoted by `admin` or in-scope `authority` |
| `rescue_manager` | 2 | **Rescue Team(s)** (or District/Taluka) via `staff_scopes` | Promoted by `admin` or in-scope `authority` |
| `volunteer` | 1 | Assigned tasks / `team_members` / home taluka | Promoted by `admin` or in-scope `authority` |
| `citizen` | 0 | Personal (`auth.uid()`) | Default assigned by `handle_new_user()` trigger on `/register` (`008_alerts.sql`) |

**Key Rules (`verified`):**
- Nobody can change their own role (`api/users.py:553`).
- Nobody can grant a role equal to or above their own (`ROLE_RANK`: `authority` cannot grant `authority` or `admin`).
- Last active `admin` cannot be demoted or suspended (`409 Conflict`, `api/users.py:595, 748`).
- Account suspension (`profiles.is_active = false`) revokes Supabase sessions via `auth.admin.sign_out()`, blocks `/otp/send` (`403`), signs out on next `middleware.ts` request, and returns `null` from `getVerifiedUserContext()`.

---

## 2. Permission Matrix & Enforcement Map

Cell values: **Allowed** | **Allowed (own only)** | **Allowed (in scope)** | **Denied**

| Operation | `citizen` | `volunteer` | `shelter_manager` | `rescue_manager` | `officer` | `authority` | `admin` | Enforcement Layers | Mismatch / Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| View `/public/*` portal | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Middleware bypass, `anon` SELECT views (`009`) | Safe read-only views; zero PII (`verified`) |
| Register account (`/register`) | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | `/api/auth/register`, `handle_new_user()` | Always forces initial role `'citizen'` (`verified`) |
| Guest SOS (`/public/sos`) | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | `/api/public/sos`, FastAPI `/internal/public/sos` | IP-hash limits + circuit breaker (`verified`) |
| Report incident (`/dashboard/incidents/new`) | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | API `incidents/route.ts`, RLS `reporter_id = auth.uid()` | Photo bucket public read (`002_core.sql:323`) |
| View own incidents | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | API + RLS `reporter_id = auth.uid()` | Complete (`verified`) |
| View all incidents (incl. Guest SOS) | Denied | Denied *(non-guest only)* | Allowed (in scope, non-guest) | Allowed (in scope, non-guest) | Allowed (in scope) | Allowed (in scope) | Allowed | RLS (`010`), API `incidents/route.ts` | **Clean** (`010` hides `is_guest` from volunteers/managers) |
| Verify / reject incident & status change | Denied | Denied | Denied | Denied | Allowed (in scope) | Allowed (in scope) | Allowed | API `incidents/[id]/route.ts`, RLS (`010`) | Verified end-to-end (`verified`) |
| View weather (`/dashboard/weather`) | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Middleware (`mfa` + `is_active`), RLS `USING (true)` | Open to all authenticated users (`verified`) |
| View predictions (`/dashboard/predictions`) | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Allowed | Middleware (`mfa` + `is_active`), RLS `USING (true)` | `predictions_latest` uses `security_invoker = true` (`verified`) |
| Run predictions (`/api/predictions/run`) | Denied | Denied | Denied | Denied | Denied | Denied | Allowed | Middleware, Next API, FastAPI `/predict/run-admin` | **FLAG:** FastAPI `engine.py:343` checks `role != "admin"` without `is_active` check (`verified`) |
| Export history CSV (`/api/history/export`) | Denied | Denied | Denied | Denied | Allowed | Allowed | Allowed | API `hasPermission(ctx, "incidents.view_all")` | Officers inherit export via `incidents.view_all` (`verified`) |
| View / preview alerts (`/dashboard/alerts`) | Denied *(own taluka only)* | Denied *(own taluka only)* | Denied *(own taluka only)* | Denied *(own taluka only)* | Denied *(own taluka only)* | Allowed | Allowed | Middleware, API `alerts.create`, RLS `alerts` | Note: `alerts` RLS grants global SELECT on `alerts.create` (`010`) |
| Broadcast / cancel alerts | Denied | Denied | Denied | Denied | Denied | Allowed | Allowed | Middleware, API `alerts.send`, FastAPI `_require_role` | **FLAG:** FastAPI `api/alerts/__init__.py:101` checks `_require_role` without checking `is_active` directly (`verified`) |
| Manage shelters (edit/amenities/status) | Denied | Denied | Allowed (in scope) | Denied | Denied | Allowed (in scope) | Allowed | API `shelters/[id]/route.ts`, RLS `in_scope_shelter` | Note `/dashboard/shelters` view is visible to all; mutations scoped (`verified`) |
| Update shelter occupancy (+/-) | Denied | Denied | Allowed (in scope) | Denied | Denied | Allowed (in scope) | Allowed | API `shelters/[id]/occupancy`, SQL RPC `adjust_shelter_occupancy` | Atomic lock + `audit_logs` (`010`) (`verified`) |
| Manage resource stock (`/api/resources`) | Denied | Denied | Denied | Denied | Denied | Allowed (in scope) | Allowed | API `resources/route.ts`, RLS `in_scope_taluka` | Clean (`verified`) |
| Request resource / team allocation | Denied | Denied | Allowed (in scope) | Allowed (in scope) | Allowed (in scope) | Allowed (in scope) | Allowed | API `allocations/route.ts`, RLS `010` | Forced `status='requested'` for non-approvers (`verified`) |
| Approve / cancel allocations | Denied | Denied | Denied | Denied | Denied | Allowed (in scope) | Allowed | SQL RPC `advance_allocation_status` (`007`) | **FLAG:** `007_resources.sql:445` `_assert_caller_role` was NOT updated in `010` to check `in_scope_taluka`, relying on API/RLS (`verified`) |
| Manage rescue teams & members | Denied | Denied | Denied | Allowed (in scope) | Denied | Allowed (in scope) | Allowed | API `teams/[id]*`, RLS `in_scope_team` | Clean (`verified`) |
| Assign rescue teams to incidents | Denied | Denied | Denied | Allowed (in scope) | Allowed (in scope) | Allowed (in scope) | Allowed | API `allocations`, RLS, `tasks` RPC | Clean (`verified`) |
| Create tasks (`/dashboard/tasks/new`) | Denied | Denied | Allowed *(shelter_ops/supply_delivery in scope)* | Allowed *(rescue/medical in scope)* | Allowed (in scope) | Allowed (in scope) | Allowed | SQL RPC `create_task_guarded` (`011`), API `/api/tasks` | Enforced in DB + UI (`verified`) |
| Assign / reassign tasks | Denied | Denied | Allowed *(own shelter tasks)* | Allowed *(own team tasks)* | Allowed (in scope) | Allowed (in scope) | Allowed | SQL RPC `assign_task_guarded` (`011`) | Assignee pool validated to district (`verified`) |
| Update own / team task status | Denied | Allowed (own) | Allowed (own) | Allowed (own) | Denied *(cancel/reassign only)* | Allowed *(cancel/own)* | Allowed *(cancel/own)* | SQL RPC `transition_task_status_guarded` (`011`) | Forward-only (`assigned->accepted->in_progress->done`), `blocked` requires reason (`verified`) |
| View staff directory (`/dashboard/users`) | Denied | Denied | Denied | Denied | Allowed (in scope, read-only) | Allowed (in scope) | Allowed | Middleware, API `/api/users`, FastAPI `users.py` | Exception: `officer` permitted read-only despite not holding `users.view` (`verified`) |
| Change roles / assign scopes / suspend | Denied | Denied | Denied | Denied | Denied | Allowed (in scope, `< authority`) | Allowed | API `/api/users/[id]/*`, FastAPI `users.py` | Audit log + reason required; session revoked (`verified`) |
| Reveal unmasked user phone | Denied | Denied | Denied | Denied | Denied | Denied | Allowed | API `reveal-phone`, FastAPI `users.py` (`actor["role"] == "admin"`) | Audited (`user.phone_revealed`) (`verified`) |
| View audit logs (`/dashboard/users/[id]`, SQL) | Denied | Denied | Denied | Denied | Denied *(user detail shows none)* | Denied *(user detail redacted)* | Allowed | RLS `has_permission('audit.view')`, `users.py` | **FLAG:** `users.py:451` returns target user's recent `audit_logs` to `authority`/`officer` reading `/dashboard/users/[id]`, even though `audit.view` is `admin`-only (`verified`) |
| View ingestion runs (`/ingest/status`, `/admin`) | Denied | Denied | Denied | Denied | Denied | Allowed *(FastAPI)* | Allowed | Next `/admin` (`admin` only); FastAPI `/ingest/status` (`authority`/`admin`) | **FLAG:** `api/ingest.py:471` lacks `is_active` check (`verified`) |
| Simulate flood / clear simulation (`/admin`) | Denied | Denied | Denied | Denied | Denied | Denied | Allowed | Middleware, API `/api/admin/simulate`, FastAPI `_require_role("admin")` | Clean (`verified`) |

### Summary of UI-Only / Policy Disagreements (`verified`)
1. **No operation is protected solely in the UI**, because all mutating Next.js routes call `getVerifiedUserContext()` + permission/scope checks or `SECURITY DEFINER` SQL functions.
2. **Three Backend/RLS vs Matrix discrepancies found:**
   - **Discrepancy 1 (`api/ingest.py:471`, `api/prediction/engine.py:343`, `api/alerts/__init__.py:101`):** Direct FastAPI endpoints check `profiles.role` without checking `profiles.is_active` (suspended users whose Supabase access token has not expired could invoke them directly if bypassing Vercel).
   - **Discrepancy 2 (`007_resources.sql` RPCs vs `010_roles_permissions.sql`):** `010` updated `adjust_shelter_occupancy()` for `shelter_manager` + scope, but left `allocate_resource`, `approve_shelter_allocation`, `approve_team_allocation`, and `cancel_allocation` using `_assert_caller_role(ARRAY['authority', 'admin'])` without district `in_scope_taluka` checks inside Postgres.
   - **Discrepancy 3 (`api/users.py:451` vs `ROLE_PERMISSIONS`):** `authority` (and `officer`) can view target-scoped audit history on `/dashboard/users/[id]` via service-role FastAPI even though `audit.view` is `admin`-only in `ROLE_PERMISSIONS`.
   - **Discrepancy 4 (`web/app/api/map/route.ts:44`):** Returns shelter `contact_phone` to authenticated citizens, unlike `/public/shelters`.

---

## 3. Role-to-Page Map & Sidebar Visibility (`verified`)

Derived from `web/lib/rbac.ts` (`ROUTE_PERMISSIONS`) and `web/components/dashboard-nav.tsx` (`NAV_GROUPS`):

| Route | `citizen` | `volunteer` | `shelter_manager` | `rescue_manager` | `officer` | `authority` | `admin` | Sidebar Group |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/public/*` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | *(Public Portal)* |
| `/dashboard` | Yes | Yes | Yes | Yes | Yes *(+ Verify Queue)* | Yes | Yes | Overview |
| `/dashboard/my-tasks` | No | Yes | Yes | Yes | Yes | Yes | Yes | Overview |
| `/dashboard/authority` | No | No | No | No | No | Yes | Yes | Overview |
| `/dashboard/map`, `/predictions`, `/weather`, `/history`, `/notifications` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Monitor |
| `/dashboard/incidents*`, `/dashboard/shelters` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Respond |
| `/dashboard/tasks` (Board) | No | No | No | No | Yes | Yes | Yes | Respond |
| `/dashboard/tasks/new` | No | No | Yes | Yes | Yes | Yes | Yes | *(Link from Incidents/Shelters/Teams)* |
| `/dashboard/tasks/[id]` | No | Yes | Yes | Yes | Yes | Yes | Yes | *(Link from Board/My Tasks)* |
| `/dashboard/shelter-ops` | No | No | Yes | No | No | Yes | Yes | Respond |
| `/dashboard/rescue-ops` | No | No | No | Yes | No | Yes | Yes | Respond |
| `/dashboard/resources`, `/dashboard/allocations` | No | Yes | Yes | Yes | Yes | Yes | Yes | Respond |
| `/dashboard/teams`, `/dashboard/rescue` | No | Yes | No | Yes | Yes | Yes | Yes | Respond |
| `/dashboard/alerts` | No | No | No | No | No | Yes | Yes | Manage |
| `/dashboard/users*` | No | No | No | No | Yes *(read-only)* | Yes | Yes | Manage |
| `/admin`, `/dashboard/admin` | No | No | No | No | No | No | Yes | Manage |
| `/dashboard/help/roles` | No | Yes | Yes | Yes | Yes | Yes | Yes | Manage |
| `/dashboard/settings` | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Manage |

---

## 4. A Day in the Life — Workflows by Role (`verified`)

### Citizen
1. Visits `/public?lang=mr` (no login) to check division risk status, alerts, and open shelters.
2. Needs to submit an urgent issue without an account → uses `/public/sos`, picks taluka/GPS, submits Guest SOS.
3. For tracked reporting, registers at `/register` (`+91` phone + home taluka + Marathi/English).
4. Signs in at `/login` + enters 6-digit SMS OTP at `/verify`.
5. Checks personal alerts on `/dashboard/notifications` and updates SMS/language opt-ins on `/dashboard/settings`.
6. Submits a tracked incident with photo at `/dashboard/incidents/new` and monitors status updates on `/dashboard/incidents`.

### Volunteer
1. Signs in via `/login` + `/verify` and opens `/dashboard/my-tasks` on mobile (`375px`).
2. Sees tasks assigned personally or to their rescue team (`team_members`).
3. Taps **Accept** (`assigned -> accepted`), then **Start** (`accepted -> in_progress`).
4. Uses `/dashboard/rescue` for legacy team allocation progress (`approved -> dispatched -> delivered`).
5. If blocked on site, taps **Mark Blocked** and enters a mandatory reason (`blocked_reason`).
6. Once unblocked and finished, taps **Resume** → **Mark Done** (triggering creator notification).

### Shelter Manager
1. Opens `/dashboard/shelter-ops` showing only assigned shelters in `staff_scopes`.
2. Adjusts occupancy using quick `-5 / -1 / +1 / +5` buttons with a short note (calls `adjust_shelter_occupancy` atomically).
3. Toggles shelter amenities (`has_food`, `has_water`, `has_medical`) and status (`open` / `near_full` / `full` / `closed`).
4. Submits a pending supply request (`POST /api/allocations`) linked to an active incident in scope.
5. Creates shelter-specific tasks (`shelter_ops` or `supply_delivery` via `/dashboard/tasks/new`).
6. Works through assigned tasks in `/dashboard/my-tasks` and reviews the shelter occupancy log.

### Rescue Manager
1. Opens `/dashboard/rescue-ops` displaying only rescue teams inside their scope.
2. Updates team availability (`available` / `deployed` / `off_duty`) and last known `lat/lon` (`PATCH /api/teams/[id]`).
3. Adds or removes scope-matched volunteers in the team roster (`/api/teams/[id]/members`).
4. Deploys a team to an active incident (`POST /api/allocations`, `kind='team'`).
5. Creates `rescue` or `medical` tasks for their teams and assigns volunteers.
6. Tracks team task execution via `/dashboard/tasks/[id]` and `/dashboard/my-tasks`.

### Field Officer (`officer`)
1. Opens `/dashboard` and immediately sees the **Verification Queue** (oldest-first `reported` + Guest SOS incidents in their district scope).
2. Reviews details (including `Guest SOS (unverified)` badge & callback phone on `/dashboard/incidents/[id]`) and clicks **Verify** or **Reject**.
3. Clicks **Create task** on a verified incident, reviewing auto-suggested nearest teams, shelters, and stock.
4. Assigns tasks to volunteers/managers in their district and monitors `/dashboard/tasks` (Board/List + overdue filter).
5. Looks up district staff on `/dashboard/users` (read-only, phones masked).
6. Requests supplies or assigns rescue teams to incidents while awaiting Authority approval on stock allocations.

### Authority
1. Opens `/dashboard/authority` (Command Center) to review district scope, pending allocation approvals, pending `alert_events`, and overdue tasks.
2. Approves or cancels supply/team/shelter allocation requests (`PATCH /api/allocations/[id]`), atomically deducting depot stock.
3. Broadcasts manual Marathi/English alerts or cancels active alerts on `/dashboard/alerts`.
4. Promotes registered citizens/volunteers inside their district to `officer`, `shelter_manager`, or `rescue_manager` on `/dashboard/users/[id]` (with mandatory reason) and assigns `staff_scopes`.
5. Suspends departing staff inside their district (revoking active sessions immediately).
6. Reassigns or cancels stalled tasks across their district on `/dashboard/tasks`.

### Admin
1. Holds global scope across all 5 districts and all 20 permissions without `staff_scopes` rows.
2. Triggers weather predictions manually (`/api/predictions/run`) and runs/clears demo flood simulations on `/admin`.
3. Promotes `authority` users or grants `admin` (requires typing `MAKE ADMIN`) and views masked phones on `/dashboard/users` with audited **Reveal** (`POST /api/users/[id]/reveal-phone`).
4. Audits system changes directly in `audit_logs` (`audit.view`) and user detail timelines.
5. Oversees division-wide alerts, history exports, and cross-district task coordination.

---

## 5. End-to-End Scenario Walkthroughs (`verified`)

### (a) Flood Predicted → Alert → Response
1. **Trigger:** GitHub Actions runs `POST /ingest/run` (`X-Ingest-Secret`) → `api/ingest.py` fetches Open-Meteo 58 talukas → chains `run_predictions()`.
2. **Scoring & Outbox:** `score_flood` exceeds `high` (`>55`) or `critical` (`>80`); `engine.py` inserts `predictions` and queues `alert_events(status='pending')`.
3. **Dispatch:** `process_alert_events()` checks 12h cooldown, inserts `alerts`, creates `notifications(channel='in_app')` for users in affected talukas, and sends Marathi/English SMS via `api/sms.py` (for `critical` + `ALERT_SMS_PROVIDER=fast2sms`).
4. **Visibility:** Citizens see banner (`CriticalAlertBanner`) + `NotificationsBell`; unauthenticated citizens see active banner on `/public` (`public_alerts_active`).
5. **Response:** `authority` views pending items on `/dashboard/authority`, creates tasks on `/dashboard/tasks/new`, and approves resource allocations (`allocate_resource()`).

### (b) Citizen Incident Report → Verification → Task → Resolution
1. **Report:** Citizen uploads photo (`/api/incidents/upload`, magic-byte checked) and submits `/dashboard/incidents/new` → `POST /api/incidents` creates `incidents(status='reported')` + `audit_logs`.
2. **Verify:** Pune `officer` sees it in `/dashboard` **Verification Queue**, clicks **Verify** (`PATCH /api/incidents/[id]`) → `status='verified'`, inserts `incident_updates` + `audit_logs`.
3. **Task & Supply:** Officer clicks **Create task** → `/dashboard/tasks/new?incident_id=...` loads `/api/incidents/[id]/suggestions`, selects nearest team + shelter, calls `create_task_guarded` → notifies assignee (`notifications`).
4. **Field Execution:** Volunteer opens `/dashboard/my-tasks` → taps **Accept** → **Start** → **Mark Done** (`transition_task_status_guarded`) → logs `task_events` & notifies creator.
5. **Resolution:** Shelter manager logs intake on `/dashboard/shelter-ops` (`adjust_shelter_occupancy`) and requests supplies (`POST /api/allocations`); Authority approves on `/dashboard/authority`; Officer/Authority marks incident `resolved` on `/dashboard/incidents/[id]`.

### (c) Guest SOS Handling
1. **Submission:** Unauthenticated citizen submits `/public/sos` → `POST /api/public/sos` checks honeypot, strips HTML, rejects URLs, verifies optional Turnstile, computes salted SHA-256 `ip_hash`, and forwards to FastAPI `/internal/public/sos`.
2. **Abuse Guard & Storage:** FastAPI prunes `sos_rate_events >7d`, checks `>=100/hr` global breaker (`503`) and `3/hr` / `10/day` per-`ip_hash` (`429`), inserts `incidents(reporter_id=NULL, is_guest=true, status='reported', guest_contact_phone=...)`.
3. **Isolation:** `public_incidents_verified` excludes `is_guest = true` and `status = 'reported'`; `010` RLS hides guest rows from citizens and volunteers.
4. **Triage:** Scoped `officer`/`authority`/`admin` see `"Guest SOS (unverified)"` badge on `/dashboard/incidents` and callback phone on `/dashboard/incidents/[id]`, then verify/reject or create a task.

### (d) New Staff Member Onboarding with Scope
1. **Registration:** Candidate signs up normally at `/register` (`role = 'citizen'`, home taluka, `+91` phone).
2. **Search & Promotion:** `authority` (within district) or `admin` opens `/dashboard/users`, searches by name or phone, opens `/dashboard/users/[id]`, selects target role (e.g., `shelter_manager`), enters reason, submits `POST /api/users/[id]/role`.
3. **Audit & Notification:** `api/users.py` updates `profiles.role`, writes `audit_logs` (`before`/`after`, no phone), and creates an in-app notification (`"Your role was changed to shelter_manager."`).
4. **Scope Assignment:** Admin/Authority adds one or more rows on `/dashboard/users/[id]` (`shelter_id` or `district_id`) with reason (`POST /api/users/[id]/scopes`) → `staff_scopes` populated and audited.
5. **Access:** On next navigation, `middleware.ts` & `getVerifiedUserContext()` grant `/dashboard/shelter-ops` & `/dashboard/my-tasks` scoped strictly to assigned shelters.
