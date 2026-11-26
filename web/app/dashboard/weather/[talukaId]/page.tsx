import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { WeatherChart, HourlyWeatherPoint } from "@/components/weather-chart";
import { StatCard } from "@/components/shared/stat-card";
import { formatDecimal, formatPercent } from "@/lib/format";

export const metadata: Metadata = {
  title: "Taluka Weather Detail",
};

export default async function TalukaWeatherDetailPage({
  params,
}: {
  params: { talukaId: string };
}) {
  const supabase = createServerSupabaseClient();

  const { data: summary, error: summaryErr } = await supabase
    .from("taluka_weather_latest")
    .select("*")
    .eq("taluka_id", params.talukaId)
    .single();

  if (summaryErr || !summary) {
    notFound();
  }

  const now = Date.now();
  const threeDaysAgoIso = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString();
  const threeDaysAheadIso = new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString();

  const { data: hourly } = await supabase
    .from("weather_snapshots")
    .select("forecast_for, temp_c, rain_mm, is_forecast")
    .eq("taluka_id", params.talukaId)
    .gte("forecast_for", threeDaysAgoIso)
    .lte("forecast_for", threeDaysAheadIso)
    .order("forecast_for", { ascending: true });

  const points: HourlyWeatherPoint[] = (hourly as HourlyWeatherPoint[]) || [];

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <Link
          href="/dashboard/weather"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 rounded-[4px]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Back to weather monitoring</span>
        </Link>
        <h1 className="text-[20px] leading-7 font-semibold tracking-tight text-zinc-900">
          {summary.taluka_name} Taluka Weather
        </h1>
        <p className="text-sm text-zinc-600">
          {summary.district_name} District · {summary.river_basin} Basin · Elevation{" "}
          {summary.elevation_m} m · Zone {summary.seismic_zone}
          {summary.is_ghat ? " · Western Ghats" : ""}
        </p>
      </div>

      {/* Summary Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Temperature"
          value={
            summary.temp_c !== null ? `${formatDecimal(summary.temp_c, 1)} °C` : "—"
          }
          hint={`Humidity ${formatPercent(summary.humidity)}`}
        />
        <StatCard
          label="Past 24h Rain"
          value={`${formatDecimal(summary.rain_24h_mm, 1)} mm`}
          hint={`72h total: ${formatDecimal(summary.rain_72h_mm, 1)} mm`}
        />
        <StatCard
          label="Forecast 24h Rain"
          value={`${formatDecimal(summary.forecast_rain_24h_mm, 1)} mm`}
          hint={`72h forecast: ${formatDecimal(summary.forecast_rain_72h_mm, 1)} mm`}
        />
        <StatCard
          label="Wind Speed"
          value={
            summary.wind_kmh !== null ? `${formatDecimal(summary.wind_kmh, 1)} km/h` : "—"
          }
          hint={`24h max gust: ${
            summary.max_gust_next_24h !== null
              ? `${formatDecimal(summary.max_gust_next_24h, 1)} km/h`
              : "—"
          }`}
        />
      </div>

      {/* Two clean Recharts line charts side by side (stack on mobile) */}
      <WeatherChart data={points} />
    </div>
  );
}
