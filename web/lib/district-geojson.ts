import type { Feature, FeatureCollection, GeoJsonObject, MultiPolygon, Polygon, Position } from "geojson";

export const DISTRICT_GEOJSON_PATH = "/geo/pune-division-districts.geojson";
export const EXPECTED_DISTRICTS = [
  "Pune",
  "Satara",
  "Sangli",
  "Solapur",
  "Kolhapur",
] as const;

export const MAX_GEOJSON_BYTES_WARN = 500 * 1024; // 500 KB

const NAME_PROPERTY_CANDIDATES = [
  "district",
  "DISTRICT",
  "dt_name",
  "NAME_2",
  "name",
];

// Validation bounding box for Pune Division (catches swapped lat/lon)
const LON_MIN = 72.0;
const LON_MAX = 77.5;
const LAT_MIN = 15.0;
const LAT_MAX = 20.0;

export interface DistrictOption {
  id: string;
  name: string;
}

export interface ValidatedDistrictFeature {
  districtId: string;
  districtName: string;
  feature: Feature<Polygon | MultiPolygon>;
  centroid: [number, number]; // [lat, lon]
}

export interface DistrictGeoJsonResult {
  valid: boolean;
  featureCollection: FeatureCollection<Polygon | MultiPolygon> | null;
  features: ValidatedDistrictFeature[];
  errorReason: string | null;
  warnings: string[];
}

function extractRawDistrictName(props: Record<string, unknown> | null | undefined): string | null {
  if (!props || typeof props !== "object") return null;
  const entries = Object.entries(props);
  for (const candidate of NAME_PROPERTY_CANDIDATES) {
    const lowerCandidate = candidate.toLowerCase();
    const match = entries.find(([k]) => k.toLowerCase() === lowerCandidate);
    if (match && typeof match[1] === "string" && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }
  return null;
}

function ringSignedAreaAndCentroid(ring: Position[]): {
  area: number;
  lon: number;
  lat: number;
} {
  if (!ring || ring.length === 0) {
    return { area: 0, lon: 0, lat: 0 };
  }
  let doubleArea = 0;
  let cx = 0;
  let cy = 0;
  const n = ring.length;

  for (let i = 0; i < n; i++) {
    const [x0, y0] = ring[i];
    const [x1, y1] = ring[(i + 1) % n];
    const cross = x0 * y1 - x1 * y0;
    doubleArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }

  if (Math.abs(doubleArea) < 1e-12) {
    let sumX = 0;
    let sumY = 0;
    for (const [x, y] of ring) {
      sumX += x;
      sumY += y;
    }
    return { area: 0, lon: sumX / n, lat: sumY / n };
  }

  const factor = 1 / (3 * doubleArea);
  return {
    area: Math.abs(doubleArea) / 2,
    lon: cx * factor,
    lat: cy * factor,
  };
}

/**
 * Compute an interior centroid [lat, lon] for a Polygon or MultiPolygon.
 * For MultiPolygons, uses the centroid of the largest constituent polygon.
 */
export function computePolygonCentroid(geom: Polygon | MultiPolygon): [number, number] {
  if (geom.type === "Polygon") {
    const outer = geom.coordinates[0] || [];
    const res = ringSignedAreaAndCentroid(outer);
    return [res.lat, res.lon];
  }

  let best = { area: -1, lon: 0, lat: 0 };
  for (const polyCoords of geom.coordinates) {
    const outer = polyCoords[0] || [];
    const res = ringSignedAreaAndCentroid(outer);
    if (res.area > best.area) {
      best = res;
    }
  }
  return [best.lat, best.lon];
}

function validateRings(rings: Position[][]): string | null {
  if (!Array.isArray(rings) || rings.length === 0 || !Array.isArray(rings[0]) || rings[0].length < 3) {
    return "polygon has empty or invalid coordinate ring";
  }
  for (const ring of rings) {
    if (!Array.isArray(ring)) return "invalid ring array";
    for (const coord of ring) {
      if (!Array.isArray(coord) || coord.length < 2) {
        return "invalid coordinate tuple";
      }
      const lon = Number(coord[0]);
      const lat = Number(coord[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
        return "non-finite coordinates";
      }
      if (lon < LON_MIN || lon > LON_MAX || lat < LAT_MIN || lat > LAT_MAX) {
        return `coordinate [${lon}, ${lat}] outside Pune Division bounds (lon ${LON_MIN}-${LON_MAX}, lat ${LAT_MIN}-${LAT_MAX})`;
      }
    }
  }
  return null;
}

export function validateDistrictGeoJson(
  raw: unknown,
  dbDistricts: DistrictOption[]
): DistrictGeoJsonResult {
  const warnings: string[] = [];

  if (!raw || typeof raw !== "object") {
    return {
      valid: false,
      featureCollection: null,
      features: [],
      errorReason: "Invalid JSON root (expected GeoJSON FeatureCollection)",
      warnings,
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.type !== "FeatureCollection" || !Array.isArray(obj.features)) {
    return {
      valid: false,
      featureCollection: null,
      features: [],
      errorReason: "GeoJSON must be a FeatureCollection with a features array",
      warnings,
    };
  }

  if (obj.features.length === 0) {
    return {
      valid: false,
      featureCollection: null,
      features: [],
      errorReason: "FeatureCollection contains 0 features",
      warnings,
    };
  }

  // Build normalized lookup from DB districts (falling back to EXPECTED_DISTRICTS if empty)
  const districtByNorm = new Map<string, DistrictOption>();
  for (const d of dbDistricts) {
    districtByNorm.set(d.name.trim().toLowerCase(), d);
  }
  for (const name of EXPECTED_DISTRICTS) {
    const key = name.toLowerCase();
    if (!districtByNorm.has(key)) {
      districtByNorm.set(key, { id: key, name });
    }
  }

  const expectedSet = new Set(EXPECTED_DISTRICTS.map((d) => d.toLowerCase()));
  const matchedByNorm = new Map<string, ValidatedDistrictFeature>();
  const unmatchedNames: string[] = [];

  for (let idx = 0; idx < obj.features.length; idx++) {
    const feat = obj.features[idx] as Feature | null;
    if (!feat || feat.type !== "Feature" || !feat.geometry) {
      return {
        valid: false,
        featureCollection: null,
        features: [],
        errorReason: `Feature at index ${idx} is missing geometry`,
        warnings,
      };
    }

    const geom = feat.geometry;
    if (geom.type !== "Polygon" && geom.type !== "MultiPolygon") {
      return {
        valid: false,
        featureCollection: null,
        features: [],
        errorReason: `Unsupported geometry type "${geom.type}" (expected Polygon or MultiPolygon)`,
        warnings,
      };
    }

    if (geom.type === "Polygon") {
      const err = validateRings(geom.coordinates);
      if (err) {
        return {
          valid: false,
          featureCollection: null,
          features: [],
          errorReason: `Invalid Polygon at index ${idx}: ${err}`,
          warnings,
        };
      }
    } else {
      if (!Array.isArray(geom.coordinates) || geom.coordinates.length === 0) {
        return {
          valid: false,
          featureCollection: null,
          features: [],
          errorReason: `Empty MultiPolygon at index ${idx}`,
          warnings,
        };
      }
      for (const poly of geom.coordinates) {
        const err = validateRings(poly);
        if (err) {
          return {
            valid: false,
            featureCollection: null,
            features: [],
            errorReason: `Invalid MultiPolygon at index ${idx}: ${err}`,
            warnings,
          };
        }
      }
    }

    const rawName = extractRawDistrictName(feat.properties as Record<string, unknown>);
    if (!rawName) {
      unmatchedNames.push(`feature#${idx} (no name property)`);
      continue;
    }

    const norm = rawName.trim().toLowerCase();
    const matchedDistrict = districtByNorm.get(norm);
    if (!matchedDistrict || !expectedSet.has(norm)) {
      unmatchedNames.push(rawName);
      continue;
    }

    if (!matchedByNorm.has(norm)) {
      const centroid = computePolygonCentroid(geom);
      const taggedFeature: Feature<Polygon | MultiPolygon> = {
        ...feat,
        geometry: geom,
        properties: {
          ...(feat.properties || {}),
          __districtId: matchedDistrict.id,
          __districtName: matchedDistrict.name,
        },
      };
      matchedByNorm.set(norm, {
        districtId: matchedDistrict.id,
        districtName: matchedDistrict.name,
        feature: taggedFeature,
        centroid,
      });
    }
  }

  if (unmatchedNames.length > 0) {
    warnings.push(
      `Ignored ${unmatchedNames.length} extra/unmatched feature(s): ${unmatchedNames.join(", ")}`
    );
  }

  const missingDistricts = EXPECTED_DISTRICTS.filter(
    (name) => !matchedByNorm.has(name.toLowerCase())
  );

  if (missingDistricts.length > 0) {
    return {
      valid: false,
      featureCollection: null,
      features: [],
      errorReason: `Missing required district(s): ${missingDistricts.join(", ")}`,
      warnings,
    };
  }

  const validFeatures = Array.from(matchedByNorm.values());
  const featureCollection: FeatureCollection<Polygon | MultiPolygon> = {
    type: "FeatureCollection",
    features: validFeatures.map((v) => v.feature),
  };

  return {
    valid: true,
    featureCollection: featureCollection as FeatureCollection<Polygon | MultiPolygon>,
    features: validFeatures,
    errorReason: null,
    warnings,
  };
}

export type GeoJsonPassThrough = GeoJsonObject;
