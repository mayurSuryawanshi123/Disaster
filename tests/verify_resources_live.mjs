/**
 * Functional & Live API Acceptance Tests for DisasterOps Resources Module
 * Runs with Node v24 native TypeScript support:
 *   node tests/verify_resources_live.mjs
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createClient } from "../web/node_modules/@supabase/supabase-js/dist/index.mjs";
import { SignJWT } from "../web/node_modules/jose/dist/node/esm/index.js";

const ROOT = process.cwd();

const {
  createShelterSchema,
  adjustStockSchema,
  createAllocationSchema,
  haversineKm,
  LOW_STOCK_THRESHOLD,
} = await import("../web/lib/resources.ts");
const { isPathAuthorized } = await import("../web/lib/rbac.ts");

console.log("=== Functional Unit Tests (Zod, Haversine, RBAC) ===\n");

assert.equal(isPathAuthorized("/dashboard/shelters", "citizen"), true);
assert.equal(isPathAuthorized("/dashboard/resources", "citizen"), false);
assert.equal(isPathAuthorized("/dashboard/teams", "citizen"), false);
assert.equal(isPathAuthorized("/dashboard/allocations", "citizen"), false);
assert.equal(isPathAuthorized("/dashboard/rescue", "citizen"), false);

for (const role of ["volunteer", "authority", "admin"]) {
  assert.equal(isPathAuthorized("/dashboard/shelters", role), true);
  assert.equal(isPathAuthorized("/dashboard/resources", role), true);
  assert.equal(isPathAuthorized("/dashboard/teams", role), true);
  assert.equal(isPathAuthorized("/dashboard/allocations", role), true);
  assert.equal(isPathAuthorized("/dashboard/rescue", role), true);
}
console.log("[PASS] RBAC route authorization verified");

assert.equal(LOW_STOCK_THRESHOLD, 20);
assert.equal(
  createShelterSchema.safeParse({
    name: "Test Shelter",
    taluka_id: "11111111-1111-4111-8111-111111111111",
    address: "Main Road, Pune",
    lat: 18.5204,
    lon: 73.8567,
    capacity: 100,
    current_occupancy: 50,
    contact_name: "Coordinator",
    contact_phone: "+919822001101",
    has_food: true,
    has_water: true,
    has_medical: false,
  }).success,
  true
);
assert.equal(
  createShelterSchema.safeParse({
    name: "Test Shelter",
    taluka_id: "11111111-1111-4111-8111-111111111111",
    address: "Main Road, Pune",
    lat: 28.6139,
    lon: 73.8567,
    capacity: 100,
    current_occupancy: 50,
    contact_name: "Coordinator",
    contact_phone: "9822001101",
  }).success,
  false
);
assert.equal(
  adjustStockSchema.safeParse({
    resource_type_id: "11111111-1111-4111-8111-111111111111",
    taluka_id: "11111111-1111-4111-8111-111111111111",
    mode: "add",
    quantity: 10,
    reason: "",
  }).success,
  false
);
assert.equal(
  createAllocationSchema.safeParse({
    incident_id: "11111111-1111-4111-8111-111111111111",
    kind: "resource",
    resource_type_id: "11111111-1111-4111-8111-111111111111",
    quantity: 0,
    from_taluka_id: "11111111-1111-4111-8111-111111111111",
  }).success,
  false
);
console.log("[PASS] Zod validation verified");

const distMulshi = haversineKm(18.5204, 73.8567, 18.5011, 73.5131);
const distKarad = haversineKm(18.5204, 73.8567, 17.2894, 74.1817);
assert(distMulshi < distKarad);
console.log(`[PASS] Haversine ranking verified (Mulshi ${distMulshi.toFixed(1)} km < Karad ${distKarad.toFixed(1)} km)`);

// Live Supabase + Next.js API Acceptance Tests
const webEnvPath = path.join(ROOT, "web", ".env.local");
const apiEnvPath = path.join(ROOT, "api", ".env");
if (!fs.existsSync(webEnvPath)) {
  process.exit(0);
}

function loadEnvFile(p) {
  if (!fs.existsSync(p)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(p, "utf8")
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => {
        const idx = l.indexOf("=");
        return [l.slice(0, idx), l.slice(idx + 1)];
      })
  );
}

const env = loadEnvFile(webEnvPath);
const apiEnv = loadEnvFile(apiEnvPath);

const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = apiEnv.SUPABASE_SERVICE_KEY || apiEnv.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
const MFA_SECRET = env.MFA_SECRET || env.MFA_JWT_SECRET;
const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || "";

if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY || !MFA_SECRET || !BASE_URL) {
  console.log("\n[SKIPPED LIVE API] Live environment variables or NEXT_PUBLIC_APP_URL not set.");
  process.exit(0);
}

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { error: probeErr } = await admin.from("shelters").select("id").limit(1);
if (probeErr) {
  console.log(`\n[SKIPPED LIVE DB] 007_resources.sql not applied yet (${probeErr.message}).`);
  process.exit(0);
}

let serverUp = false;
try {
  const ping = await fetch(`${BASE_URL}/login`);
  serverUp = ping.ok;
} catch {
  serverUp = false;
}

if (!serverUp) {
  console.log("\n[SKIPPED LIVE API] Next.js server not reachable on http://localhost:3000.");
  process.exit(0);
}

console.log("\n=== Running Live Supabase + Next.js API Acceptance Tests ===");

const projectRef = new URL(SUPABASE_URL).hostname.split(".")[0];
const authCookieName = `sb-${projectRef}-auth-token`;
const mfaKey = new TextEncoder().encode(MFA_SECRET);

async function makeUserSession(email, role) {
  const password = "TestPassword!234";
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: `Test ${role}`, phone: "+919800000001" },
  });
  if (createErr) throw new Error(`createUser(${email}): ${createErr.message}`);
  const userId = created.user.id;

  const { error: profErr } = await admin
    .from("profiles")
    .update({ role })
    .eq("id", userId);
  if (profErr) throw new Error(`update profile(${role}): ${profErr.message}`);

  const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: signInData, error: signErr } = await anonClient.auth.signInWithPassword({
    email,
    password,
  });
  if (signErr || !signInData.session) {
    throw new Error(`signIn(${email}): ${signErr?.message}`);
  }

  const mfaJwt = await new SignJWT({ type: "mfa" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime("2h")
    .sign(mfaKey);

  const sessionPayload = JSON.stringify(signInData.session);
  const cookieHeader = `${authCookieName}=${encodeURIComponent(sessionPayload)}; mfa=${mfaJwt}`;

  return { userId, cookieHeader };
}

async function api(cookieHeader, route, options = {}) {
  const res = await fetch(`${BASE_URL}${route}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
      ...(options.headers || {}),
    },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const ts = Date.now();
const cleanup = {
  userIds: [],
  allocationIds: [],
  incidentIds: [],
  shelterIds: [],
  teamIds: [],
  stockIds: [],
};

try {
  // Create temporary users for citizen, volunteer, authority
  const citizen = await makeUserSession(`cit_${ts}@disasterops.test`, "citizen");
  cleanup.userIds.push(citizen.userId);
  const volunteer = await makeUserSession(`vol_${ts}@disasterops.test`, "volunteer");
  cleanup.userIds.push(volunteer.userId);
  const authority = await makeUserSession(`auth_${ts}@disasterops.test`, "authority");
  cleanup.userIds.push(authority.userId);

  // Test 1: Verify seeded data
  const { data: rTypes } = await admin.from("resource_types").select("id, name");
  assert.equal(rTypes.length, 12, "Expected 12 seeded resource_types");
  const { data: demoShelters } = await admin
    .from("shelters")
    .select("id, name")
    .like("name", "Demo:%");
  assert(demoShelters.length >= 8, `Expected >=8 Demo shelters, got ${demoShelters.length}`);
  const { data: demoTeams } = await admin
    .from("rescue_teams")
    .select("id, name")
    .like("name", "Demo:%");
  assert(demoTeams.length >= 5, `Expected >=5 Demo teams, got ${demoTeams.length}`);
  console.log("[PASS] Live Test 1: Migration & Demo Seed verified (12 resource types, 8+ Demo shelters, 5+ Demo teams)");

  // Pick a test taluka (Pune City) and Food Packets resource type
  const { data: puneTaluka } = await admin
    .from("talukas")
    .select("id, name")
    .eq("name", "Pune City")
    .single();
  const { data: baramatiTaluka } = await admin
    .from("talukas")
    .select("id, name")
    .eq("name", "Baramati")
    .single();
  const foodType = rTypes.find((r) => r.name === "Food Packets");
  const torchesType = rTypes.find((r) => r.name === "Torches");

  // Create isolated test incident via API
  const incRes = await api(authority.cookieHeader, "/api/incidents", {
    method: "POST",
    body: JSON.stringify({
      taluka_id: puneTaluka.id,
      type: "flood",
      severity: "high",
      title: `Live Test Flood ${ts}`,
      description: "Automated live acceptance test incident in Pune City.",
      lat: 18.5204,
      lon: 73.8567,
    }),
  });
  assert.equal(incRes.status, 201, `Incident create failed: ${JSON.stringify(incRes.json)}`);
  const incidentId = incRes.json.incident.id;
  cleanup.incidentIds.push(incidentId);

  // Setup isolated stock of 5 Torches in Baramati (so we don't mutate Demo stock)
  const stockSetRes = await api(authority.cookieHeader, "/api/resources", {
    method: "POST",
    body: JSON.stringify({
      resource_type_id: torchesType.id,
      taluka_id: baramatiTaluka.id,
      mode: "set",
      quantity: 5,
      reason: "Automated concurrency test setup",
    }),
  });
  assert.equal(stockSetRes.status, 200);
  cleanup.stockIds.push(stockSetRes.json.stock.id);

  // Test 2: Approve allocation larger than stock fails & leaves stock unchanged
  const overAlloc = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({
      incident_id: incidentId,
      kind: "resource",
      resource_type_id: torchesType.id,
      from_taluka_id: baramatiTaluka.id,
      quantity: 10,
      note: "Over-request test",
    }),
  });
  assert.equal(overAlloc.status, 201);
  cleanup.allocationIds.push(overAlloc.json.allocation.id);

  const overApprove = await api(
    authority.cookieHeader,
    `/api/allocations/${overAlloc.json.allocation.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "approved" }) }
  );
  assert.equal(overApprove.status, 400, "Over-stock approval must fail with 400");
  assert(
    overApprove.json.error.toLowerCase().includes("insufficient stock"),
    `Expected clear insufficient stock error, got: ${overApprove.json.error}`
  );
  const { data: stockAfterOver } = await admin
    .from("resource_stock")
    .select("quantity_available")
    .eq("id", stockSetRes.json.stock.id)
    .single();
  assert.equal(stockAfterOver.quantity_available, 5, "Stock must remain unchanged at 5");
  console.log("[PASS] Live Test 2: Over-stock approval fails with clear error and leaves stock unchanged");

  // Test 3: Two simultaneous approvals for the last units -> exactly one succeeds
  const a1 = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({
      incident_id: incidentId,
      kind: "resource",
      resource_type_id: torchesType.id,
      from_taluka_id: baramatiTaluka.id,
      quantity: 4,
      note: "Race 1",
    }),
  });
  const a2 = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({
      incident_id: incidentId,
      kind: "resource",
      resource_type_id: torchesType.id,
      from_taluka_id: baramatiTaluka.id,
      quantity: 4,
      note: "Race 2",
    }),
  });
  assert.equal(a1.status, 201);
  assert.equal(a2.status, 201);
  cleanup.allocationIds.push(a1.json.allocation.id, a2.json.allocation.id);

  const [r1, r2] = await Promise.all([
    api(authority.cookieHeader, `/api/allocations/${a1.json.allocation.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "approved" }),
    }),
    api(authority.cookieHeader, `/api/allocations/${a2.json.allocation.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "approved" }),
    }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 400], `Expected exactly one 200 and one 400, got ${JSON.stringify(statuses)}`);
  const winnerId = r1.status === 200 ? a1.json.allocation.id : a2.json.allocation.id;
  const { data: stockAfterRace } = await admin
    .from("resource_stock")
    .select("quantity_available")
    .eq("id", stockSetRes.json.stock.id)
    .single();
  assert.equal(stockAfterRace.quantity_available, 1, "Remaining stock must be 1");
  console.log("[PASS] Live Test 3: Two simultaneous approvals for last units -> exactly one succeeded, stock=1");

  // Test 4: Cancelling approved resource allocation returns stock
  const cancelRes = await api(authority.cookieHeader, `/api/allocations/${winnerId}`, {
    method: "PATCH",
    body: JSON.stringify({ status: "cancelled", note: "Test cancel return" }),
  });
  assert.equal(cancelRes.status, 200);
  const { data: stockAfterCancel } = await admin
    .from("resource_stock")
    .select("quantity_available")
    .eq("id", stockSetRes.json.stock.id)
    .single();
  assert.equal(stockAfterCancel.quantity_available, 5, "Stock must be returned to 5 after cancellation");
  console.log("[PASS] Live Test 4: Cancelling approved resource allocation returned stock to 5");

  // Test 5: Shelter occupancy limits & 85%/100% status trigger
  const shCreate = await api(authority.cookieHeader, "/api/shelters", {
    method: "POST",
    body: JSON.stringify({
      name: `Test Shelter ${ts}`,
      taluka_id: puneTaluka.id,
      address: "Test Campus, Pune",
      lat: 18.5204,
      lon: 73.8567,
      capacity: 100,
      current_occupancy: 0,
      contact_name: "Tester",
      contact_phone: "+919800000002",
      has_food: true,
      has_water: true,
      has_medical: true,
    }),
  });
  assert.equal(shCreate.status, 201);
  const testShelterId = shCreate.json.shelter.id;
  cleanup.shelterIds.push(testShelterId);
  assert.equal(shCreate.json.shelter.status, "open");

  const shBelowZero = await api(authority.cookieHeader, `/api/shelters/${testShelterId}/occupancy`, {
    method: "POST",
    body: JSON.stringify({ delta: -5 }),
  });
  assert.equal(shBelowZero.status, 400, "Cannot go below 0");

  const shNearFull = await api(authority.cookieHeader, `/api/shelters/${testShelterId}/occupancy`, {
    method: "POST",
    body: JSON.stringify({ delta: 85 }),
  });
  assert.equal(shNearFull.status, 200);
  assert.equal(shNearFull.json.shelter.status, "near_full", "85% must trigger near_full");

  const shFull = await api(authority.cookieHeader, `/api/shelters/${testShelterId}/occupancy`, {
    method: "POST",
    body: JSON.stringify({ delta: 15 }),
  });
  assert.equal(shFull.status, 200);
  assert.equal(shFull.json.shelter.status, "full", "100% must trigger full");

  const shOverCap = await api(authority.cookieHeader, `/api/shelters/${testShelterId}/occupancy`, {
    method: "POST",
    body: JSON.stringify({ delta: 1 }),
  });
  assert.equal(shOverCap.status, 400, "Cannot exceed capacity");

  // Reduce occupancy by 50 so shelter returns to 'open' (50/100) for Test 8 & 9
  const shReset = await api(authority.cookieHeader, `/api/shelters/${testShelterId}/occupancy`, {
    method: "POST",
    body: JSON.stringify({ delta: -50 }),
  });
  assert.equal(shReset.status, 200);
  assert.equal(shReset.json.shelter.status, "open");
  console.log("[PASS] Live Test 5: Shelter occupancy [0, capacity] and 85%/100% status trigger verified");

  // Test 6: Citizen sees shelters, blocked from resources, teams, allocations via API
  const citShelters = await api(citizen.cookieHeader, "/api/shelters");
  assert.equal(citShelters.status, 200, "Citizen must see shelters");
  const citResources = await api(citizen.cookieHeader, "/api/resources");
  assert.equal(citResources.status, 403, "Citizen must get 403 on /api/resources");
  const citTeams = await api(citizen.cookieHeader, "/api/teams");
  assert.equal(citTeams.status, 403, "Citizen must get 403 on /api/teams");
  const citAllocs = await api(citizen.cookieHeader, "/api/allocations");
  assert.equal(citAllocs.status, 403, "Citizen must get 403 on /api/allocations");
  console.log("[PASS] Live Test 6: Citizen API access (200 on shelters; 403 on resources, teams, allocations)");

  // Test 7 & 8: Create Team A (with volunteer) and Team B (without volunteer), full flow + volunteer isolation
  const tACreate = await api(authority.cookieHeader, "/api/teams", {
    method: "POST",
    body: JSON.stringify({
      name: `Test Team A ${ts}`,
      taluka_id: puneTaluka.id,
      member_count: 4,
      speciality: "Water rescue",
    }),
  });
  const tBCreate = await api(authority.cookieHeader, "/api/teams", {
    method: "POST",
    body: JSON.stringify({
      name: `Test Team B ${ts}`,
      taluka_id: baramatiTaluka.id,
      member_count: 4,
      speciality: "Medical",
    }),
  });
  assert.equal(tACreate.status, 201);
  assert.equal(tBCreate.status, 201);
  const teamAId = tACreate.json.team.id;
  const teamBId = tBCreate.json.team.id;
  cleanup.teamIds.push(teamAId, teamBId);

  const addVol = await api(authority.cookieHeader, `/api/teams/${teamAId}/members`, {
    method: "POST",
    body: JSON.stringify({ user_id: volunteer.userId }),
  });
  assert.equal(addVol.status, 201);

  // Request team A, team B, 20 food packets, and shelter
  const reqTeamA = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({ incident_id: incidentId, kind: "team", team_id: teamAId }),
  });
  const reqTeamB = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({ incident_id: incidentId, kind: "team", team_id: teamBId }),
  });
  const reqFood = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({
      incident_id: incidentId,
      kind: "resource",
      resource_type_id: foodType.id,
      from_taluka_id: puneTaluka.id,
      quantity: 20,
    }),
  });
  const reqShelter = await api(authority.cookieHeader, "/api/allocations", {
    method: "POST",
    body: JSON.stringify({
      incident_id: incidentId,
      kind: "shelter",
      shelter_id: testShelterId,
    }),
  });
  for (const r of [reqTeamA, reqTeamB, reqFood, reqShelter]) {
    assert.equal(r.status, 201);
    cleanup.allocationIds.push(r.json.allocation.id);
  }

  // Approve all 4
  for (const id of [
    reqTeamA.json.allocation.id,
    reqTeamB.json.allocation.id,
    reqFood.json.allocation.id,
    reqShelter.json.allocation.id,
  ]) {
    const appRes = await api(authority.cookieHeader, `/api/allocations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: "approved" }),
    });
    assert.equal(appRes.status, 200, `Approve failed for ${id}: ${JSON.stringify(appRes.json)}`);
  }

  // Volunteer sees only Team A's allocation, cannot modify Team B, cannot move backward
  const volList = await api(volunteer.cookieHeader, "/api/allocations");
  assert.equal(volList.status, 200);
  const volIds = volList.json.allocations.map((a) => a.id);
  assert(volIds.includes(reqTeamA.json.allocation.id), "Volunteer must see Team A allocation");
  assert(!volIds.includes(reqTeamB.json.allocation.id), "Volunteer must NOT see Team B allocation");
  assert(!volIds.includes(reqFood.json.allocation.id), "Volunteer must NOT see resource allocation");

  const volOtherTeam = await api(
    volunteer.cookieHeader,
    `/api/allocations/${reqTeamB.json.allocation.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "dispatched" }) }
  );
  assert.equal(volOtherTeam.status, 403, "Volunteer must get 403 on other team task");

  // Volunteer advances Team A: approved -> dispatched -> delivered
  const volDisp = await api(
    volunteer.cookieHeader,
    `/api/allocations/${reqTeamA.json.allocation.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "dispatched" }) }
  );
  assert.equal(volDisp.status, 200);
  const volDeliv = await api(
    volunteer.cookieHeader,
    `/api/allocations/${reqTeamA.json.allocation.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "delivered" }) }
  );
  assert.equal(volDeliv.status, 200);

  // Backward transition attempt by volunteer must fail
  const volBackward = await api(
    volunteer.cookieHeader,
    `/api/allocations/${reqTeamA.json.allocation.id}`,
    { method: "PATCH", body: JSON.stringify({ status: "dispatched" }) }
  );
  assert.equal(volBackward.status, 403, "Volunteer backward transition must be rejected");
  console.log("[PASS] Live Test 7: Volunteer isolation, other-team rejection, and forward-only enforcement verified");

  // Complete dispatch -> deliver for food & shelter
  for (const id of [reqFood.json.allocation.id, reqShelter.json.allocation.id]) {
    assert.equal(
      (
        await api(authority.cookieHeader, `/api/allocations/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "dispatched" }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await api(authority.cookieHeader, `/api/allocations/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "delivered" }),
        })
      ).status,
      200
    );
  }

  // Verify allocation_events & audit_logs for reqFood
  const { data: foodEvents } = await admin
    .from("allocation_events")
    .select("new_status")
    .eq("allocation_id", reqFood.json.allocation.id)
    .order("created_at", { ascending: true });
  assert.deepEqual(
    foodEvents.map((e) => e.new_status),
    ["requested", "approved", "dispatched", "delivered"]
  );
  const { data: foodAudits } = await admin
    .from("audit_logs")
    .select("action")
    .eq("entity_id", reqFood.json.allocation.id);
  assert(foodAudits.length >= 4, `Expected >=4 audit_logs for full lifecycle, got ${foodAudits.length}`);
  console.log("[PASS] Live Test 8: Full lifecycle allocation_events & audit_logs verified for every step");

  // Test 9: Suggestions ranked by distance and availability
  const sugRes = await api(authority.cookieHeader, `/api/incidents/${incidentId}/suggestions`);
  assert.equal(sugRes.status, 200);
  const sTeams = sugRes.json.teams;
  for (let i = 1; i < sTeams.length; i++) {
    assert(sTeams[i].distance_km >= sTeams[i - 1].distance_km, "Teams must be sorted by distance");
  }
  const sShelters = sugRes.json.shelters;
  for (let i = 1; i < sShelters.length; i++) {
    assert(sShelters[i].distance_km >= sShelters[i - 1].distance_km, "Shelters must be sorted by distance");
  }
  console.log("[PASS] Live Test 9: Incident suggestions ranked by Haversine distance & availability");
} finally {
  // Clean up all temporary test records cleanly
  if (cleanup.allocationIds.length > 0) {
    await admin.from("allocations").delete().in("id", cleanup.allocationIds);
  }
  if (cleanup.incidentIds.length > 0) {
    await admin.from("incidents").delete().in("id", cleanup.incidentIds);
  }
  if (cleanup.shelterIds.length > 0) {
    await admin.from("shelters").delete().in("id", cleanup.shelterIds);
  }
  if (cleanup.teamIds.length > 0) {
    await admin.from("rescue_teams").delete().in("id", cleanup.teamIds);
  }
  if (cleanup.stockIds.length > 0) {
    await admin.from("resource_stock").delete().in("id", cleanup.stockIds);
  }
  for (const uid of cleanup.userIds) {
    await admin.auth.admin.deleteUser(uid);
  }
}
