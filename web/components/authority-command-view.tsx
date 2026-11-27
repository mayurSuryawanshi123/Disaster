"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  ClipboardCheck,
  History,
  LifeBuoy,
  Megaphone,
  Package,
  Play,
  ShieldCheck,
  UserPlus,
  X,
  XCircle,
} from "lucide-react";
import {
  AddStaffModal,
  type CreatedStaffResult,
  type StaffScopeOptions,
} from "@/components/add-staff-modal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import {
  PriorityBadge,
  RiskBadge,
  RoleBadge,
  SeverityBadge,
  StatusBadge,
  TaskStatusBadge,
} from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import { ROLE_LABELS, type UserRole } from "@/lib/permissions";
import type { RiskLevel, SeverityLevel } from "@/lib/risk";
import type { IncidentStatus } from "@/lib/incidents";
import type { ShelterStatus, TeamStatus } from "@/lib/resources";
import type { TaskPriority, TaskStatus } from "@/lib/tasks";

export interface PendingAllocationRow {
  id: string;
  kind: string;
  quantity: number | null;
  note: string | null;
  created_at: string;
  incidents: { id: string; title: string } | null;
  resource_types: { name: string; unit: string } | null;
  shelters: { name: string } | null;
  rescue_teams: { name: string } | null;
}

export interface AuthorityAlertRow {
  id: string;
  disaster_type: string;
  level: RiskLevel;
  title: string;
  taluka_ids: string[];
  valid_until: string;
  status: "sent" | "cancelled";
  source: "auto" | "manual";
  created_at: string;
}

export interface AuthorityIncidentRow {
  id: string;
  title: string;
  type: string;
  severity: SeverityLevel;
  status: IncidentStatus;
  is_guest: boolean;
  created_at: string;
  taluka_id: string;
  talukas: { id: string; name: string; district_id: string } | null;
}

export interface AuthorityShelterRow {
  id: string;
  name: string;
  taluka_id: string;
  capacity: number;
  current_occupancy: number;
  status: ShelterStatus;
  talukas: { name: string; district_id: string } | null;
}

export interface AuthorityStockRow {
  id: string;
  quantity_available: number;
  taluka_id: string;
  resource_types: { name: string; unit: string } | null;
  talukas: { name: string; district_id: string } | null;
}

export interface AuthorityTeamRow {
  id: string;
  name: string;
  speciality: string;
  status: TeamStatus;
  member_count: number;
  taluka_id: string;
  talukas: { name: string; district_id: string } | null;
}

export interface AuthorityIngestionRow {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: "success" | "partial" | "failed";
  talukas_ok: number;
  talukas_failed: number;
  error: string | null;
}

interface AuditLogRow {
  id: string;
  action: string;
  entity: string;
  entity_id: string;
  actor_name: string;
  actor_role: string;
  details: Record<string, unknown>;
  created_at: string;
}

type CommandTab = "approvals" | "incidents" | "logistics" | "staff" | "system";

export function AuthorityCommandView({
  role,
  scopeLabel,
  pendingAllocations: initialAllocations,
  pendingAlertEventsCount,
  activeAlerts: initialAlerts,
  activeIncidents: initialIncidents,
  shelters: initialShelters,
  lowStockItems,
  rescueTeams: initialTeams,
  overdueTasks,
  staffCounts,
  ingestionRuns,
  scopeOptions,
}: {
  role: UserRole;
  scopeLabel: string;
  pendingAllocations: PendingAllocationRow[];
  pendingAlertEventsCount: number;
  activeAlerts: AuthorityAlertRow[];
  activeIncidents: AuthorityIncidentRow[];
  shelters: AuthorityShelterRow[];
  lowStockItems: AuthorityStockRow[];
  rescueTeams: AuthorityTeamRow[];
  overdueTasks: Array<{
    id: string;
    title: string;
    priority: TaskPriority;
    status: TaskStatus;
    due_at: string | null;
  }>;
  staffCounts: Array<{ role: string; count: number }>;
  ingestionRuns: AuthorityIngestionRow[];
  scopeOptions?: StaffScopeOptions;
}) {
  const router = useRouter();
  const [tab, setTab] = React.useState<CommandTab>("approvals");
  const [addStaffOpen, setAddStaffOpen] = React.useState(false);
  const [createdStaff, setCreatedStaff] = React.useState<CreatedStaffResult | null>(null);
  const [allocations, setAllocations] = React.useState(initialAllocations);
  const [alerts, setAlerts] = React.useState(initialAlerts);
  const [incidents, setIncidents] = React.useState(initialIncidents);
  const [shelters, setShelters] = React.useState(initialShelters);
  const [teams, setTeams] = React.useState(initialTeams);

  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [runningPreds, setRunningPreds] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Audit log explorer
  const [auditLogs, setAuditLogs] = React.useState<AuditLogRow[]>([]);
  const [auditLoading, setAuditLoading] = React.useState(false);
  const [auditFilter, setAuditFilter] = React.useState("");

  const loadAuditLogs = React.useCallback(async (actionFilter?: string) => {
    setAuditLoading(true);
    try {
      const qs = new URLSearchParams({ limit: "40" });
      if (actionFilter && actionFilter.trim()) {
        qs.set("action", actionFilter.trim());
      }
      const res = await fetch(`/api/audit?${qs.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setAuditLogs(Array.isArray(data.logs) ? data.logs : []);
      } else {
        setError(data.error || "Could not load audit logs.");
      }
    } catch {
      setError("Network error while loading audit logs.");
    } finally {
      setAuditLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (tab === "system" && auditLogs.length === 0) {
      void loadAuditLogs();
    }
  }, [tab, auditLogs.length, loadAuditLogs]);

  async function decideAllocation(id: string, status: "approved" | "cancelled") {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/allocations/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          note:
            status === "approved"
              ? "Approved from Authority Command"
              : "Rejected from Authority Command",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Allocation update failed.");
        return;
      }
      setAllocations((prev) => prev.filter((a) => a.id !== id));
      setMessage(`Allocation ${status}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function decideIncident(id: string, status: "verified" | "rejected") {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/incidents/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          note:
            status === "verified"
              ? "Verified via Authority Command"
              : "Rejected via Authority Command",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Incident update failed.");
        return;
      }
      setIncidents((prev) =>
        status === "rejected"
          ? prev.filter((inc) => inc.id !== id)
          : prev.map((inc) => (inc.id === id ? { ...inc, status } : inc))
      );
      setMessage(`Incident marked ${status}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelAlert(id: string) {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/alerts/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to cancel alert.");
        return;
      }
      setAlerts((prev) => prev.filter((a) => a.id !== id));
      setMessage("Alert cancelled.");
    } finally {
      setBusyId(null);
    }
  }

  async function adjustShelter(id: string, delta: number) {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/shelters/${encodeURIComponent(id)}/occupancy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta, note: "Adjusted from Authority Command" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Occupancy adjustment failed.");
        return;
      }
      if (json.shelter) {
        setShelters((prev) =>
          prev.map((s) => (s.id === id ? { ...s, ...json.shelter } : s))
        );
      }
      setMessage("Shelter occupancy updated.");
    } finally {
      setBusyId(null);
    }
  }

  async function setTeamStatus(id: string, status: TeamStatus) {
    setBusyId(id);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Team status update failed.");
        return;
      }
      setTeams((prev) => prev.map((t) => (t.id === id ? { ...t, status } : t)));
      setMessage(`Rescue team set to ${status.replace("_", " ")}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRunPredictions() {
    setRunningPreds(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/predictions/run", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to execute predictions.");
        return;
      }
      setMessage(
        `Predictions complete: ${json.predictions_created ?? 0} scored (${json.alerts_queued ?? 0} alerts queued).`
      );
    } finally {
      setRunningPreds(false);
    }
  }

  const unverifiedCount = incidents.filter((i) => i.status === "reported").length;
  const nearFullShelters = shelters.filter(
    (s) => s.status === "near_full" || s.status === "full"
  ).length;
  const availableTeams = teams.filter((t) => t.status === "available").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Authority Command & Control"
        description={`Full check & management across ${scopeLabel}`}
        actions={<RoleBadge role={role} />}
      />

      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-[8px] border border-zinc-200 bg-white p-3">
        <Button
          type="button"
          size="sm"
          variant="default"
          onClick={() => setAddStaffOpen(true)}
        >
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Add Officer / Staff
        </Button>
        <Link href="/dashboard/users">
          <Button type="button" size="sm" variant="outline">
            Manage Users
          </Button>
        </Link>
        <Link href="/dashboard/alerts">
          <Button type="button" size="sm" variant="outline">
            <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
            Broadcast Alert
          </Button>
        </Link>
        <Link href="/dashboard/tasks/new">
          <Button type="button" size="sm" variant="outline">
            <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Assign Task
          </Button>
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={runningPreds}
          onClick={() => void handleRunPredictions()}
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {runningPreds ? "Running predictions..." : "Run Predictions Now"}
        </Button>
        <Link href="/dashboard/teams" className="text-xs font-medium text-zinc-700 hover:underline px-2">
          Teams
        </Link>
        <Link href="/dashboard/shelters" className="text-xs font-medium text-zinc-700 hover:underline px-2">
          Shelters
        </Link>
        <Link href="/dashboard/resources" className="text-xs font-medium text-zinc-700 hover:underline px-2">
          Resources
        </Link>
        <Link href="/dashboard/map" className="text-xs font-medium text-zinc-700 hover:underline px-2">
          Live Map
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard label="Pending Approvals" value={allocations.length} hint="Resource & team reqs" />
        <StatCard label="Unverified Reports" value={unverifiedCount} hint="Incl. Guest SOS" />
        <StatCard label="Active Alerts" value={alerts.length} hint={`${pendingAlertEventsCount} queued outbox`} />
        <StatCard label="Shelters Near/Full" value={nearFullShelters} hint={`${shelters.length} active total`} />
        <StatCard label="Available Teams" value={availableTeams} hint={`${teams.length} teams total`} />
        <StatCard label="Overdue Tasks" value={overdueTasks.length} hint="Past deadline" />
      </div>

      {createdStaff && (
        <div
          role="status"
          className="rounded-[6px] border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs text-green-900 space-y-1"
        >
          <p className="font-semibold">
            Created {ROLE_LABELS[createdStaff.role as UserRole] || createdStaff.role}:{" "}
            <span className="font-mono">{createdStaff.email}</span>
          </p>
          {createdStaff.temporary_password && (
            <p>
              Temporary password (shown once):{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold border border-green-300">
                {createdStaff.temporary_password}
              </code>
            </p>
          )}
        </div>
      )}

      {message && (
        <div
          role="status"
          className="rounded-[6px] border border-green-200 bg-green-50 px-3.5 py-2 text-xs font-medium text-green-800"
        >
          {message}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800"
        >
          {error}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-zinc-200 pb-2">
        {(
          [
            { id: "approvals", label: `Approvals & Alerts (${allocations.length + alerts.length})`, icon: ShieldCheck },
            { id: "incidents", label: `Incidents & SOS (${incidents.length})`, icon: AlertTriangle },
            { id: "logistics", label: `Shelters, Stock & Teams`, icon: Building2 },
            { id: "staff", label: `Tasks & Staff (${overdueTasks.length})`, icon: LifeBuoy },
            { id: "system", label: `System & Audit Logs`, icon: History },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "bg-zinc-900 text-white"
                  : "bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50"
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Approvals & Alerts */}
      {tab === "approvals" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Pending Allocation Approvals</CardTitle>
              <CardDescription>
                Approve or cancel resource, shelter, and rescue team dispatches in scope.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {allocations.length === 0 ? (
                <EmptyState message="No pending allocation requests." />
              ) : (
                <div className="divide-y divide-zinc-200">
                  {allocations.map((a) => (
                    <div
                      key={a.id}
                      className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="text-xs space-y-0.5">
                        <p className="font-semibold text-zinc-900 capitalize">
                          {a.kind}:{" "}
                          {a.resource_types
                            ? `${a.quantity} ${a.resource_types.unit} ${a.resource_types.name}`
                            : a.shelters?.name || a.rescue_teams?.name || "Request"}
                        </p>
                        <p className="text-zinc-500">
                          Incident: {a.incidents?.title || "—"} · {formatDateTimeIST(a.created_at)}
                        </p>
                        {a.note && <p className="text-zinc-600">{a.note}</p>}
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyId === a.id}
                          className="bg-green-700 hover:bg-green-800 text-white"
                          onClick={() => void decideAllocation(a.id, "approved")}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === a.id}
                          onClick={() => void decideAllocation(a.id, "cancelled")}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Active Alerts</CardTitle>
                <CardDescription>Sent broadcasts visible to users & citizens.</CardDescription>
              </div>
              <Link href="/dashboard/alerts" className="text-xs font-medium underline">
                Open Alerts →
              </Link>
            </CardHeader>
            <CardContent>
              {alerts.length === 0 ? (
                <EmptyState message="No active sent alerts." />
              ) : (
                <div className="divide-y divide-zinc-200">
                  {alerts.map((al) => (
                    <div key={al.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <RiskBadge level={al.level} />
                          <span className="text-xs font-semibold text-zinc-900 truncate">
                            {al.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-500">
                          Source: {al.source} · Valid till {formatDateTimeIST(al.valid_until)}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busyId === al.id}
                        onClick={() => void handleCancelAlert(al.id)}
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancel
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: Incidents & Guest SOS */}
      {tab === "incidents" && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Active Incidents & Guest SOS Queue</CardTitle>
              <CardDescription>Verify citizen or Guest SOS reports directly or inspect full details.</CardDescription>
            </div>
            <Link href="/dashboard/incidents" className="text-xs font-medium underline">
              All Incidents →
            </Link>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 ? (
              <EmptyState message="No active incidents inside your scope." />
            ) : (
              <div className="divide-y divide-zinc-200">
                {incidents.map((inc) => (
                  <div
                    key={inc.id}
                    className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={inc.severity} />
                        <StatusBadge status={inc.status} />
                        {inc.is_guest && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                            Guest SOS
                          </span>
                        )}
                        <Link
                          href={`/dashboard/incidents/${inc.id}`}
                          className="text-xs font-semibold text-zinc-900 hover:underline"
                        >
                          {inc.title}
                        </Link>
                      </div>
                      <p className="text-[11px] text-zinc-500">
                        {inc.talukas?.name || "Unknown Taluka"} · {formatDateTimeIST(inc.created_at)}
                      </p>
                    </div>
                    {inc.status === "reported" && (
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          disabled={busyId === inc.id}
                          onClick={() => void decideIncident(inc.id, "verified")}
                        >
                          Verify
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busyId === inc.id}
                          onClick={() => void decideIncident(inc.id, "rejected")}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: Shelters, Stock & Rescue Teams */}
      {tab === "logistics" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Rescue Teams Status</CardTitle>
                  <CardDescription>Manage readiness across teams in scope.</CardDescription>
                </div>
                <Link href="/dashboard/rescue-ops" className="text-xs font-medium underline">
                  Rescue Ops →
                </Link>
              </CardHeader>
              <CardContent>
                {teams.length === 0 ? (
                  <EmptyState message="No active rescue teams in scope." />
                ) : (
                  <div className="divide-y divide-zinc-200">
                    {teams.map((tm) => (
                      <div
                        key={tm.id}
                        className="py-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-xs font-semibold text-zinc-900">{tm.name}</p>
                          <p className="text-[11px] text-zinc-500">
                            {tm.talukas?.name || ""} · {tm.speciality} · {tm.member_count} members
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          {(["available", "deployed", "off_duty"] as const).map((st) => (
                            <button
                              key={st}
                              type="button"
                              disabled={busyId === tm.id}
                              onClick={() => void setTeamStatus(tm.id, st)}
                              className={`rounded border px-2 py-1 text-[11px] font-medium capitalize ${
                                tm.status === st
                                  ? "border-zinc-900 bg-zinc-900 text-white"
                                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                              }`}
                            >
                              {st.replace("_", " ")}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Active Shelters & Quick Capacity</CardTitle>
                  <CardDescription>Live occupancy adjustments (DB locked).</CardDescription>
                </div>
                <Link href="/dashboard/shelter-ops" className="text-xs font-medium underline">
                  Shelter Ops →
                </Link>
              </CardHeader>
              <CardContent>
                {shelters.length === 0 ? (
                  <EmptyState message="No active shelters in scope." />
                ) : (
                  <div className="divide-y divide-zinc-200">
                    {shelters.map((sh) => (
                      <div
                        key={sh.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <StatusBadge status={sh.status} />
                            <span className="text-xs font-semibold text-zinc-900 truncate">
                              {sh.name}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 tabular-nums">
                            {sh.talukas?.name || ""} · {sh.current_occupancy} / {sh.capacity} occupied
                          </p>
                        </div>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === sh.id || sh.current_occupancy <= 0}
                            onClick={() => void adjustShelter(sh.id, -5)}
                          >
                            -5
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === sh.id || sh.current_occupancy >= sh.capacity}
                            onClick={() => void adjustShelter(sh.id, 5)}
                          >
                            +5
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-zinc-600" aria-hidden="true" />
                  Low Resource Stock Alerts (&lt; 20 units)
                </CardTitle>
              </div>
              <Link href="/dashboard/resources" className="text-xs font-medium underline">
                Manage Inventory →
              </Link>
            </CardHeader>
            <CardContent>
              {lowStockItems.length === 0 ? (
                <EmptyState message="All depot stock levels are healthy (>= 20 units)." />
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {lowStockItems.map((st) => (
                    <div
                      key={st.id}
                      className="rounded-[6px] border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs flex justify-between items-center"
                    >
                      <div>
                        <p className="font-semibold text-zinc-900">
                          {st.resource_types?.name || "Resource"}
                        </p>
                        <p className="text-[11px] text-zinc-600">{st.talukas?.name || "Depot"}</p>
                      </div>
                      <span className="font-mono font-semibold text-amber-900">
                        {st.quantity_available} {st.resource_types?.unit || ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: Tasks & Staff */}
      {tab === "staff" && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Overdue Operational Tasks</CardTitle>
                <CardDescription>Tasks requiring immediate follow-up or reassignment.</CardDescription>
              </div>
              <Link href="/dashboard/tasks" className="text-xs font-medium underline">
                Tasks Board →
              </Link>
            </CardHeader>
            <CardContent>
              {overdueTasks.length === 0 ? (
                <EmptyState message="Zero overdue tasks right now." />
              ) : (
                <div className="divide-y divide-zinc-200">
                  {overdueTasks.map((t) => (
                    <Link
                      key={t.id}
                      href={`/dashboard/tasks/${t.id}`}
                      className="py-2.5 flex items-center justify-between gap-2 hover:bg-zinc-50 px-1 rounded"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-900 truncate flex items-center gap-1">
                          <AlertCircle className="h-3.5 w-3.5 text-red-600 flex-shrink-0" aria-hidden="true" />
                          {t.title}
                        </p>
                        <p className="text-[11px] text-red-700 tabular-nums">
                          Due {t.due_at ? formatDateTimeIST(t.due_at) : "—"}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <PriorityBadge priority={t.priority} />
                        <TaskStatusBadge status={t.status} />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Staff Count by Role</CardTitle>
                <CardDescription>Active registered accounts inside your scope</CardDescription>
              </div>
              <Link
                href="/dashboard/users"
                className="text-xs font-medium underline underline-offset-4 text-zinc-900"
              >
                Add / Manage Officers & Staff →
              </Link>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                {staffCounts.map((item) => (
                  <div key={item.role} className="rounded-[6px] border border-zinc-200 p-3">
                    <p className="text-[11px] text-zinc-500">
                      {ROLE_LABELS[item.role as UserRole] || item.role}
                    </p>
                    <p className="mt-1 text-lg font-semibold tabular-nums text-zinc-900">
                      {item.count}
                    </p>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 5: System Ingestion & Audit Logs */}
      {tab === "system" && (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-zinc-600" aria-hidden="true" />
                  Weather Ingestion Runs (Last 8)
                </CardTitle>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={runningPreds}
                onClick={() => void handleRunPredictions()}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {runningPreds ? "Running..." : "Run Predictions"}
              </Button>
            </CardHeader>
            <CardContent>
              {ingestionRuns.length === 0 ? (
                <EmptyState message="No weather ingestion runs recorded yet." />
              ) : (
                <div className="divide-y divide-zinc-200 text-xs">
                  {ingestionRuns.map((run) => (
                    <div key={run.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold capitalize">{run.status}</span> ·{" "}
                        {run.talukas_ok} ok / {run.talukas_failed} failed
                        {run.error && <p className="text-red-600 text-[11px]">{run.error}</p>}
                      </div>
                      <span className="text-zinc-500 tabular-nums">
                        {formatDateTimeIST(run.started_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>System Audit Logs</CardTitle>
                <CardDescription>
                  Immutable activity trail (phones redacted; admin reveal logs omitted for non-admins).
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={auditFilter}
                  onChange={(e) => setAuditFilter(e.target.value)}
                  placeholder="Filter action (e.g. user., alert.)"
                  className="h-8 w-48 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={auditLoading}
                  onClick={() => void loadAuditLogs(auditFilter)}
                >
                  Filter
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {auditLoading ? (
                <p className="text-xs text-zinc-500 py-4 text-center">Loading audit logs...</p>
              ) : auditLogs.length === 0 ? (
                <EmptyState message="No audit entries matched." />
              ) : (
                <div className="divide-y divide-zinc-200 text-xs max-h-[420px] overflow-y-auto">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="py-2.5 flex flex-col gap-1 sm:flex-row sm:justify-between"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-zinc-900">
                          {log.action}
                        </span>{" "}
                        <span className="text-zinc-500">
                          on {log.entity} by {log.actor_name} ({log.actor_role})
                        </span>
                        {log.details && Object.keys(log.details).length > 0 && (
                          <pre className="mt-1 whitespace-pre-wrap text-[11px] text-zinc-600 bg-zinc-50 rounded p-1.5 border border-zinc-100">
                            {JSON.stringify(log.details, null, 2)}
                          </pre>
                        )}
                      </div>
                      <span className="text-zinc-400 tabular-nums whitespace-nowrap">
                        {formatDateTimeIST(log.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <AddStaffModal
        open={addStaffOpen}
        onClose={() => setAddStaffOpen(false)}
        actorRole={role}
        scopeOptions={scopeOptions}
        defaultRole="officer"
        onCreated={async (res) => {
          setCreatedStaff(res);
          router.refresh();
        }}
      />
    </div>
  );
}
