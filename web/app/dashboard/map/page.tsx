import type { Metadata } from "next";
import fs from "node:fs";
import path from "node:path";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { MapWorkspace } from "@/components/map-workspace";
import { LatestPredictionItem } from "@/lib/risk-data";
import type {
  MapEarthquakePoint,
  MapIncidentPoint,
  MapShelterPoint,
  MapTeamPoint,
} from "@/components/leaflet-map";

export const metadata: Metadata = {
  title: "Risk Map",
};

export default async function MapPage({
  searchParams,
}: {
  searchParams: { taluka?: string; level?: string };
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role = "citizen";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile?.role) role = profile.role;
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  let incQuery = supabase
    .from("incidents")
    .select("id, reporter_id, taluka_id, type, severity, title, status, lat, lon, created_at")
    .in("status", ["reported", "verified", "in_progress"])
    .order("created_at", { ascending: false });

  if (role === "citizen" && user) {
    incQuery = incQuery.eq("reporter_id", user.id);
  }

  const [
    { data: preds },
    { data: incidents },
    { data: earthquakes },
    { data: districts },
    { data: shelters },
    { data: teams },
  ] = await Promise.all([
    supabase.from("predictions_latest").select("*"),
    incQuery,
    supabase
      .from("earthquake_events")
      .select("usgs_id, event_time, magnitude, depth_km, lat, lon, place")
      .gte("event_time", sevenDaysAgo)
      .order("event_time", { ascending: false }),
    supabase.from("districts").select("id, name").order("name", { ascending: true }),
    supabase
      .from("shelters")
      .select(
        "id, name, address, lat, lon, capacity, current_occupancy, status, contact_name, contact_phone, has_food, has_water, has_medical, talukas(id, name, district_id)"
      )
      .eq("is_active", true),
    role === "citizen"
      ? Promise.resolve({ data: [] })
      : supabase
          .from("rescue_teams")
          .select(
            "id, name, speciality, status, member_count, lat, lon, talukas(id, name, district_id, lat, lon)"
          )
          .eq("is_active", true),
  ]);

  const geoPath = path.join(
    process.cwd(),
    "public",
    "geo",
    "pune-division-districts.geojson"
  );
  const hasDistrictGeoJson = fs.existsSync(geoPath);

  const predRows = (preds as LatestPredictionItem[]) || [];
  const lastUpdatedAt = predRows.reduce<string | null>((acc, r) => {
    if (!acc || r.created_at > acc) return r.created_at;
    return acc;
  }, null);

  return (
    <MapWorkspace
      initialPredictions={predRows}
      initialIncidents={(incidents as MapIncidentPoint[]) || []}
      initialEarthquakes={(earthquakes as MapEarthquakePoint[]) || []}
      initialShelters={(shelters as unknown as MapShelterPoint[]) || []}
      initialTeams={role === "citizen" ? [] : ((teams as unknown as MapTeamPoint[]) || [])}
      userRole={role}
      districts={districts || []}
      hasDistrictGeoJson={hasDistrictGeoJson}
      initialLastUpdatedAt={lastUpdatedAt}
      initialTalukaId={searchParams.taluka || null}
      initialMinLevel={searchParams.level || null}
    />
  );
}
