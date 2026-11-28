"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { formatDateTimeIST, formatDecimal, formatPercent } from "@/lib/format";
import { PageHeader } from "@/components/shared/page-header";
import { FreshnessIndicator } from "@/components/shared/freshness-indicator";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/state-views";

export interface TalukaWeatherRow {
  taluka_id: string;
  taluka_name: string;
  district_id: string;
  district_name: string;
  is_ghat: boolean;
  river_basin: string;
  seismic_zone: string;
  elevation_m: number;
  forecast_for: string | null;
  fetched_at: string | null;
  temp_c: number | null;
  humidity: number | null;
  wind_kmh: number | null;
  wind_gust_kmh: number | null;
  rain_mm: number | null;
  rain_24h_mm: number;
  rain_72h_mm: number;
  forecast_rain_24h_mm: number;
  forecast_rain_72h_mm: number;
  max_gust_next_24h: number | null;
}

interface DistrictOption {
  id: string;
  name: string;
}

interface WeatherTableProps {
  rows: TalukaWeatherRow[];
  districts: DistrictOption[];
  lastUpdatedAt: string | null;
  latestRunStatus: string | null;
  canSyncWeather?: boolean;
}

type SortKey =
  | "taluka_name"
  | "temp_c"
  | "humidity"
  | "wind_kmh"
  | "wind_gust_kmh"
  | "rain_24h_mm"
  | "rain_72h_mm"
  | "forecast_rain_24h_mm"
  | "fetched_at";

export function WeatherTable({
  rows,
  districts,
  lastUpdatedAt,
  latestRunStatus,
  canSyncWeather = false,
}: WeatherTableProps) {
  const router = useRouter();
  const [districtFilter, setDistrictFilter] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [sortKey, setSortKey] = React.useState<SortKey>("forecast_rain_24h_mm");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [syncing, setSyncing] = React.useState(false);
  const [syncMessage, setSyncMessage] = React.useState<string | null>(null);
  const [syncError, setSyncError] = React.useState<string | null>(null);

  async function handleSyncWeather() {
    setSyncing(true);
    setSyncMessage(null);
    setSyncError(null);
    try {
      const res = await fetch("/api/weather/ingest", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSyncError(data.error || "Failed to sync live weather.");
        return;
      }
      setSyncMessage(
        `Synced live weather for ${data.talukas_ok ?? 58} talukas (${data.rows_upserted ?? 0} snapshots) and updated predictions.`
      );
      router.refresh();
    } catch {
      setSyncError("Network error while syncing live weather.");
    } finally {
      setSyncing(false);
    }
  }

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "taluka_name" ? "asc" : "desc");
    }
  };

  const filteredAndSorted = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = rows.filter((row) => {
      if (districtFilter && row.district_id !== districtFilter) return false;
      if (q && !row.taluka_name.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];

      if (valA === null || valA === undefined) return 1;
      if (valB === null || valB === undefined) return -1;

      if (typeof valA === "string" && typeof valB === "string") {
        return sortDir === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
      }

      const numA = Number(valA);
      const numB = Number(valB);
      return sortDir === "asc" ? numA - numB : numB - numA;
    });
  }, [rows, districtFilter, search, sortKey, sortDir]);

  const maxRain = React.useMemo(() => {
    let m = 25;
    for (const r of rows) {
      m = Math.max(m, r.rain_24h_mm || 0, r.rain_72h_mm || 0, r.forecast_rain_24h_mm || 0);
    }
    return m;
  }, [rows]);

  const sortIndicator = (key: SortKey) => {
    if (sortKey !== key) return "";
    return sortDir === "asc" ? " ↑" : " ↓";
  };

  const activeCount = (districtFilter ? 1 : 0) + (search.trim() ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Weather Monitoring"
        description="Hourly conditions and 24h / 72h rainfall totals across all 58 Pune Division talukas"
        meta={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <FreshnessIndicator timestamp={lastUpdatedAt} prefix="Data updated" showExactIST />
            {latestRunStatus && (
              <span className="text-xs text-zinc-500">Run status: {latestRunStatus}</span>
            )}
          </div>
        }
        actions={
          canSyncWeather ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleSyncWeather()}
              disabled={syncing}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                strokeWidth={1.75}
              />
              <span>{syncing ? "Syncing Open-Meteo..." : "Sync Live Weather"}</span>
            </Button>
          ) : undefined
        }
      />

      {syncMessage && (
        <div
          role="status"
          className="rounded-[6px] border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs font-medium text-green-800"
        >
          {syncMessage}
        </div>
      )}
      {syncError && (
        <div
          role="alert"
          className="rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {syncError}
        </div>
      )}

      <FilterBar
        activeCount={activeCount}
        onClear={() => {
          setDistrictFilter("");
          setSearch("");
        }}
        meta={`Showing ${filteredAndSorted.length} of ${rows.length} talukas`}
      >
        <select
          aria-label="Filter by district"
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Districts</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <Input
          type="text"
          placeholder="Search taluka..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-10 sm:h-9 w-full md:w-60 text-sm"
        />
      </FilterBar>

      {filteredAndSorted.length === 0 ? (
        <EmptyState
          message="No talukas match the selected weather filter criteria."
          action={
            activeCount > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDistrictFilter("");
                  setSearch("");
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DataTable>
          <DataTableHead>
            <tr>
              <DataTableHeaderCell stickyLeft>
                <button
                  type="button"
                  onClick={() => handleSort("taluka_name")}
                  className="hover:text-zinc-900"
                >
                  Taluka{sortIndicator("taluka_name")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("temp_c")}
                  className="hover:text-zinc-900"
                >
                  Temp (°C){sortIndicator("temp_c")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("humidity")}
                  className="hover:text-zinc-900"
                >
                  Humidity (%){sortIndicator("humidity")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("wind_kmh")}
                  className="hover:text-zinc-900"
                >
                  Wind (km/h){sortIndicator("wind_kmh")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("wind_gust_kmh")}
                  className="hover:text-zinc-900"
                >
                  Gust (km/h){sortIndicator("wind_gust_kmh")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("rain_24h_mm")}
                  className="hover:text-zinc-900"
                >
                  24h Rain (mm){sortIndicator("rain_24h_mm")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("rain_72h_mm")}
                  className="hover:text-zinc-900"
                >
                  72h Rain (mm){sortIndicator("rain_72h_mm")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("forecast_rain_24h_mm")}
                  className="hover:text-zinc-900"
                >
                  Fcst 24h (mm){sortIndicator("forecast_rain_24h_mm")}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell>
                <button
                  type="button"
                  onClick={() => handleSort("fetched_at")}
                  className="hover:text-zinc-900"
                >
                  Updated (IST){sortIndicator("fetched_at")}
                </button>
              </DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {filteredAndSorted.map((row) => {
              const rain24Pct = Math.min(100, Math.round(((row.rain_24h_mm || 0) / maxRain) * 100));
              const rain72Pct = Math.min(100, Math.round(((row.rain_72h_mm || 0) / maxRain) * 100));
              const fcstPct = Math.min(100, Math.round(((row.forecast_rain_24h_mm || 0) / maxRain) * 100));
              return (
                <DataTableRow key={row.taluka_id}>
                  <DataTableCell stickyLeft>
                    <Link
                      href={`/dashboard/weather/${row.taluka_id}`}
                      className="font-medium text-zinc-900 hover:underline underline-offset-4"
                    >
                      {row.taluka_name}
                    </Link>
                    <span className="text-xs text-zinc-500 ml-1.5">
                      {row.district_name}
                      {row.is_ghat ? " · Ghat" : ""}
                    </span>
                  </DataTableCell>
                  <DataTableCell numeric>{formatDecimal(row.temp_c, 1)}</DataTableCell>
                  <DataTableCell numeric>
                    {row.humidity !== null ? formatPercent(row.humidity).replace("%", "") : "—"}
                  </DataTableCell>
                  <DataTableCell numeric>{formatDecimal(row.wind_kmh, 1)}</DataTableCell>
                  <DataTableCell numeric>{formatDecimal(row.wind_gust_kmh, 1)}</DataTableCell>
                  <DataTableCell numeric>
                    <div className="inline-flex items-center justify-end gap-2">
                      <div className="hidden sm:block h-1 w-10 rounded-full bg-zinc-100 overflow-hidden">
                        <div className="h-full bg-blue-600/40" style={{ width: `${rain24Pct}%` }} />
                      </div>
                      <span className="font-medium text-zinc-900">
                        {formatDecimal(row.rain_24h_mm, 1)}
                      </span>
                    </div>
                  </DataTableCell>
                  <DataTableCell numeric>
                    <div className="inline-flex items-center justify-end gap-2">
                      <div className="hidden sm:block h-1 w-10 rounded-full bg-zinc-100 overflow-hidden">
                        <div className="h-full bg-blue-600/40" style={{ width: `${rain72Pct}%` }} />
                      </div>
                      <span>{formatDecimal(row.rain_72h_mm, 1)}</span>
                    </div>
                  </DataTableCell>
                  <DataTableCell numeric>
                    <div className="inline-flex items-center justify-end gap-2">
                      <div className="hidden sm:block h-1 w-10 rounded-full bg-zinc-100 overflow-hidden">
                        <div className="h-full bg-blue-600/50" style={{ width: `${fcstPct}%` }} />
                      </div>
                      <span className="font-medium text-zinc-900">
                        {formatDecimal(row.forecast_rain_24h_mm, 1)}
                      </span>
                    </div>
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                    {formatDateTimeIST(row.fetched_at)}
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
