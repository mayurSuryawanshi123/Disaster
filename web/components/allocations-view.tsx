"use client";

import * as React from "react";
import Link from "next/link";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/badges";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { Modal } from "@/components/shared/modal";
import { formatDateTimeIST, formatInteger } from "@/lib/format";
import {
  ALLOCATION_KINDS,
  ALLOCATION_KIND_LABELS,
  ALLOCATION_STATUSES,
  ALLOCATION_STATUS_LABELS,
  AllocationKind,
  AllocationStatus,
} from "@/lib/resources";
import { UserRole } from "@/lib/rbac";

export interface AllocationRow {
  id: string;
  incident_id: string;
  kind: AllocationKind;
  resource_type_id: string | null;
  quantity: number | null;
  shelter_id: string | null;
  team_id: string | null;
  from_taluka_id: string | null;
  status: AllocationStatus;
  note: string | null;
  created_at: string;
  updated_at: string;
  incidents: {
    id: string;
    title: string;
    type: string;
    severity: string;
    status: string;
    talukas: {
      id: string;
      name: string;
      district_id: string;
      districts: { id: string; name: string } | null;
    } | null;
  } | null;
  resource_types: { id: string; name: string; unit: string } | null;
  shelters: { id: string; name: string; address: string; status: string } | null;
  rescue_teams: { id: string; name: string; speciality: string; status: string } | null;
  from_taluka: { id: string; name: string; districts: { id: string; name: string } | null } | null;
}

interface AllocationEventRow {
  id: string;
  allocation_id: string;
  user_id: string | null;
  old_status: AllocationStatus | null;
  new_status: AllocationStatus;
  note: string | null;
  created_at: string;
}

interface AllocationsViewProps {
  initialAllocations: AllocationRow[];
  districts: Array<{ id: string; name: string }>;
  userRole: UserRole;
}

export function describeAllocation(a: AllocationRow): string {
  if (a.kind === "resource") {
    const qty = formatInteger(a.quantity);
    const name = a.resource_types?.name || "Resource";
    const unit = a.resource_types?.unit || "units";
    const from = a.from_taluka?.name ? ` from ${a.from_taluka.name}` : "";
    return `${qty} ${unit} ${name}${from}`;
  }
  if (a.kind === "shelter") {
    const beds = a.quantity ? ` (${formatInteger(a.quantity)} beds)` : "";
    return `${a.shelters?.name || "Shelter"}${beds}`;
  }
  return `${a.rescue_teams?.name || "Rescue Team"}`;
}

export function AllocationsView({
  initialAllocations,
  districts,
  userRole,
}: AllocationsViewProps) {
  const isStaff = userRole === "authority" || userRole === "admin";
  const [allocations, setAllocations] = React.useState<AllocationRow[]>(initialAllocations);
  const [statusFilter, setStatusFilter] = React.useState("");
  const [kindFilter, setKindFilter] = React.useState("");
  const [districtFilter, setDistrictFilter] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);

  // Detail modal with timeline
  const [detailAlloc, setDetailAlloc] = React.useState<AllocationRow | null>(null);
  const [events, setEvents] = React.useState<AllocationEventRow[]>([]);
  const [eventsLoading, setEventsLoading] = React.useState(false);

  const fetchAllocations = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/allocations", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load allocations.");
        return;
      }
      setAllocations(data.allocations || []);
    } catch {
      setError("Network error while loading allocations.");
    }
  }, []);

  const openDetail = async (a: AllocationRow) => {
    setDetailAlloc(a);
    setEvents([]);
    setEventsLoading(true);
    try {
      const res = await fetch(`/api/allocations/${a.id}`, { cache: "no-store" });
      const data = await res.json();
      if (res.ok) {
        setEvents(data.events || []);
      }
    } finally {
      setEventsLoading(false);
    }
  };

  const handleTransition = async (
    allocationId: string,
    nextStatus: "approved" | "dispatched" | "delivered" | "cancelled"
  ) => {
    setBusyId(allocationId);
    setError(null);
    try {
      const res = await fetch(`/api/allocations/${allocationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to update allocation status.");
        return;
      }
      await fetchAllocations();
      if (detailAlloc?.id === allocationId) {
        const detRes = await fetch(`/api/allocations/${allocationId}`, {
          cache: "no-store",
        });
        const detData = await detRes.json();
        if (detRes.ok) {
          setDetailAlloc(detData.allocation);
          setEvents(detData.events || []);
        }
      }
    } catch {
      setError("Network error while updating allocation.");
    } finally {
      setBusyId(null);
    }
  };

  const filtered = React.useMemo(() => {
    return allocations.filter((a) => {
      if (statusFilter && a.status !== statusFilter) return false;
      if (kindFilter && a.kind !== kindFilter) return false;
      if (districtFilter && a.incidents?.talukas?.district_id !== districtFilter)
        return false;
      return true;
    });
  }, [allocations, statusFilter, kindFilter, districtFilter]);

  const activeFilters =
    (statusFilter ? 1 : 0) + (kindFilter ? 1 : 0) + (districtFilter ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Allocations"
        description={
          userRole === "volunteer"
            ? "Resource, shelter, and dispatch allocations assigned to your rescue team"
            : "Track resource, shelter, and rescue team allocations across incidents"
        }
      />

      {error && <ErrorState message={error} onRetry={fetchAllocations} />}

      <FilterBar
        activeCount={activeFilters}
        onClear={() => {
          setStatusFilter("");
          setKindFilter("");
          setDistrictFilter("");
        }}
        meta={`${filtered.length} allocation(s)`}
      >
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All statuses</option>
          {ALLOCATION_STATUSES.map((st) => (
            <option key={st} value={st}>
              {ALLOCATION_STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by kind"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All kinds</option>
          {ALLOCATION_KINDS.map((k) => (
            <option key={k} value={k}>
              {ALLOCATION_KIND_LABELS[k]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by district"
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All districts</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </FilterBar>

      {filtered.length === 0 ? (
        <EmptyState message="No allocations match your current filters." />
      ) : (
        <DataTable>
          <DataTableHead>
            <tr>
              <DataTableHeaderCell stickyLeft>Incident</DataTableHeaderCell>
              <DataTableHeaderCell>Kind</DataTableHeaderCell>
              <DataTableHeaderCell>Allocation</DataTableHeaderCell>
              <DataTableHeaderCell>District / Taluka</DataTableHeaderCell>
              <DataTableHeaderCell>Status</DataTableHeaderCell>
              <DataTableHeaderCell>Created</DataTableHeaderCell>
              <DataTableHeaderCell>Actions</DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {filtered.map((a) => (
              <DataTableRow key={a.id}>
                <DataTableCell stickyLeft className="max-w-[220px]">
                  <Link
                    href={`/dashboard/incidents/${a.incident_id}`}
                    className="font-medium text-zinc-900 hover:underline underline-offset-4 truncate block"
                    title={a.incidents?.title || a.incident_id}
                  >
                    {a.incidents?.title || "Incident"}
                  </Link>
                </DataTableCell>
                <DataTableCell>
                  <span className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs font-medium text-zinc-700">
                    {ALLOCATION_KIND_LABELS[a.kind]}
                  </span>
                </DataTableCell>
                <DataTableCell truncateText={describeAllocation(a)}>
                  {describeAllocation(a)}
                </DataTableCell>
                <DataTableCell className="text-xs text-zinc-600">
                  {a.incidents?.talukas?.name || "—"},{" "}
                  {a.incidents?.talukas?.districts?.name || "—"}
                </DataTableCell>
                <DataTableCell>
                  <StatusBadge status={a.status} />
                </DataTableCell>
                <DataTableCell className="text-xs text-zinc-500 tabular-nums">
                  {formatDateTimeIST(a.created_at)} IST
                </DataTableCell>
                <DataTableCell>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openDetail(a)}
                    >
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Timeline</span>
                    </Button>
                    {isStaff && a.status === "requested" && (
                      <Button
                        size="sm"
                        disabled={busyId === a.id}
                        onClick={() => handleTransition(a.id, "approved")}
                      >
                        Approve
                      </Button>
                    )}
                    {a.status === "approved" && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === a.id}
                        onClick={() => handleTransition(a.id, "dispatched")}
                      >
                        Dispatch
                      </Button>
                    )}
                    {a.status === "dispatched" && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === a.id}
                        onClick={() => handleTransition(a.id, "delivered")}
                      >
                        Deliver
                      </Button>
                    )}
                    {isStaff &&
                      (a.status === "requested" ||
                        a.status === "approved" ||
                        a.status === "dispatched") && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === a.id}
                          onClick={() => handleTransition(a.id, "cancelled")}
                          className="text-red-600 hover:text-red-700"
                        >
                          Cancel
                        </Button>
                      )}
                  </div>
                </DataTableCell>
              </DataTableRow>
            ))}
          </tbody>
        </DataTable>
      )}

      {/* Allocation Detail & Event Timeline Modal */}
      <Modal
        open={Boolean(detailAlloc)}
        onClose={() => setDetailAlloc(null)}
        title={detailAlloc ? `Allocation · ${ALLOCATION_KIND_LABELS[detailAlloc.kind]}` : "Allocation"}
        description={detailAlloc ? describeAllocation(detailAlloc) : undefined}
        maxWidthClass="max-w-lg"
      >
        {detailAlloc && (
          <div className="space-y-4 text-sm">
            <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Incident</span>
                <Link
                  href={`/dashboard/incidents/${detailAlloc.incident_id}`}
                  className="font-medium text-zinc-900 underline underline-offset-4"
                >
                  {detailAlloc.incidents?.title || detailAlloc.incident_id}
                </Link>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Current Status</span>
                <StatusBadge status={detailAlloc.status} />
              </div>
              {detailAlloc.note && (
                <div className="pt-1 border-t border-zinc-200 text-zinc-700">
                  Note: {detailAlloc.note}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-zinc-900 uppercase tracking-wide">
                Event Timeline
              </h3>
              {eventsLoading ? (
                <p className="text-xs text-zinc-500">Loading timeline...</p>
              ) : events.length === 0 ? (
                <p className="text-xs text-zinc-500">No events recorded yet.</p>
              ) : (
                <ol className="relative ml-2 border-l border-zinc-200 space-y-4 pl-5">
                  {events.map((ev) => (
                    <li key={ev.id} className="relative space-y-1">
                      <span
                        className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border border-white bg-zinc-900"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {ev.old_status && (
                          <>
                            <span className="text-zinc-500">
                              {ALLOCATION_STATUS_LABELS[ev.old_status]}
                            </span>
                            <span className="text-zinc-400">&rarr;</span>
                          </>
                        )}
                        <StatusBadge status={ev.new_status} />
                        <span className="text-zinc-500 ml-auto tabular-nums">
                          {formatDateTimeIST(ev.created_at)} IST
                        </span>
                      </div>
                      {ev.note && (
                        <p className="text-xs text-zinc-700 leading-snug">{ev.note}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
