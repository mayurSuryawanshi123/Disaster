import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";

export async function GET() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // Build incidents query (RLS enforces citizen sees only own; staff see all)
  let incidentsQuery = ctx.supabase
    .from("incidents")
    .select("id, reporter_id, taluka_id, type, severity, title, status, lat, lon, created_at")
    .in("status", ["reported", "verified", "in_progress"])
    .order("created_at", { ascending: false });

  if (ctx.role === "citizen") {
    incidentsQuery = incidentsQuery.eq("reporter_id", ctx.userId);
  }

  const [
    { data: predictions, error: predErr },
    { data: incidents, error: incErr },
    { data: earthquakes },
    { data: districts },
    { data: shelters },
    { data: teams },
  ] = await Promise.all([
    ctx.supabase.from("predictions_latest").select("*"),
    incidentsQuery,
    ctx.supabase
      .from("earthquake_events")
      .select("usgs_id, event_time, magnitude, depth_km, lat, lon, place")
      .gte("event_time", sevenDaysAgo)
      .order("event_time", { ascending: false }),
    ctx.supabase.from("districts").select("id, name").order("name", { ascending: true }),
    ctx.supabase
      .from("shelters")
      .select(
        "id, name, address, lat, lon, capacity, current_occupancy, status, contact_name, contact_phone, has_food, has_water, has_medical, talukas(id, name, district_id)"
      )
      .eq("is_active", true),
    ctx.role === "citizen"
      ? Promise.resolve({ data: [] })
      : ctx.supabase
          .from("rescue_teams")
          .select(
            "id, name, speciality, status, member_count, lat, lon, talukas(id, name, district_id, lat, lon)"
          )
          .eq("is_active", true),
  ]);

  if (predErr) {
    return NextResponse.json({ error: predErr.message }, { status: 500 });
  }
  if (incErr) {
    return NextResponse.json({ error: incErr.message }, { status: 500 });
  }

  const geoPath = path.join(
    process.cwd(),
    "public",
    "geo",
    "pune-division-districts.geojson"
  );
  const hasDistrictGeoJson = fs.existsSync(geoPath);

  const predRows = predictions || [];
  const latestCreated = predRows.reduce<string | null>((acc, r) => {
    if (!acc || r.created_at > acc) return r.created_at;
    return acc;
  }, null);

  return NextResponse.json({
    predictions: predRows,
    incidents: incidents || [],
    earthquakes: earthquakes || [],
    districts: districts || [],
    shelters: shelters || [],
    teams: ctx.role === "citizen" ? [] : teams || [],
    hasDistrictGeoJson,
    lastUpdatedAt: latestCreated,
  });
}
