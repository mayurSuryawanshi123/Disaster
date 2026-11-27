export interface SendableLocationInput {
  title?: string | null;
  type?: string | null;
  severity?: string | null;
  talukaName?: string | null;
  districtName?: string | null;
  lat?: number | null;
  lon?: number | null;
  fallbackLat?: number | null;
  fallbackLon?: number | null;
  incidentId?: string | null;
}

export interface BuiltSendableLocation {
  areaLabel: string;
  isExactGps: boolean;
  resolvedLat: number | null;
  resolvedLon: number | null;
  coordsLabel: string | null;
  mapsUrl: string;
  directionsUrl: string;
  shareText: string;
  whatsappUrl: string;
  smsUrl: string;
}

function isValidCoord(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val);
}

/**
 * Extracts lat/lon from pasted coordinates ("18.5204, 73.8567") or Google Maps / geo links.
 */
export function parseCoordsFromInput(raw: string): { lat: number; lon: number } | null {
  const text = (raw || "").trim();
  if (!text) return null;

  const patterns = [
    /[?&](?:q|ll|destination)=([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)/i,
    /@([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)/i,
    /geo:([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)/i,
    /^\s*([-+]?\d+(?:\.\d+)?)\s*[,;\s]\s*([-+]?\d+(?:\.\d+)?)\s*$/,
  ];

  for (const re of patterns) {
    const match = text.match(re);
    if (match) {
      const lat = Number(match[1]);
      const lon = Number(match[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lon) &&
        lat >= -90 &&
        lat <= 90 &&
        lon >= -180 &&
        lon <= 180
      ) {
        return {
          lat: Number(lat.toFixed(6)),
          lon: Number(lon.toFixed(6)),
        };
      }
    }
  }
  return null;
}

export function buildSendableLocation(
  input: SendableLocationInput
): BuiltSendableLocation {
  const taluka = (input.talukaName || "").trim();
  const district = (input.districtName || "").trim();
  const areaLabel = [taluka, district].filter(Boolean).join(", ") || "Pune Division";

  const hasExact = isValidCoord(input.lat) && isValidCoord(input.lon);
  const hasFallback =
    isValidCoord(input.fallbackLat) && isValidCoord(input.fallbackLon);

  const resolvedLat = hasExact
    ? input.lat!
    : hasFallback
      ? input.fallbackLat!
      : null;
  const resolvedLon = hasExact
    ? input.lon!
    : hasFallback
      ? input.fallbackLon!
      : null;

  const coordsLabel =
    resolvedLat !== null && resolvedLon !== null
      ? `${resolvedLat.toFixed(5)}, ${resolvedLon.toFixed(5)}`
      : null;

  const mapsUrl =
    resolvedLat !== null && resolvedLon !== null
      ? `https://www.google.com/maps?q=${resolvedLat.toFixed(6)},${resolvedLon.toFixed(6)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${areaLabel}, Maharashtra, India`
        )}`;

  const directionsUrl =
    resolvedLat !== null && resolvedLon !== null
      ? `https://www.google.com/maps/dir/?api=1&destination=${resolvedLat.toFixed(
          6
        )},${resolvedLon.toFixed(6)}`
      : mapsUrl;

  const lines: string[] = [];
  if (input.title) {
    const sev = input.severity ? `[${String(input.severity).toUpperCase()}] ` : "";
    lines.push(`${sev}${input.title}`);
  }
  lines.push(`Area: ${areaLabel}`);
  if (coordsLabel) {
    lines.push(
      `GPS (${hasExact ? "Exact Pin" : "Taluka Center"}): ${coordsLabel}`
    );
  }
  lines.push(`Map: ${mapsUrl}`);

  const shareText = lines.join("\n");
  const encodedText = encodeURIComponent(shareText);

  return {
    areaLabel,
    isExactGps: hasExact,
    resolvedLat,
    resolvedLon,
    coordsLabel,
    mapsUrl,
    directionsUrl,
    shareText,
    whatsappUrl: `https://wa.me/?text=${encodedText}`,
    smsUrl: `sms:?body=${encodedText}`,
  };
}
