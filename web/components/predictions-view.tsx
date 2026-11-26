"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DISASTER_TYPE_LABELS, DisasterType } from "@/lib/incidents";
import { RISK_LEVEL_STYLES, type RiskLevel } from "@/lib/risk";
import { formatDateTimeIST } from "@/lib/format";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { RiskBadge, InfoBadge } from "@/components/shared/badges";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { FreshnessIndicator } from "@/components/shared/freshness-indicator";
import { Disclaimer } from "@/components/shared/disclaimer";
import { UserRole } from "@/lib/rbac";

export type { RiskLevel };

export interface PredictionRow {
  id: string;
  taluka_id: string;
  taluka_name: string;
  district_id: string;
  district_name: string;
  disaster_type: DisasterType;
  risk_score: number;
  risk_level: RiskLevel;
  reason: string | null;
  is_informational: boolean;
  valid_from: string;
  valid_until: string;
  created_at: string;
}

interface DistrictOption {
  id: string;
  name: string;
}

interface PredictionsViewProps {
  rows: PredictionRow[];
  districts: DistrictOption[];
  userRole: UserRole;
  lastSuccessAt: string | null;
  initialDistrictId?: string;
}

const PREDICTION_TYPES: DisasterType[] = [
  "heavy_rain",
  "flood",
  "landslide",
  "fire",
  "earthquake",
  "cyclone",
];

const RISK_LEVELS: RiskLevel[] = ["critical", "high", "moderate", "low"];

export function PredictionsView({
  rows,
  districts,
  userRole,
  lastSuccessAt,
  initialDistrictId = "",
}: PredictionsViewProps) {
  const router = useRouter();
  const [districtFilter, setDistrictFilter] = React.useState(initialDistrictId);
  const [typeFilter, setTypeFilter] = React.useState("");
  const [levelFilter, setLevelFilter] = React.useState("");
  const [expandedRowId, setExpandedRowId] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState(false);
  const [runError, setRunError] = React.useState<string | null>(null);
  const [runMessage, setRunMessage] = React.useState<string | null>(null);

  const counts = React.useMemo(() => {
    const c: Record<RiskLevel, number> = {
      critical: 0,
      high: 0,
      moderate: 0,
      low: 0,
    };
    for (const r of rows) {
      c[r.risk_level] = (c[r.risk_level] || 0) + 1;
    }
    return c;
  }, [rows]);

  const filtered = React.useMemo(() => {
    return rows
      .filter((r) => {
        if (districtFilter && r.district_id !== districtFilter) return false;
        if (typeFilter && r.disaster_type !== typeFilter) return false;
        if (levelFilter && r.risk_level !== levelFilter) return false;
        return true;
      })
      .sort((a, b) => b.risk_score - a.risk_score);
  }, [rows, districtFilter, typeFilter, levelFilter]);

  const activeFilterCount =
    (districtFilter ? 1 : 0) + (typeFilter ? 1 : 0) + (levelFilter ? 1 : 0);

  const handleRunNow = async () => {
    setRunning(true);
    setRunError(null);
    setRunMessage(null);
    try {
      const res = await fetch("/api/predictions/run", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setRunError(data.error || "Failed to execute prediction run.");
      } else {
        setRunMessage(
          `Run completed (${data.status}): ${data.predictions_created} predictions, ${data.alerts_queued} alert(s) queued.`
        );
        router.refresh();
      }
    } catch {
      setRunError("Network error triggering prediction run.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Risk Predictions"
        description="Rule-based hazard assessments across all 58 Pune Division talukas"
        meta={
          <FreshnessIndicator
            timestamp={lastSuccessAt}
            prefix="Last prediction run"
            showExactIST
          />
        }
        actions={
          userRole === "admin" ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleRunNow}
              disabled={running}
            >
              <Play className="h-3.5 w-3.5 text-zinc-700" strokeWidth={1.75} />
              <span>{running ? "Running predictions..." : "Run prediction now"}</span>
            </Button>
          ) : undefined
        }
      />

      {runError && <ErrorState message={runError} />}
      {runMessage && (
        <div
          role="status"
          className="rounded-[8px] border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
        >
          {runMessage}
        </div>
      )}

      {/* Counts per Risk Level */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {RISK_LEVELS.map((lvl) => (
          <StatCard
            key={lvl}
            label={RISK_LEVEL_STYLES[lvl].label}
            value={counts[lvl]}
            dotLevel={lvl}
          />
        ))}
      </div>

      {/* Filters */}
      <FilterBar
        activeCount={activeFilterCount}
        onClear={() => {
          setDistrictFilter("");
          setTypeFilter("");
          setLevelFilter("");
        }}
        meta={`Showing ${filtered.length} of ${rows.length}`}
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

        <select
          aria-label="Filter by disaster type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Disaster Types</option>
          {PREDICTION_TYPES.map((t) => (
            <option key={t} value={t}>
              {DISASTER_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by risk level"
          value={levelFilter}
          onChange={(e) => setLevelFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Risk Levels</option>
          {RISK_LEVELS.map((l) => (
            <option key={l} value={l}>
              {RISK_LEVEL_STYLES[l].label}
            </option>
          ))}
        </select>
      </FilterBar>

      {/* Assessments DataTable */}
      {filtered.length === 0 ? (
        <EmptyState
          message="No predictions match the selected filters."
          action={
            activeFilterCount > 0 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setDistrictFilter("");
                  setTypeFilter("");
                  setLevelFilter("");
                }}
              >
                Reset filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <DataTable>
          <DataTableHead>
            <tr>
              <DataTableHeaderCell>Taluka</DataTableHeaderCell>
              <DataTableHeaderCell>District</DataTableHeaderCell>
              <DataTableHeaderCell>Disaster Type</DataTableHeaderCell>
              <DataTableHeaderCell>Risk Level</DataTableHeaderCell>
              <DataTableHeaderCell numeric>Score</DataTableHeaderCell>
              <DataTableHeaderCell>Reason</DataTableHeaderCell>
              <DataTableHeaderCell>Predicted (IST)</DataTableHeaderCell>
              <DataTableHeaderCell>Valid Until (IST)</DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {filtered.map((row) => {
              const isExpanded = expandedRowId === row.id;
              return (
                <DataTableRow key={row.id}>
                  <DataTableCell className="font-medium text-zinc-900">
                    {row.taluka_name}
                  </DataTableCell>
                  <DataTableCell className="text-zinc-600">
                    {row.district_name}
                  </DataTableCell>
                  <DataTableCell>
                    <span className="inline-flex items-center gap-1.5">
                      <span>{DISASTER_TYPE_LABELS[row.disaster_type]}</span>
                      {row.is_informational && <InfoBadge />}
                    </span>
                  </DataTableCell>
                  <DataTableCell>
                    <RiskBadge level={row.risk_level} />
                  </DataTableCell>
                  <DataTableCell numeric>
                    <div className="inline-flex items-center justify-end gap-2">
                      <div className="h-1 w-14 rounded-full bg-zinc-100 overflow-hidden">
                        <div
                          className={`h-full ${RISK_LEVEL_STYLES[row.risk_level].barClass}`}
                          style={{
                            width: `${Math.min(100, Math.max(0, row.risk_score))}%`,
                          }}
                        />
                      </div>
                      <span className="font-medium text-zinc-900 w-7 text-right">
                        {row.risk_score}
                      </span>
                    </div>
                  </DataTableCell>
                  <DataTableCell
                    className={
                      isExpanded
                        ? "whitespace-normal max-w-md py-2 text-zinc-600"
                        : "text-zinc-600 max-w-[280px]"
                    }
                    truncateText={!isExpanded ? row.reason || undefined : undefined}
                  >
                    {row.reason ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRowId(isExpanded ? null : row.id)
                        }
                        title={row.reason}
                        className={
                          isExpanded
                            ? "text-left text-sm text-zinc-600 hover:text-zinc-900"
                            : "block w-full truncate text-left text-sm text-zinc-600 hover:text-zinc-900"
                        }
                      >
                        {row.reason}
                      </button>
                    ) : (
                      "—"
                    )}
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                    {formatDateTimeIST(row.created_at)}
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                    {formatDateTimeIST(row.valid_until)}
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}

      <Disclaimer note="Note: Earthquakes cannot be predicted; this shows static seismic hazard plus recent activity." />
    </div>
  );
}
