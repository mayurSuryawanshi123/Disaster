import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import type { DisasterType } from "@/lib/incidents";
import type { RiskLevel } from "@/lib/risk";
import type { ShelterStatus } from "@/lib/resources";

export const PUBLIC_REVALIDATE_SECONDS = 60;

export interface PublicSectionResult<T> {
  data: T;
  error: string | null;
  unavailable: boolean;
}

export interface PublicStatusData {
  last_prediction_at: string | null;
  last_ingestion_at: string | null;
}

export interface PublicRiskRow {
  taluka_id: string;
  taluka_name: string;
  taluka_name_mr: string;
  district_id: string;
  district_name: string;
  district_name_mr: string;
  lat: number;
  lon: number;
  disaster_type: DisasterType;
  risk_level: RiskLevel;
  risk_score: number;
  reason: string | null;
  is_informational: boolean;
  created_at: string;
  valid_until: string;
}

export interface PublicAlertRow {
  id: string;
  disaster_type: DisasterType;
  hazards: string[] | null;
  level: RiskLevel;
  taluka_ids: string[];
  taluka_names: string[];
  taluka_names_mr: string[];
  valid_until: string;
  created_at: string;
  status: string;
}

export interface PublicShelterRow {
  id: string;
  name: string;
  taluka_id: string;
  taluka_name: string;
  taluka_name_mr: string;
  district_id: string;
  district_name: string;
  district_name_mr: string;
  address: string;
  lat: number;
  lon: number;
  capacity: number;
  current_occupancy: number;
  status: ShelterStatus;
  has_food: boolean;
  has_water: boolean;
  has_medical: boolean;
  contact_phone: string | null;
  updated_at: string;
}

export interface PublicVerifiedIncidentRow {
  id: string;
  type: DisasterType;
  severity: RiskLevel;
  taluka_id: string;
  taluka_name: string;
  taluka_name_mr: string;
  district_id: string;
  district_name: string;
  district_name_mr: string;
  status: "verified" | "in_progress";
  created_at: string;
  lat: number | null;
  lon: number | null;
}

export interface PublicWeatherRow {
  taluka_id: string;
  taluka_name: string;
  taluka_name_mr: string;
  district_id: string;
  district_name: string;
  district_name_mr: string;
  lat: number;
  lon: number;
  temp_c: number | null;
  humidity: number | null;
  wind_kmh: number | null;
  wind_gust_kmh: number | null;
  rain_24h_mm: number;
  rain_72h_mm: number;
  forecast_rain_24h_mm: number;
  forecast_rain_72h_mm: number;
  updated_at: string | null;
}

export interface PublicDistrictRow {
  id: string;
  name: string;
  name_mr: string | null;
}

export interface PublicTalukaRow {
  id: string;
  name: string;
  name_mr: string | null;
  district_id: string;
  lat: number;
  lon: number;
}

/**
 * Stateless Supabase client using ONLY the public anon key (never service role).
 * Safe inside Next.js unstable_cache without touching request cookies.
 */
export function createPublicAnonClient() {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

function isMissingRelation(msg: string): boolean {
  const lower = (msg || "").toLowerCase();
  return (
    lower.includes("does not exist") ||
    lower.includes("could not find the table") ||
    lower.includes("schema cache")
  );
}

async function runSafeQuery<T>(
  fallback: T,
  fn: () => Promise<{ data: T | null; error: { message: string } | null }>
): Promise<PublicSectionResult<T>> {
  try {
    const { data, error } = await fn();
    if (error) {
      return {
        data: fallback,
        error: error.message,
        unavailable: isMissingRelation(error.message),
      };
    }
    return {
      data: (data ?? fallback) as T,
      error: null,
      unavailable: false,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to fetch public data.";
    return {
      data: fallback,
      error: msg,
      unavailable: isMissingRelation(msg),
    };
  }
}

export const fetchPublicStatus = unstable_cache(
  async (): Promise<PublicSectionResult<PublicStatusData | null>> => {
    const sb = createPublicAnonClient();
    return runSafeQuery<PublicStatusData | null>(null, async () => {
      const { data, error } = await sb
        .from("public_status")
        .select("last_prediction_at, last_ingestion_at")
        .maybeSingle();
      return { data: (data as PublicStatusData | null) ?? null, error };
    });
  },
  ["public-status"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

export const fetchPublicRiskLatest = unstable_cache(
  async (): Promise<PublicSectionResult<PublicRiskRow[]>> => {
    const sb = createPublicAnonClient();
    return runSafeQuery<PublicRiskRow[]>([], async () => {
      const { data, error } = await sb
        .from("public_risk_latest")
        .select(
          "taluka_id, taluka_name, taluka_name_mr, district_id, district_name, district_name_mr, lat, lon, disaster_type, risk_level, risk_score, reason, is_informational, created_at, valid_until"
        )
        .order("risk_score", { ascending: false });
      return { data: (data as PublicRiskRow[]) || [], error };
    });
  },
  ["public-risk-latest"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

export const fetchPublicAlerts = unstable_cache(
  async (): Promise<PublicSectionResult<PublicAlertRow[]>> => {
    const sb = createPublicAnonClient();
    return runSafeQuery<PublicAlertRow[]>([], async () => {
      const { data, error } = await sb
        .from("public_alerts_active")
        .select(
          "id, disaster_type, hazards, level, taluka_ids, taluka_names, taluka_names_mr, valid_until, created_at, status"
        )
        .order("created_at", { ascending: false })
        .limit(50);
      return { data: (data as PublicAlertRow[]) || [], error };
    });
  },
  ["public-alerts-active"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

export const fetchPublicShelters = unstable_cache(
  async (): Promise<PublicSectionResult<PublicShelterRow[]>> => {
    const sb = createPublicAnonClient();
    return runSafeQuery<PublicShelterRow[]>([], async () => {
      const { data, error } = await sb
        .from("public_shelters")
        .select(
          "id, name, taluka_id, taluka_name, taluka_name_mr, district_id, district_name, district_name_mr, address, lat, lon, capacity, current_occupancy, status, has_food, has_water, has_medical, contact_phone, updated_at"
        )
        .order("name", { ascending: true });
      return { data: (data as PublicShelterRow[]) || [], error };
    });
  },
  ["public-shelters"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

export const fetchPublicVerifiedIncidents = unstable_cache(
  async (): Promise<PublicSectionResult<PublicVerifiedIncidentRow[]>> => {
    const sb = createPublicAnonClient();
    return runSafeQuery<PublicVerifiedIncidentRow[]>([], async () => {
      const { data, error } = await sb
        .from("public_incidents_verified")
        .select(
          "id, type, severity, taluka_id, taluka_name, taluka_name_mr, district_id, district_name, district_name_mr, status, created_at, lat, lon"
        )
        .order("created_at", { ascending: false })
        .limit(100);
      return { data: (data as PublicVerifiedIncidentRow[]) || [], error };
    });
  },
  ["public-incidents-verified"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

export const fetchPublicWeatherLatest = unstable_cache(
  async (): Promise<PublicSectionResult<PublicWeatherRow[]>> => {
    const sb = createPublicAnonClient();
    return runSafeQuery<PublicWeatherRow[]>([], async () => {
      const { data, error } = await sb
        .from("public_weather_latest")
        .select(
          "taluka_id, taluka_name, taluka_name_mr, district_id, district_name, district_name_mr, lat, lon, temp_c, humidity, wind_kmh, wind_gust_kmh, rain_24h_mm, rain_72h_mm, forecast_rain_24h_mm, forecast_rain_72h_mm, updated_at"
        )
        .order("taluka_name", { ascending: true });
      return { data: (data as PublicWeatherRow[]) || [], error };
    });
  },
  ["public-weather-latest"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

export const fetchPublicDistrictsAndTalukas = unstable_cache(
  async (): Promise<
    PublicSectionResult<{
      districts: PublicDistrictRow[];
      talukas: PublicTalukaRow[];
    }>
  > => {
    const sb = createPublicAnonClient();
    return runSafeQuery(
      { districts: [], talukas: [] },
      async () => {
        const [{ data: districts, error: dErr }, { data: talukas, error: tErr }] =
          await Promise.all([
            sb
              .from("districts")
              .select("id, name, name_mr")
              .order("name", { ascending: true }),
            sb
              .from("talukas")
              .select("id, name, name_mr, district_id, lat, lon")
              .order("name", { ascending: true }),
          ]);
        if (dErr) return { data: null, error: dErr };
        if (tErr) return { data: null, error: tErr };
        return {
          data: {
            districts: (districts as PublicDistrictRow[]) || [],
            talukas: (talukas as PublicTalukaRow[]) || [],
          },
          error: null,
        };
      }
    );
  },
  ["public-geography"],
  { revalidate: PUBLIC_REVALIDATE_SECONDS }
);

/**
 * Group 58 x 6 predictions by taluka_id using highest risk_score per taluka (Overall risk).
 */
export function summarizeOverallTalukaRisks(rows: PublicRiskRow[]) {
  const byTaluka = new Map<string, PublicRiskRow[]>();
  for (const r of rows) {
    const arr = byTaluka.get(r.taluka_id) || [];
    arr.push(r);
    byTaluka.set(r.taluka_id, arr);
  }

  const counts: Record<RiskLevel, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
  };

  const overallRows: PublicRiskRow[] = [];
  byTaluka.forEach((items) => {
    let best = items[0];
    for (const item of items) {
      if (item.risk_score > best.risk_score) {
        best = item;
      }
    }
    counts[best.risk_level] = (counts[best.risk_level] || 0) + 1;
    overallRows.push(best);
  });

  overallRows.sort((a, b) => b.risk_score - a.risk_score);
  return { counts, overallRows };
}
