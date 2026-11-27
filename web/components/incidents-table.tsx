"use client";

import * as React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  DISASTER_TYPES,
  DISASTER_TYPE_LABELS,
  SEVERITY_LEVELS,
  SEVERITY_LABELS,
  INCIDENT_STATUSES,
  STATUS_LABELS,
  DisasterType,
  SeverityLevel,
  IncidentStatus,
} from "@/lib/incidents";
import { formatDateTimeIST } from "@/lib/format";
import { SeverityBadge, StatusBadge } from "@/components/shared/badges";
import { SendableLocation } from "@/components/shared/sendable-location";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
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

interface IncidentRow {
  id: string;
  title: string;
  type: DisasterType;
  severity: SeverityLevel;
  status: IncidentStatus;
  lat?: number | null;
  lon?: number | null;
  is_guest?: boolean;
  guest_category?: string | null;
  created_at: string;
  talukas: {
    id: string;
    name: string;
    lat?: number | null;
    lon?: number | null;
    districts: {
      id: string;
      name: string;
    } | null;
  } | null;
}

interface IncidentsTableProps {
  districts: DistrictOption[];
  userRole: UserRole;
  initialDistrictId?: string;
}

export function IncidentsTable({
  districts,
  userRole,
  initialDistrictId = "",
}: IncidentsTableProps) {
  const [incidents, setIncidents] = React.useState<IncidentRow[]>([]);
  const [total, setTotal] = React.useState(0);
  const [page, setPage] = React.useState(1);
  const [districtId, setDistrictId] = React.useState(initialDistrictId);
  const [typeFilter, setTypeFilter] = React.useState("");
  const [severityFilter, setSeverityFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const fetchIncidents = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (districtId) params.set("district_id", districtId);
      if (typeFilter) params.set("type", typeFilter);
      if (severityFilter) params.set("severity", severityFilter);
      if (statusFilter) params.set("status", statusFilter);

      const res = await fetch(`/api/incidents?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Failed to load incidents.");
        setIncidents([]);
      } else {
        setIncidents(data.incidents || []);
        setTotal(data.total ?? 0);
      }
    } catch {
      setError("Network error while loading incidents.");
      setIncidents([]);
    } finally {
      setLoading(false);
    }
  }, [page, districtId, typeFilter, severityFilter, statusFilter]);

  React.useEffect(() => {
    fetchIncidents();
  }, [fetchIncidents]);

  const handleFilterChange =
    (setter: React.Dispatch<React.SetStateAction<string>>) =>
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      setter(e.target.value);
      setPage(1);
    };

  const resetFilters = () => {
    setDistrictId("");
    setTypeFilter("");
    setSeverityFilter("");
    setStatusFilter("");
    setPage(1);
  };

  const activeCount =
    (districtId ? 1 : 0) +
    (typeFilter ? 1 : 0) +
    (severityFilter ? 1 : 0) +
    (statusFilter ? 1 : 0);

  return (
    <div className="space-y-5">
      <FilterBar
        activeCount={activeCount}
        onClear={resetFilters}
        meta={`${userRole === "citizen" ? "Your reports" : "All reports"} · ${total}`}
      >
        <select
          aria-label="Filter by district"
          value={districtId}
          onChange={handleFilterChange(setDistrictId)}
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
          aria-label="Filter by type"
          value={typeFilter}
          onChange={handleFilterChange(setTypeFilter)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Types</option>
          {DISASTER_TYPES.map((t) => (
            <option key={t} value={t}>
              {DISASTER_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={handleFilterChange(setSeverityFilter)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Severities</option>
          {SEVERITY_LEVELS.map((s) => (
            <option key={s} value={s}>
              {SEVERITY_LABELS[s]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={handleFilterChange(setStatusFilter)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All Statuses</option>
          {INCIDENT_STATUSES.map((st) => (
            <option key={st} value={st}>
              {STATUS_LABELS[st]}
            </option>
          ))}
        </select>
      </FilterBar>

      {error && <ErrorState message={error} onRetry={fetchIncidents} />}

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : incidents.length === 0 ? (
        <EmptyState
          message="No incidents match the selected criteria."
          action={
            <Link href="/dashboard/incidents/new">
              <Button variant="outline" size="sm">
                Report an incident
              </Button>
            </Link>
          }
        />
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
              <DataTableHeaderCell>Title</DataTableHeaderCell>
              <DataTableHeaderCell>Location</DataTableHeaderCell>
              <DataTableHeaderCell>Type</DataTableHeaderCell>
              <DataTableHeaderCell>Severity</DataTableHeaderCell>
              <DataTableHeaderCell>Status</DataTableHeaderCell>
              <DataTableHeaderCell>Reported (IST)</DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {incidents.map((incident) => (
              <DataTableRow key={incident.id}>
                <DataTableCell
                  className="font-medium text-zinc-900 max-w-[280px]"
                  truncateText={incident.title}
                >
                  <Link
                    href={`/dashboard/incidents/${incident.id}`}
                    className="hover:underline underline-offset-4 rounded-[4px]"
                  >
                    {incident.title}
                  </Link>
                  {incident.is_guest && (
                    <span className="ml-2 inline-flex items-center rounded-[4px] border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                      Guest SOS (unverified)
                    </span>
                  )}
                </DataTableCell>
                <DataTableCell className="text-zinc-600">
                  <div>
                    {incident.talukas?.name || "—"}
                    {incident.talukas?.districts?.name
                      ? `, ${incident.talukas.districts.name}`
                      : ""}
                  </div>
                  <SendableLocation
                    variant="compact"
                    location={{
                      title: incident.title,
                      type: incident.type,
                      severity: incident.severity,
                      talukaName: incident.talukas?.name,
                      districtName: incident.talukas?.districts?.name,
                      lat: incident.lat,
                      lon: incident.lon,
                      fallbackLat: incident.talukas?.lat,
                      fallbackLon: incident.talukas?.lon,
                      incidentId: incident.id,
                    }}
                  />
                </DataTableCell>
                <DataTableCell>{DISASTER_TYPE_LABELS[incident.type]}</DataTableCell>
                <DataTableCell>
                  <SeverityBadge severity={incident.severity} />
                </DataTableCell>
                <DataTableCell>
                  <StatusBadge status={incident.status} />
                </DataTableCell>
                <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                  {formatDateTimeIST(incident.created_at)}
                </DataTableCell>
              </DataTableRow>
            ))}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
