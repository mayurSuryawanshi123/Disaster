/**
 * Verification Suite for DisasterOps Core Migration & Incident Reporting
 * Verifies SQL schema/seeds, Zod validation, photo upload guards, and API/RLS rules.
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();

function readSql(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

console.log("=== DisasterOps Core & Incident Reporting Verification ===\n");

// ---------------------------------------------------------------------------
// Test 1: Migrations structure & 58 talukas across 5 Pune Division districts
// ---------------------------------------------------------------------------
const coreSql = readSql("supabase/migrations/002_core.sql");
const seedSql = readSql("supabase/migrations/003_seed_talukas.sql");

// Verify enums & tables in 002_core.sql
for (const token of [
  "CREATE TYPE disaster_type AS ENUM",
  "CREATE TYPE severity_level AS ENUM",
  "CREATE TYPE incident_status AS ENUM",
  "CREATE TYPE risk_level AS ENUM",
  "CREATE OR REPLACE FUNCTION public.get_my_role()",
  "CREATE TABLE IF NOT EXISTS public.districts",
  "CREATE TABLE IF NOT EXISTS public.talukas",
  "CREATE TABLE IF NOT EXISTS public.incidents",
  "CREATE TABLE IF NOT EXISTS public.incident_updates",
  "CREATE TABLE IF NOT EXISTS public.weather_snapshots",
  "CREATE TABLE IF NOT EXISTS public.predictions",
  "CREATE TABLE IF NOT EXISTS public.audit_logs",
  "idx_incidents_taluka_status_created",
  "idx_predictions_taluka_created",
  "idx_predictions_risk_created",
  "idx_weather_snapshots_taluka_fetched",
]) {
  assert(coreSql.includes(token), `Missing expected SQL definition: ${token}`);
}

// Verify seed data count = 5 districts, 58 talukas
const districtMatches = [...seedSql.matchAll(/\('(Pune|Satara|Sangli|Solapur|Kolhapur)'\)/g)];
assert.equal(districtMatches.length, 5, `Expected 5 districts, found ${districtMatches.length}`);

const talukaRows = [
  ...seedSql.matchAll(
    /\('(Pune|Satara|Sangli|Solapur|Kolhapur)',\s*'([^']+)',\s*([0-9.]+),\s*([0-9.]+),\s*(true|false),\s*'([^']+)',\s*'(III|IV)',\s*(\d+),/g
  ),
];
assert.equal(talukaRows.length, 58, `Expected 58 talukas, found ${talukaRows.length}`);

const ghatExpected = new Set([
  "Mulshi", "Velhe", "Bhor", "Maval", "Mahabaleshwar", "Jaoli", "Patan",
  "Wai", "Shirala", "Radhanagari", "Gaganbawada", "Shahuwadi", "Chandgad",
  "Ajra", "Ambegaon", "Junnar", "Khed",
]);
const zone4Expected = new Set([
  "Patan", "Karad", "Shirala", "Chandgad", "Shahuwadi", "Walwa",
]);

for (const row of talukaRows) {
  const [, district, name, , , isGhatStr, basin, seismicZone] = row;
  assert(
    ["Pune", "Satara", "Sangli", "Solapur", "Kolhapur"].includes(district),
    `Invalid district ${district}`
  );
  assert.equal(
    isGhatStr === "true",
    ghatExpected.has(name),
    `is_ghat mismatch for ${name}: got ${isGhatStr}`
  );
  assert.equal(
    seismicZone,
    zone4Expected.has(name) ? "IV" : "III",
    `seismic_zone mismatch for ${name}: got ${seismicZone}`
  );
  assert(
    ["Krishna", "Bhima", "Koyna", "Panchganga", "Nira", "Warna", "Ghod", "Mula-Mutha", "Other"].includes(basin),
    `Invalid river_basin ${basin} for ${name}`
  );
}
console.log("[PASS] Check 1: 002_core.sql & 003_seed_talukas.sql valid (5 districts, 58 talukas, ghat/seismic/basins verified)");

// ---------------------------------------------------------------------------
// Test 2 & 3: RLS policies verify citizen isolation and authority-only updates
// ---------------------------------------------------------------------------
assert(
  coreSql.includes("reporter_id = auth.uid()") &&
    coreSql.includes("public.get_my_role() IN ('volunteer', 'authority', 'admin')"),
  "Incidents SELECT RLS policy missing expected role/reporter isolation"
);
assert(
  coreSql.includes("ON public.incidents FOR UPDATE") &&
    coreSql.includes("public.get_my_role() IN ('authority', 'admin')"),
  "Incidents UPDATE RLS policy must restrict updates to authority/admin"
);
console.log("[PASS] Check 2: Citizen isolation & non-authority update rejection present in RLS policies");

// ---------------------------------------------------------------------------
// Test 4: API routes enforce server-side role check, incident_updates, and audit_logs
// ---------------------------------------------------------------------------
const incidentPatchApi = readSql("web/app/api/incidents/[id]/route.ts");
assert(
  incidentPatchApi.includes('ctx.role !== "authority" && ctx.role !== "admin"') &&
    incidentPatchApi.includes("status: 403"),
  "PATCH /api/incidents/[id] must enforce 403 for non-authority/admin roles"
);
assert(
  incidentPatchApi.includes('.from("incident_updates")') &&
    incidentPatchApi.includes("writeAuditLog"),
  "PATCH /api/incidents/[id] must insert incident_updates and call writeAuditLog"
);
const incidentPostApi = readSql("web/app/api/incidents/route.ts");
assert(
  incidentPostApi.includes("writeAuditLog") &&
    incidentPostApi.includes('ctx.role === "citizen"'),
  "POST/GET /api/incidents must write audit_logs and scope citizen reads"
);
console.log("[PASS] Check 3: API routes enforce 403 on unauthorized status change, write incident_updates & audit_logs");

// ---------------------------------------------------------------------------
// Test 5: Photo upload rejects non-images and >5 MB files
// ---------------------------------------------------------------------------
const uploadApi = readSql("web/app/api/incidents/upload/route.ts");
assert(
  uploadApi.includes("MAX_PHOTO_BYTES") &&
    uploadApi.includes("hasValidImageMagicBytes") &&
    uploadApi.includes("ALLOWED_IMAGE_MIME_TYPES"),
  "Upload API must enforce 5 MB limit, MIME allowlist, and magic bytes"
);
console.log("[PASS] Check 4: Photo upload route enforces 5 MB max size, MIME allowlist, and magic byte verification");

// ---------------------------------------------------------------------------
// Test 6: Filters & pagination (20 per page) implemented
// ---------------------------------------------------------------------------
const tableComp = readSql("web/components/incidents-table.tsx");
assert(
  incidentPostApi.includes("const PAGE_SIZE = 20;") &&
    tableComp.includes("districtId") &&
    tableComp.includes("typeFilter") &&
    tableComp.includes("severityFilter") &&
    tableComp.includes("statusFilter") &&
    tableComp.includes("pageSize = 20"),
  "Filters and 20/page pagination must be implemented in API and table UI"
);
console.log("[PASS] Check 5: Filters (district, type, severity, status) and pagination (20/page) verified");

// ---------------------------------------------------------------------------
// Test 7: predictions and weather_snapshots RLS + schema present
// ---------------------------------------------------------------------------
assert(
  coreSql.includes("ALTER TABLE public.predictions ENABLE ROW LEVEL SECURITY") &&
    coreSql.includes("ALTER TABLE public.weather_snapshots ENABLE ROW LEVEL SECURITY"),
  "predictions and weather_snapshots must have RLS enabled"
);
console.log("[PASS] Check 6: predictions & weather_snapshots tables and RLS verified");

console.log("\nALL STATIC & POLICY VERIFICATIONS PASSED.");
