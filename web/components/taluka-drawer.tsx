"use client";

import * as React from "react";
import Link from "next/link";
import { X } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { Button } from "@/components/ui/button";
import { DISASTER_TYPE_LABELS, DisasterType, IncidentStatus } from "@/lib/incidents";
import {
  HAZARD_CATEGORIES,
  HazardSelection,
  LatestPredictionItem,
} from "@/lib/risk-data";
import { CHART_SERIES_COLORS, type SeverityLevel } from "@/lib/risk";
import { formatDateTimeIST, formatDecimal, formatPercent } from "@/lib/format";
import { RiskBadge, InfoBadge, SeverityBadge, StatusBadge } from "@/components/shared/badges";
import { FreshnessIndicator } from "@/components/shared/freshness-indicator";
import { CardSkeleton, EmptyState } from "@/components/shared/state-views";

interface TalukaWeatherSummary {
  temp_c: number | null;
  humidity: number | null;
  wind_kmh: number | null;
  wind_gust_kmh: number | null;
  rain_24h_mm: number;
  rain_72h_mm: number;
  forecast_rain_24h_mm: number;
  forecast_rain_72h_mm: number;
  fetched_at: string | null;
}

interface HistoryPoint {
  disaster_type: DisasterType;
  risk_score: number;
  created_at: string;
}

interface RecentIncident {
  id: string;
  title: string;
  type: DisasterType;
  severity: SeverityLevel;
  status: IncidentStatus;
  created_at: string;
}

interface TalukaDrawerProps {
  talukaId: string;
  allPredictions: LatestPredictionItem[];
  selectedHazard: HazardSelection;
  onClose: () => void;
}

export function TalukaDrawer({
  talukaId,
  allPredictions,
  selectedHazard,
  onClose,
}: TalukaDrawerProps) {
  const [weather, setWeather] = React.useState<TalukaWeatherSummary | null>(null);
  const [history7d, setHistory7d] = React.useState<HistoryPoint[]>([]);
  const [recentIncidents, setRecentIncidents] = React.useState<RecentIncident[]>([]);
  const [loading, setLoading] = React.useState(true);

  const talukaRows = React.useMemo(
    () => allPredictions.filter((p) => p.taluka_id === talukaId),
    [allPredictions, talukaId]
  );

  const meta = talukaRows[0] || null;

  const chartHazard: DisasterType = React.useMemo(() => {
    if (selectedHazard !== "overall") return selectedHazard;
    if (talukaRows.length === 0) return "flood";
    return [...talukaRows].sort((a, b) => b.risk_score - a.risk_score)[0].disaster_type;
  }, [selectedHazard, talukaRows]);

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/map/taluka/${talukaId}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setWeather(data.weather || null);
        setHistory7d(data.history7d || []);
        setRecentIncidents(data.recentIncidents || []);
      })
      .catch(() => {
        if (!active) return;
        setWeather(null);
        setHistory7d([]);
        setRecentIncidents([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [talukaId]);

  const chartData = React.useMemo(
    () =>
      history7d
        .filter((h) => h.disaster_type === chartHazard)
        .map((h) => ({
          time: formatDateTimeIST(h.created_at),
          score: h.risk_score,
        })),
    [history7d, chartHazard]
  );

  if (!meta) return null;

  const byCategory = new Map(talukaRows.map((r) => [r.disaster_type, r]));

  return (
    <div
      role="dialog"
      aria-label={`${meta.taluka_name} risk details`}
      className="fixed inset-y-0 right-0 z-[1150] w-full sm:w-[420px] bg-white border-l border-zinc-200 flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="p-4 border-b border-zinc-200 flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h2 className="text-[20px] leading-7 font-semibold text-zinc-900 truncate">
            {meta.taluka_name}
          </h2>
          <p className="text-xs text-zinc-600">
            {meta.district_name} District · {meta.river_basin} Basin · Zone {meta.seismic_zone}
            {meta.is_ghat ? " · Western Ghats" : ""}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <FreshnessIndicator timestamp={meta.created_at} prefix="Predicted" />
            <span className="text-xs text-zinc-400">·</span>
            <span className="text-xs text-zinc-500 tabular-nums">
              Valid until {formatDateTimeIST(meta.valid_until)} IST
            </span>
          </div>
        </div>
        <Button
          variant="outline"
          size="icon"
          onClick={onClose}
          aria-label="Close drawer"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </Button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* All 6 Hazard Types */}
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            All 6 Hazard Assessments
          </h3>
          <div className="rounded-[8px] border border-zinc-200 divide-y divide-zinc-200 bg-white">
            {HAZARD_CATEGORIES.map((cat) => {
              const row = byCategory.get(cat);
              if (!row) return null;
              return (
                <div key={cat} className="p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-sm font-medium text-zinc-900">
                      <span>{DISASTER_TYPE_LABELS[cat]}</span>
                      {row.is_informational && <InfoBadge />}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-zinc-900 tabular-nums">
                        {row.risk_score}
                      </span>
                      <RiskBadge level={row.risk_level} />
                    </div>
                  </div>
                  <p className="text-xs text-zinc-600 leading-snug">{row.reason}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Latest Weather Summary */}
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Latest Weather Summary
          </h3>
          {loading ? (
            <CardSkeleton heightClass="h-24" />
          ) : !weather ? (
            <EmptyState message="No weather snapshot available." className="py-5" />
          ) : (
            <div className="grid grid-cols-2 gap-3 rounded-[8px] border border-zinc-200 bg-white p-3.5 text-sm tabular-nums">
              <div>
                <span className="text-xs text-zinc-500 block">Temp / Humidity</span>
                <span className="font-medium text-zinc-900">
                  {weather.temp_c !== null ? `${formatDecimal(weather.temp_c, 1)} °C` : "—"} /{" "}
                  {formatPercent(weather.humidity)}
                </span>
              </div>
              <div>
                <span className="text-xs text-zinc-500 block">Wind / Gust</span>
                <span className="font-medium text-zinc-900">
                  {weather.wind_kmh !== null ? formatDecimal(weather.wind_kmh, 1) : "—"} /{" "}
                  {weather.wind_gust_kmh !== null
                    ? `${formatDecimal(weather.wind_gust_kmh, 1)} km/h`
                    : "—"}
                </span>
              </div>
              <div>
                <span className="text-xs text-zinc-500 block">Rain (24h / 72h)</span>
                <span className="font-medium text-zinc-900">
                  {formatDecimal(weather.rain_24h_mm, 1)} /{" "}
                  {formatDecimal(weather.rain_72h_mm, 1)} mm
                </span>
              </div>
              <div>
                <span className="text-xs text-zinc-500 block">Forecast (24h / 72h)</span>
                <span className="font-medium text-zinc-900">
                  {formatDecimal(weather.forecast_rain_24h_mm, 1)} /{" "}
                  {formatDecimal(weather.forecast_rain_72h_mm, 1)} mm
                </span>
              </div>
            </div>
          )}
        </section>

        {/* Mini 7-Day Trend Chart */}
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            7-Day Trend · {DISASTER_TYPE_LABELS[chartHazard]}
          </h3>
          {loading ? (
            <CardSkeleton heightClass="h-40" />
          ) : chartData.length === 0 ? (
            <EmptyState message="No 7-day trend history yet." className="py-5" />
          ) : (
            <div className="h-44 rounded-[8px] border border-zinc-200 bg-white p-2.5">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid stroke="#71717a" strokeOpacity={0.2} vertical={false} />
                  <XAxis
                    dataKey="time"
                    tick={{ fontSize: 11, fill: "#52525b" }}
                    axisLine={{ stroke: "#e4e4e7" }}
                    tickLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: "#52525b" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#ffffff",
                      borderColor: "#e4e4e7",
                      fontSize: "12px",
                      borderRadius: "8px",
                      boxShadow: "none",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="score"
                    stroke={CHART_SERIES_COLORS.temperature}
                    strokeWidth={1.75}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* Recent Incidents in Taluka */}
        <section className="space-y-2">
          <h3 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
            Recent Incidents ({recentIncidents.length})
          </h3>
          {loading ? (
            <CardSkeleton heightClass="h-20" />
          ) : recentIncidents.length === 0 ? (
            <EmptyState message="No visible incidents in this taluka." className="py-5" />
          ) : (
            <div className="rounded-[8px] border border-zinc-200 divide-y divide-zinc-200 bg-white">
              {recentIncidents.map((inc) => (
                <Link
                  key={inc.id}
                  href={`/dashboard/incidents/${inc.id}`}
                  className="block p-3 hover:bg-zinc-50 space-y-1.5 transition-[background-color] duration-120 ease-out"
                >
                  <div className="text-sm font-medium text-zinc-900 truncate">
                    {inc.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-600">
                    <span>{DISASTER_TYPE_LABELS[inc.type]}</span>
                    <SeverityBadge severity={inc.severity} />
                    <StatusBadge status={inc.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Footer Action */}
      <div className="p-4 border-t border-zinc-200 bg-zinc-50">
        <Link href={`/dashboard/history?taluka=${talukaId}`} className="block">
          <Button variant="secondary" size="sm" className="w-full">
            View full history
          </Button>
        </Link>
      </div>
    </div>
  );
}
