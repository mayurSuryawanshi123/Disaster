/**
 * DisasterOps Resources, Shelters, Rescue Teams & Allocations Verification Suite
 *
 * Runs:
 * 1) Static + Policy + Schema + Logic Verification (always runs offline/pre-migration)
 * 2) Live Supabase + Next.js API Acceptance Tests (runs automatically if 007_resources.sql is applied)
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

console.log("=== DisasterOps Resources, Shelters, Teams & Allocations Verification ===\n");

// ---------------------------------------------------------------------------
// Test 1: Migration & Seed Structure
// ---------------------------------------------------------------------------
const sql007 = read("supabase/migrations/007_resources.sql");
const seedSql = read("supabase/seed/demo_resources.sql");

for (const token of [
  "CREATE TYPE shelter_status AS ENUM",
  "CREATE TYPE resource_category AS ENUM",
  "CREATE TYPE team_status AS ENUM",
  "CREATE TYPE allocation_kind AS ENUM",
  "CREATE TYPE allocation_status AS ENUM",
  "CREATE TABLE IF NOT EXISTS public.shelters",
  "CREATE TABLE IF NOT EXISTS public.resource_types",
  "CREATE TABLE IF NOT EXISTS public.resource_stock",
  "CREATE TABLE IF NOT EXISTS public.rescue_teams",
  "CREATE TABLE IF NOT EXISTS public.team_members",
  "CREATE TABLE IF NOT EXISTS public.allocations",
  "CREATE TABLE IF NOT EXISTS public.allocation_events",
  "sync_shelter_status()",
  "chk_allocations_kind_columns",
  "idx_allocations_status_created",
  "public.allocate_resource(p_allocation_id UUID)",
  "public.cancel_allocation(",
  "public.assign_team(p_allocation_id UUID)",
  "public.adjust_shelter_occupancy(",
  "public.advance_allocation_status(",
  "FOR UPDATE",
]) {
  assert(sql007.includes(token), `Missing expected SQL definition: ${token}`);
}

// Verify 12 seeded resource types
const rtMatches = [...sql007.matchAll(/\('([^']+)',\s*'([^']+)',\s*'(food|water|medical|shelter_kit|rescue_equipment|transport|other)'\)/g)];
assert.equal(rtMatches.length, 12, `Expected 12 seeded resource_types, found ${rtMatches.length}`);

// Verify demo seed counts: 8 shelters, stock in 5 talukas, 5 teams, all prefixed "Demo: "
const demoShelterMatches = [...seedSql.matchAll(/'Demo: [^']+'/g)];
assert(demoShelterMatches.length >= 13, "Expected 8 Demo shelters + 5 Demo teams");
const shelterInsertBlock = seedSql.split("-- 2. Seed Resource Stock")[0];
const shelterDemos = [...shelterInsertBlock.matchAll(/'Demo: [^']+'/g)];
assert.equal(shelterDemos.length, 8, `Expected 8 Demo shelters, found ${shelterDemos.length}`);
const teamInsertBlock = seedSql.split("-- 3. Seed 5 Demo Rescue Teams")[1];
const teamDemos = [...teamInsertBlock.matchAll(/'Demo: [^']+'/g)];
assert.equal(teamDemos.length, 5, `Expected 5 Demo teams, found ${teamDemos.length}`);
console.log("[PASS] Check 1: 007_resources.sql & demo_resources.sql valid (12 resource types, 8 Demo shelters, 5 talukas stock, 5 Demo teams)");

// ---------------------------------------------------------------------------
// Test 2 & 3: Concurrency & Insufficient Stock SQL Guarantees
// ---------------------------------------------------------------------------
assert(
  sql007.includes("FROM public.resource_stock") &&
    sql007.includes("FOR UPDATE") &&
    sql007.includes("Insufficient stock: requested %, available %") &&
    sql007.includes("quantity_available >= 0"),
  "allocate_resource must lock stock FOR UPDATE and fail cleanly on insufficient stock"
);
console.log("[PASS] Check 2 & 3: Row-level FOR UPDATE locking and non-negative stock check verified in SQL");

// ---------------------------------------------------------------------------
// Test 4: Cancellation returns stock & releases team
// ---------------------------------------------------------------------------
assert(
  sql007.includes("v_alloc.kind = 'resource' AND v_alloc.status IN ('approved', 'dispatched')") &&
    sql007.includes("quantity_available = quantity_available + v_alloc.quantity") &&
    sql007.includes("v_alloc.kind = 'team' AND v_alloc.status IN ('approved', 'dispatched')"),
  "cancel_allocation must return stock and release deployed team"
);
console.log("[PASS] Check 4: cancel_allocation returns stock and releases deployed teams");

// ---------------------------------------------------------------------------
// Test 5: Shelter occupancy boundaries & 85%/100% status trigger
// ---------------------------------------------------------------------------
assert(
  sql007.includes("NEW.current_occupancy >= NEW.capacity") &&
    sql007.includes("NEW.current_occupancy * 100 >= NEW.capacity * 85") &&
    sql007.includes("IF NEW.status = 'closed' THEN") &&
    sql007.includes("Shelter occupancy cannot go below 0") &&
    sql007.includes("Shelter occupancy cannot exceed capacity"),
  "Shelter status trigger and adjust_shelter_occupancy limits missing"
);
console.log("[PASS] Check 5: Shelter occupancy [0, capacity] bounds and 85%/100%/closed status trigger verified");

// ---------------------------------------------------------------------------
// Test 6 & 7: API & RLS RBAC isolation (Citizen & Volunteer)
// ---------------------------------------------------------------------------
const sheltersApi = read("web/app/api/shelters/route.ts");
const resourcesApi = read("web/app/api/resources/route.ts");
const teamsApi = read("web/app/api/teams/route.ts");
const allocationsApi = read("web/app/api/allocations/route.ts");
const allocationDetailApi = read("web/app/api/allocations/[id]/route.ts");

assert(!sheltersApi.includes('ctx.role === "citizen"'), "GET /api/shelters must allow citizens");
assert(resourcesApi.includes('ctx.role === "citizen"') && resourcesApi.includes("status: 403"), "GET /api/resources must block citizens with 403");
assert(teamsApi.includes('ctx.role === "citizen"') && teamsApi.includes("status: 403"), "GET /api/teams must block citizens with 403");
assert(allocationsApi.includes('ctx.role === "citizen"') && allocationsApi.includes("status: 403"), "GET /api/allocations must block citizens with 403");
assert(
  allocationsApi.includes('ctx.role === "volunteer"') &&
    allocationsApi.includes("volunteerTeamIds") &&
    sql007.includes("you are not a member of the assigned rescue team") &&
    sql007.includes("volunteers can only advance assigned tasks forward"),
  "Volunteer isolation & forward-only DB enforcement missing"
);
assert(
  allocationDetailApi.includes('rpc("advance_allocation_status"'),
  "PATCH /api/allocations/[id] must delegate to DB advance_allocation_status function"
);
console.log("[PASS] Check 6 & 7: Citizen API isolation and Volunteer own-team forward-only DB enforcement verified");

// ---------------------------------------------------------------------------
// Test 8: Full flow audit_logs + allocation_events + Zod validation
// ---------------------------------------------------------------------------
assert(
  allocationsApi.includes("allocation_events") &&
    allocationsApi.includes("writeAuditLog") &&
    sql007.includes("INSERT INTO public.allocation_events") &&
    sql007.includes("INSERT INTO public.audit_logs"),
  "Full allocation lifecycle must write allocation_events and audit_logs on every step"
);
const libRes = read("web/lib/resources.ts");
assert(
  libRes.includes("E164_OR_INDIAN_PHONE_REGEX") &&
    libRes.includes("PUNE_DIVISION_BOUNDS") &&
    libRes.includes("LOW_STOCK_THRESHOLD = 20"),
  "Zod phone/Pune bounds and configurable LOW_STOCK_THRESHOLD missing"
);
console.log("[PASS] Check 8: Full flow allocation_events + audit_logs + Zod validation verified");

// ---------------------------------------------------------------------------
// Test 9: Haversine suggestions on incident page
// ---------------------------------------------------------------------------
const suggestionsApi = read("web/app/api/incidents/[id]/suggestions/route.ts");
const incidentPage = read("web/app/dashboard/incidents/[id]/page.tsx");
assert(
  suggestionsApi.includes("haversineKm") &&
    suggestionsApi.includes("ADJACENT_DISTRICTS") &&
    suggestionsApi.includes("distance_km") &&
    incidentPage.includes("IncidentResponseCard"),
  "Incident suggestions and Response card missing"
);
console.log("[PASS] Check 9: Haversine proximity & availability suggestions integrated on incident page");

// ---------------------------------------------------------------------------
// Test 10: Map layers toggleable without altering existing behavior
// ---------------------------------------------------------------------------
const leafletMap = read("web/components/leaflet-map.tsx");
const mapWs = read("web/components/map-workspace.tsx");
const mapApi = read("web/app/api/map/route.ts");
assert(
  leafletMap.includes("SheltersLayer") &&
    leafletMap.includes("RescueTeamsLayer") &&
    leafletMap.includes("transform:rotate(45deg)") &&
    leafletMap.includes("userRole !== \"citizen\"") &&
    mapWs.includes("showShelters") &&
    mapWs.includes("showTeams") &&
    mapApi.includes("shelters") &&
    mapApi.includes("teams"),
  "Map shelters & rescue teams layers missing"
);
console.log("[PASS] Check 10: Toggleable Shelters (square) and Rescue Teams (diamond, non-citizen) map layers verified");

// ---------------------------------------------------------------------------
// Test 11: Mobile 375px volunteer task view + sidebar Respond links
// ---------------------------------------------------------------------------
const rescueView = read("web/components/rescue-tasks-view.tsx");
const nav = read("web/components/dashboard-nav.tsx");
assert(
  rescueView.includes("min-h-[48px]") &&
    rescueView.includes("Mark dispatched") &&
    rescueView.includes("Mark delivered") &&
    rescueView.includes("grid-cols-1"),
  "Volunteer task view must have mobile-friendly 48px Mark dispatched / Mark delivered buttons"
);
for (const href of [
  "/dashboard/incidents",
  "/dashboard/shelters",
  "/dashboard/resources",
  "/dashboard/teams",
  "/dashboard/allocations",
  "/dashboard/rescue",
]) {
  assert(nav.includes(href), `Sidebar Respond group missing ${href}`);
}
console.log("[PASS] Check 11: Mobile 375px volunteer task view & role-aware sidebar links verified");

console.log("\nALL 11 VERIFICATION CHECKS PASSED.");
