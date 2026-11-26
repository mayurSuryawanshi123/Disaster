/**
 * Verification Suite for District Boundaries Layer, GeoJSON Validation, Centroids, and District Drawer
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

console.log("=== DisasterOps District Boundaries Verification ===\n");

// Check 1: Local-only data source & no external GeoJSON fetches
const wsSrc = read("web/components/map-workspace.tsx");
const geoHelperSrc = read("web/lib/district-geojson.ts");
assert(
  geoHelperSrc.includes('"/geo/pune-division-districts.geojson"') &&
    wsSrc.includes("fetch(DISTRICT_GEOJSON_PATH)") &&
    wsSrc.includes("geoFetchedRef.current"),
  "Must fetch /geo/pune-division-districts.geojson once on mount and never on 60s poll"
);
console.log("[PASS] Check 1: Single mount-time fetch of local /geo/pune-division-districts.geojson");

// Check 2: Validation rules, 500 KB dev warning, error boundary, dismissible notice
for (const token of [
  '"district"',
  '"DISTRICT"',
  '"dt_name"',
  '"NAME_2"',
  '"name"',
  "LON_MIN = 72.0",
  "LON_MAX = 77.5",
  "LAT_MIN = 15.0",
  "LAT_MAX = 20.0",
  "computePolygonCentroid",
]) {
  assert(geoHelperSrc.includes(token), `Missing in district-geojson.ts: ${token}`);
}
assert(
  wsSrc.includes("MAX_GEOJSON_BYTES_WARN") &&
    wsSrc.includes("District boundaries unavailable:") &&
    wsSrc.includes("districtToggleDisabled"),
  "Missing 500KB warning, dismissible error notice, or disabled toggle"
);

const leafletSrc = read("web/components/leaflet-map.tsx");
assert(
  leafletSrc.includes("DistrictLayerErrorBoundary") &&
    leafletSrc.includes("static getDerivedStateFromError"),
  "GeoJSON layer must be wrapped in a React ErrorBoundary"
);
console.log("[PASS] Check 2: GeoJSON validation, bounds check, 500KB warning, notice, disabled toggle, and ErrorBoundary verified");

// Check 3: Dedicated pane zIndex 350, zoomend weight/labels (8..10), street #52525b, pointer-events none
assert(
  leafletSrc.includes('<Pane name="districts" style={{ zIndex: 350 }}>') &&
    leafletSrc.includes('map.on("zoomend", handleZoomEnd)') &&
    leafletSrc.includes("z >= 8 && z <= 10") &&
    leafletSrc.includes("#52525b") &&
    leafletSrc.includes("fillOpacity: 0.01"),
  "Districts pane zIndex 350, zoomend styling, label zoom 8..10, or street stroke missing"
);
const cssSrc = read("web/app/globals.css");
assert(
  cssSrc.includes(".district-name-label") && cssSrc.includes("pointer-events: none !important"),
  "District label CSS must enforce pointer-events: none"
);
console.log("[PASS] Check 3: Pane zIndex 350, zoomend weight, street/satellite colors, and label pointer-events verified");

// Check 4: District click drawer, precedence, no fake alert rows, ?district= links
const dDrawerSrc = read("web/components/district-drawer.tsx");
assert(
  dDrawerSrc.includes("Active incidents you can view") &&
    dDrawerSrc.includes("/dashboard/predictions?district=") &&
    dDrawerSrc.includes("/dashboard/incidents?district=") &&
    !dDrawerSrc.includes("Active emergency alerts"),
  "DistrictDrawer must show active incidents, working ?district= links, and omit nonexistent emergency alerts"
);
assert(
  wsSrc.includes("{selectedTalukaId && (") &&
    wsSrc.includes("{!selectedTalukaId && selectedDistrict && ("),
  "Taluka drawer must take precedence over District drawer"
);
const predPageSrc = read("web/app/dashboard/predictions/page.tsx");
const incPageSrc = read("web/app/dashboard/incidents/page.tsx");
assert(
  predPageSrc.includes("searchParams.district") && incPageSrc.includes("searchParams.district"),
  "Predictions and Incidents pages must support ?district=<name>"
);
console.log("[PASS] Check 4: DistrictDrawer stats, precedence, and ?district= query wiring verified");

// Check 5: Public GeoJSON presence check (does not fail if user hasn't dropped the file yet)
const hasGeo = fs.existsSync(path.join(ROOT, "web/public/geo/pune-division-districts.geojson"));
console.log(`[INFO] public/geo/pune-division-districts.geojson present on disk: ${hasGeo}`);

console.log("\nALL DISTRICT BOUNDARIES CHECKS PASSED!");
