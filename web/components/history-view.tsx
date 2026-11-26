"use client";

import * as React from "react";
import { Download } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceArea,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DISASTER_TYPE_LABELS, DisasterType } from "@/lib/incidents";
import { HAZARD_CATEGORIES } from "@/lib/risk-data";
import {
  CHART_SERIES_COLORS,
  RISK_COLORS,
  RISK_LEVEL_STYLES,
  type RiskLevel,
} from "@/lib/risk";
import { formatDateTimeIST } from "@/lib/format";
import { PageHeader } from "@/components/shared/page-header";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
import { RiskBadge, InfoBadge } from "@/components/shared/badges";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
  DataTablePagination,
} from "@/components/shared/data-table";
import { EmptyState, ErrorState, TableSkeleton } from "@/components/shared/state-views";
import { UserRole } from "@/lib/rbac";

interface DistrictOption {
  id: string;
  name: string;
}

interface TalukaOption {
  id: string;
  name: string;
  district_id: string;
}

interface HistoryRow {
  id: string;
  taluka_id: string;
  taluka_name: string;
  district_name: string;
  disaster_type: DisasterType;
  risk_score: number;
  risk_level: RiskLevel;
  previous_level: RiskLevel | null;
  level_changed: boolean;
  reason: string | null;
  is_informational: boolean;
  valid_until: string;
  created_at: string;
}

interface ChartPointRaw {
  created_at: string;
  disaster_type: DisasterType;
  risk_score: number;
}

interface HistoryViewProps {
  districts: DistrictOption[];
  talukas: TalukaOption[];
  userRole: UserRole;
  initialTalukaId: string;
}

function defaultDateStr(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function HistoryView({
  districts,
  talukas,
  userRole,
  initialTalukaId,
}: HistoryViewProps) {
  const [startDate, setStartDate] = React.useState(() => defaultDateStr(-7));
  const [endDate, setEndDate] = React.useState(() => defaultDateStr(0));
  const [districtId, setDistrictId] = React.useState("");
  const [talukaId, setTalukaId] = React.useState(initialTalukaId);
  const [searchText, setSearchText] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("");
  const [levelFilter, setLevelFilter] = React.useState("");
  const [onlyChanges, setOnlyChanges] = React.useState(false);
  const [sortBy, setSortBy] = React.useState<"created_at" | "risk_score">("created_at");
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("desc");
  const [page, setPage] = React.useState(1);

  const [rows, setRows] = React.useState<HistoryRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [chartSeries, setChartSeries] = React.useState<ChartPointRaw[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const pageSize = 25;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const minAllowedDate = defaultDateStr(-180);

  const buildQueryString = React.useCallback(
    (includePaging = true) => {
      const params = new URLSearchParams();
      if (startDate) params.set("start", startDate);
      if (endDate) params.set("end", endDate);
      if (districtId) params.set("district_id", districtId);
      if (talukaId) params.set("taluka_id", talukaId);
      if (searchText.trim()) params.set("q", searchText.trim());
      if (typeFilter) params.set("type", typeFilter);
      if (levelFilter) params.set("level", levelFilter);
      if (onlyChanges) params.set("only_changes", "true");
      if (includePaging) {
        params.set("sort_by", sortBy);
        params.set("sort_dir", sortDir);
        params.set("page", String(page));
      }
      return params.toString();
    },
    [
      startDate,
      endDate,
      districtId,
      talukaId,
      searchText,
      typeFilter,
      levelFilter,
      onlyChanges,
      sortBy,
      sortDir,
      page,
    ]
  );

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    fetch(`/api/history?${buildQueryString(true)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load history.");
        return data;
      })
      .then((data) => {
        if (!active) return;
        setRows(data.rows || []);
        setTotal(data.total ?? 0);
        setChartSeries(data.chartSeries || []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load history.");
        setRows([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [buildQueryString]);

  const visibleTalukas = React.useMemo(() => {
    return talukas.filter((t) => {
      if (districtId && t.district_id !== districtId) return false;
      if (searchText.trim()) {
        return t.name.toLowerCase().includes(searchText.trim().toLowerCase());
      }
      return true;
    });
  }, [talukas, districtId, searchText]);

  const multiLineData = React.useMemo(() => {
    if (!talukaId || chartSeries.length === 0) return [];
    const byTimestamp = new Map<string, Record<string, string | number>>();
    for (const pt of chartSeries) {
      const key = pt.created_at;
      const existing = byTimestamp.get(key) || {
        timeLabel: formatDateTimeIST(pt.created_at),
      };
      existing[pt.disaster_type] = pt.risk_score;
      byTimestamp.set(key, existing);
    }
    return Array.from(byTimestamp.values());
  }, [talukaId, chartSeries]);

  const handleSort = (col: "created_at" | "risk_score") => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("desc");
    }
    setPage(1);
  };

  const canExport = userRole === "authority" || userRole === "admin";
  const exportUrl = `/api/history/export?${buildQueryString(false)}`;
  const activeCount =
    (districtId ? 1 : 0) +
    (talukaId ? 1 : 0) +
    (searchText.trim() ? 1 : 0) +
    (typeFilter ? 1 : 0) +
    (levelFilter ? 1 : 0) +
    (onlyChanges ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prediction History"
        description="Historical risk score log, level transitions, and CSV export across Pune Division"
        actions={
          canExport ? (
            <a href={exportUrl}>
              <Button variant="secondary" size="sm">
                <Download className="h-3.5 w-3.5 text-zinc-700" strokeWidth={1.75} />
                <span>Download CSV</span>
              </Button>
            </a>
          ) : undefined
        }
      />

      {/* Single FilterBar */}
      <FilterBar
        activeCount={activeCount}
        onClear={() => {
          setDistrictId("");
          setTalukaId("");
          setSearchText("");
          setTypeFilter("");
          setLevelFilter("");
          setOnlyChanges(false);
          setPage(1);
        }}
        meta={`${total.toLocaleString("en-IN")} rows`}
      >
        <div className="flex items-center gap-1.5">
          <label htmlFor="hist-start" className="text-xs text-zinc-500">
            From
          </label>
          <Input
            id="hist-start"
            type="date"
            min={minAllowedDate}
            max={endDate}
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            className="h-10 sm:h-9 w-auto text-sm"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <label htmlFor="hist-end" className="text-xs text-zinc-500">
            To
          </label>
          <Input
            id="hist-end"
            type="date"
            min={startDate}
            max={defaultDateStr(0)}
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            className="h-10 sm:h-9 w-auto text-sm"
          />
        </div>

        <select
          aria-label="Filter by district"
          value={districtId}
          onChange={(e) => {
            setDistrictId(e.target.value);
            setTalukaId("");
            setPage(1);
          }}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Districts</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by taluka"
          value={talukaId}
          onChange={(e) => {
            setTalukaId(e.target.value);
            setPage(1);
          }}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Talukas</option>
          {visibleTalukas.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <Input
          type="text"
          placeholder="Search taluka..."
          value={searchText}
          onChange={(e) => {
            setSearchText(e.target.value);
            setPage(1);
          }}
          className="h-10 sm:h-9 w-full md:w-44 text-sm"
        />

        <select
          aria-label="Filter by hazard type"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Hazard Types</option>
          {HAZARD_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {DISASTER_TYPE_LABELS[c]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by risk level"
          value={levelFilter}
          onChange={(e) => {
            setLevelFilter(e.target.value);
            setPage(1);
          }}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Risk Levels</option>
          {(["critical", "high", "moderate", "low"] as RiskLevel[]).map((l) => (
            <option key={l} value={l}>
              {RISK_LEVEL_STYLES[l].label}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-xs text-zinc-700 cursor-pointer min-h-[40px] sm:min-h-0">
          <input
            type="checkbox"
            checked={onlyChanges}
            onChange={(e) => {
              setOnlyChanges(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 rounded border-zinc-300"
          />
          <span>Only level changes</span>
        </label>
      </FilterBar>

      {error && <ErrorState message={error} />}

      {/* Multi-line Chart when a single taluka is selected */}
      {talukaId && (
        <Card>
          <CardHeader>
            <CardTitle>
              Score Trend:{" "}
              {talukas.find((t) => t.id === talukaId)?.name || "Selected Taluka"}
            </CardTitle>
            <CardDescription>
              All 6 hazard categories with Low / Moderate / High / Critical threshold zones
            </CardDescription>
          </CardHeader>
          <CardContent>
            {multiLineData.length === 0 ? (
              <EmptyState
                message="No prediction history points in this date range for the selected taluka."
                className="border-0 py-8"
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={multiLineData} margin={{ top: 10, right: 16, left: -16, bottom: 8 }}>
                    <ReferenceArea y1={0} y2={30} fill={RISK_COLORS.low} fillOpacity={0.07} />
                    <ReferenceArea y1={31} y2={55} fill={RISK_COLORS.moderate} fillOpacity={0.07} />
                    <ReferenceArea y1={56} y2={80} fill={RISK_COLORS.high} fillOpacity={0.07} />
                    <ReferenceArea y1={81} y2={100} fill={RISK_COLORS.critical} fillOpacity={0.07} />
                    <CartesianGrid stroke="#71717a" strokeOpacity={0.2} vertical={false} />
                    <XAxis
                      dataKey="timeLabel"
                      tick={{ fontSize: 12, fill: "#52525b" }}
                      axisLine={{ stroke: "#e4e4e7" }}
                      tickLine={false}
                      minTickGap={36}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 12, fill: "#52525b" }}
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
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    {HAZARD_CATEGORIES.map((cat) => (
                      <Line
                        key={cat}
                        type="monotone"
                        dataKey={cat}
                        name={DISASTER_TYPE_LABELS[cat]}
                        stroke={CHART_SERIES_COLORS[cat]}
                        strokeWidth={1.75}
                        dot={false}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* History DataTable */}
      {loading ? (
        <TableSkeleton rows={8} cols={7} />
      ) : rows.length === 0 ? (
        <EmptyState message="No prediction history rows match the selected filters." />
      ) : (
        <DataTable
          footer={
            <DataTablePagination
              page={page}
              totalPages={totalPages}
              totalRows={total}
              loading={loading}
              onPrev={() => setPage((p) => Math.max(1, p - 1))}
              onNext={() => setPage((p) => Math.min(totalPages, p + 1))}
            />
          }
        >
          <DataTableHead>
            <tr>
              <DataTableHeaderCell>
                <button
                  type="button"
                  onClick={() => handleSort("created_at")}
                  className="hover:text-zinc-900"
                >
                  Predicted At (IST)
                  {sortBy === "created_at" ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell>Taluka</DataTableHeaderCell>
              <DataTableHeaderCell>District</DataTableHeaderCell>
              <DataTableHeaderCell>Hazard Type</DataTableHeaderCell>
              <DataTableHeaderCell>Level</DataTableHeaderCell>
              <DataTableHeaderCell numeric>
                <button
                  type="button"
                  onClick={() => handleSort("risk_score")}
                  className="hover:text-zinc-900"
                >
                  Score
                  {sortBy === "risk_score" ? (sortDir === "asc" ? " ↑" : " ↓") : ""}
                </button>
              </DataTableHeaderCell>
              <DataTableHeaderCell>Reason</DataTableHeaderCell>
              <DataTableHeaderCell>Valid Until (IST)</DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {rows.map((row) => (
              <DataTableRow key={row.id}>
                <DataTableCell className="text-xs text-zinc-600 tabular-nums">
                  {formatDateTimeIST(row.created_at)}
                </DataTableCell>
                <DataTableCell className="font-medium text-zinc-900">
                  {row.taluka_name}
                </DataTableCell>
                <DataTableCell className="text-zinc-600">{row.district_name}</DataTableCell>
                <DataTableCell>
                  <span className="inline-flex items-center gap-1.5">
                    <span>{DISASTER_TYPE_LABELS[row.disaster_type]}</span>
                    {row.is_informational && <InfoBadge />}
                  </span>
                </DataTableCell>
                <DataTableCell>
                  <span className="inline-flex items-center gap-1.5">
                    <RiskBadge level={row.risk_level} />
                    {onlyChanges && row.previous_level && (
                      <span className="text-xs text-zinc-500">
                        from {RISK_LEVEL_STYLES[row.previous_level].label}
                      </span>
                    )}
                  </span>
                </DataTableCell>
                <DataTableCell numeric className="font-medium text-zinc-900">
                  {row.risk_score}
                </DataTableCell>
                <DataTableCell
                  className="text-zinc-600 max-w-[280px]"
                  truncateText={row.reason || undefined}
                >
                  {row.reason || "—"}
                </DataTableCell>
                <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                  {formatDateTimeIST(row.valid_until)}
                </DataTableCell>
              </DataTableRow>
            ))}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
