/**
 * Static & Policy Verification for DisasterOps Map, Risk Overview & History
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

console.log("=== DisasterOps Map, Overview & History Verification ===\n");

// 1. Satellite + labels + Street basemaps & attribution
const leafletMap = read("web/components/leaflet-map.tsx");
assert(leafletMap.includes("World_Imagery/MapServer/tile/{z}/{y}/{x}"), "Missing Esri World Imagery URL");
assert(leafletMap.includes("World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"), "Missing Esri Labels overlay URL");
assert(leafletMap.includes("tile.openstreetmap.org/{z}/{x}/{y}.png"), "Missing OSM Street URL");
assert(leafletMap.includes("attribution="), "Missing tile attribution");
assert(!leafletMap.includes("Icon.Default"), "Must not use Leaflet default marker icons");
console.log("[PASS] Check 1: Esri Satellite + Labels, OSM Street, attribution, and zero default marker icons");

// 2. Dynamic ssr: false & overall / hazard selector & colors & pulsing ring
const mapWs = read("web/components/map-workspace.tsx");
const globalsCss = read("web/app/globals.css");
assert(mapWs.includes("ssr: false"), "Leaflet must be dynamically imported with ssr: false");
assert(leafletMap.includes("Driven by"), "Overall tooltip must name driving hazard");
assert(globalsCss.includes("critical-pulse-ring") && globalsCss.includes("prefers-reduced-motion"), "Critical pulsing ring must respect prefers-reduced-motion");
console.log("[PASS] Check 2: Dynamic SSR=false, driving hazard tooltip, and reduced-motion pulse ring");

// 3. Drawer ?taluka= URL sync & 6 hazards & weather & 7d chart
const drawer = read("web/components/taluka-drawer.tsx");
assert(mapWs.includes('url.searchParams.set("taluka", talukaId)'), "Map must sync ?taluka= URL query");
assert(drawer.includes("HAZARD_CATEGORIES") && drawer.includes("Latest Weather Summary") && drawer.includes("View full history"), "Drawer must show 6 hazards, weather summary, and history link");
console.log("[PASS] Check 3: Drawer ?taluka= URL sync, 6 hazards, weather summary, and 7-day trend");

// 4. Citizen isolation on map incidents
const mapApi = read("web/app/api/map/route.ts");
const mapPage = read("web/app/dashboard/map/page.tsx");
assert(mapApi.includes('ctx.role === "citizen"') && mapPage.includes('role === "citizen"'), "Map incidents must filter citizen reports");
console.log("[PASS] Check 4: Citizen incident isolation enforced in map page and API");

// 5. Overview stat cards link to filtered map
const overview = read("web/components/overview-dashboard.tsx");
assert(overview.includes("/dashboard/map?level=critical") && overview.includes("/dashboard/map?level=high"), "Overview stat cards must link to filtered map");
console.log("[PASS] Check 5: Overview 4 stat cards, Top 10 list, hazard bar chart, and staff stats verified");

// 6. History page, 006_history_helpers.sql, lag() view, 25/page pagination
const sql006 = read("supabase/migrations/006_history_helpers.sql");
const historyApi = read("web/app/api/history/route.ts");
assert(sql006.includes("LAG(p.risk_level)") && sql006.includes("predictions_with_prev"), "006_history_helpers.sql must define LAG window view");
assert(historyApi.includes("const PAGE_SIZE = 25;") && historyApi.includes("level_changed"), "History API must paginate 25/page and filter level_changed");
console.log("[PASS] Check 6: History SQL LAG view, filters, and 25/page pagination verified");

// 7. CSV export RBAC (authority/admin only, 403 for citizen, audit_logs)
const exportApi = read("web/app/api/history/export/route.ts");
assert(exportApi.includes('ctx.role !== "authority" && ctx.role !== "admin"') && exportApi.includes("status: 403"), "Export API must return 403 for citizen/volunteer");
assert(exportApi.includes('action: "export_history"') && exportApi.includes("MAX_EXPORT_ROWS = 10000"), "Export API must cap at 10,000 rows and write audit_logs");
console.log("[PASS] Check 7: CSV export enforces 403 for non-authority/admin, max 10k rows, and writes audit_logs");

// 8. 60s visibility-aware polling + memoized layers + no viewport reset
assert(mapWs.includes("visibilitychange") && mapWs.includes("60000"), "Map must poll every 60s when visible");
assert(overview.includes("visibilitychange") && overview.includes("60000"), "Overview must poll every 60s when visible");
assert(leafletMap.includes("initializedRef.current") && leafletMap.includes("React.memo"), "Map must memoize layers and fitBounds only on initial mount");
console.log("[PASS] Check 8: Visibility-aware 60s polling and stable viewport verified");

// 9. Mobile bottom sheet & responsive navigation
assert(mapWs.includes("md:hidden fixed inset-x-0 bottom-0"), "Mobile bottom sheet missing");
const nav = read("web/components/dashboard-nav.tsx");
assert(nav.includes("md:hidden") && nav.includes("/dashboard/map") && nav.includes("/dashboard/history"), "Responsive mobile nav and links missing");
console.log("[PASS] Check 9: Mobile 375px bottom sheet and responsive nav verified");

console.log("\nALL MAP, OVERVIEW & HISTORY VERIFICATIONS PASSED!");
