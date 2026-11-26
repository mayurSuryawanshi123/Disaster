import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { WeatherTable, TalukaWeatherRow } from "@/components/weather-table";

export const metadata: Metadata = {
  title: "Weather",
};

export default async function WeatherPage() {
  const supabase = createServerSupabaseClient();

  const [{ data: weatherRows }, { data: districts }, { data: latestRun }] =
    await Promise.all([
      supabase
        .from("taluka_weather_latest")
        .select("*")
        .order("forecast_rain_24h_mm", { ascending: false }),
      supabase.from("districts").select("id, name").order("name", { ascending: true }),
      supabase
        .from("ingestion_runs")
        .select("id, started_at, finished_at, status, talukas_ok, talukas_failed")
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  const rows: TalukaWeatherRow[] = (weatherRows as TalukaWeatherRow[]) || [];
  const lastUpdatedAt = latestRun?.finished_at || latestRun?.started_at || null;

  return (
    <WeatherTable
      rows={rows}
      districts={districts || []}
      lastUpdatedAt={lastUpdatedAt}
      latestRunStatus={latestRun?.status || null}
    />
  );
}
