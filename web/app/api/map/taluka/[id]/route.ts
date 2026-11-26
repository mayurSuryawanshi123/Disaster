import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext } from "@/lib/auth-server";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid taluka ID." }, { status: 400 });
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  let incidentsQuery = ctx.supabase
    .from("incidents")
    .select("id, title, type, severity, status, created_at")
    .eq("taluka_id", params.id)
    .order("created_at", { ascending: false })
    .limit(5);

  if (ctx.role === "citizen") {
    incidentsQuery = incidentsQuery.eq("reporter_id", ctx.userId);
  }

  const [
    { data: weather },
    { data: history7d },
    { data: recentIncidents },
  ] = await Promise.all([
    ctx.supabase
      .from("taluka_weather_latest")
      .select(
        "temp_c, humidity, wind_kmh, wind_gust_kmh, rain_24h_mm, rain_72h_mm, forecast_rain_24h_mm, forecast_rain_72h_mm, fetched_at"
      )
      .eq("taluka_id", params.id)
      .maybeSingle(),
    ctx.supabase
      .from("predictions")
      .select("disaster_type, risk_score, risk_level, created_at")
      .eq("taluka_id", params.id)
      .gte("created_at", sevenDaysAgo)
      .order("created_at", { ascending: true }),
    incidentsQuery,
  ]);

  return NextResponse.json({
    weather: weather || null,
    history7d: history7d || [],
    recentIncidents: recentIncidents || [],
  });
}
