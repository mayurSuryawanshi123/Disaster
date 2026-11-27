"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Flame, Trash2, UserPlus, Users } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { RiskBadge, RoleBadge, StatusBadge } from "@/components/shared/badges";
import {
  AddStaffModal,
  type CreatedStaffResult,
  type StaffScopeOptions,
} from "@/components/add-staff-modal";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/state-views";
import { formatDateTimeIST, formatInteger } from "@/lib/format";
import { UserRole } from "@/lib/rbac";

export interface IngestionRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: "success" | "partial" | "failed";
  talukas_ok: number;
  talukas_failed: number;
  error: string | null;
}

export interface AdminTalukaOption {
  id: string;
  name: string;
  district_name: string;
}

interface SimulationAlertResult {
  id: string;
  title: string;
  message: string;
  level: "low" | "moderate" | "high" | "critical";
  valid_until: string;
  sms_preview_mr?: string;
  sms_preview_mr_units?: number;
  stats?: {
    in_app_sent?: number;
    sms_sent?: number;
    sms_skipped?: number;
    sms_failed?: number;
  };
}

export function AdminConsoleView({
  role,
  fullName,
  ingestionRuns,
  talukas,
  scopeOptions,
}: {
  role: UserRole;
  fullName: string;
  ingestionRuns: IngestionRun[];
  talukas: AdminTalukaOption[];
  scopeOptions?: StaffScopeOptions;
}) {
  const router = useRouter();
  const [selectedTalukaId, setSelectedTalukaId] = React.useState(
    talukas[0]?.id || ""
  );
  const [simulating, setSimulating] = React.useState(false);
  const [clearing, setClearing] = React.useState(false);
  const [simError, setSimError] = React.useState<string | null>(null);
  const [simStatus, setSimStatus] = React.useState<string | null>(null);
  const [simAlert, setSimAlert] = React.useState<SimulationAlertResult | null>(null);
  const [addStaffOpen, setAddStaffOpen] = React.useState(false);
  const [createdStaff, setCreatedStaff] = React.useState<CreatedStaffResult | null>(null);

  const handleSimulate = async () => {
    if (!selectedTalukaId) {
      setSimError("Please select a taluka to simulate.");
      return;
    }
    setSimError(null);
    setSimStatus(null);
    setSimAlert(null);
    setSimulating(true);
    try {
      const res = await fetch("/api/admin/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taluka_id: selectedTalukaId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSimError(data.error || "Simulation failed.");
      } else {
        setSimAlert((data.alert as SimulationAlertResult) || null);
        setSimStatus(
          `Simulated critical flood scenario for ${data.taluka?.name || "selected taluka"} (${data.weather_rows_inserted || 0} weather snapshots).`
        );
        router.refresh();
      }
    } catch {
      setSimError("Unable to connect to simulation service.");
    } finally {
      setSimulating(false);
    }
  };

  const handleClearSimulation = async () => {
    setSimError(null);
    setSimStatus(null);
    setClearing(true);
    try {
      const res = await fetch("/api/admin/simulate", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSimError(data.error || "Failed to clear simulation.");
      } else {
        setSimAlert(null);
        setSimStatus(
          `Cleared simulation: ${data.alerts_removed ?? 0} alert(s), ${data.predictions_removed ?? 0} prediction(s), ${data.weather_rows_removed ?? 0} weather row(s) removed.`
        );
        router.refresh();
      }
    } catch {
      setSimError("Unable to clear simulation.");
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Control"
        description="System configuration, flood simulation, weather ingestion health, and role governance"
        actions={<RoleBadge role={role} />}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>System Administration Console</CardTitle>
            <CardDescription>
              Strictly restricted to users with role &lsquo;admin&rsquo;
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-zinc-600">
              Signed in as <strong className="text-zinc-900 font-medium">{fullName}</strong>.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                onClick={() => setAddStaffOpen(true)}
              >
                <UserPlus className="h-4 w-4" strokeWidth={1.75} />
                Add Officer / Staff
              </Button>
              <Link href="/dashboard/users">
                <Button type="button" size="sm" variant="outline">
                  <Users className="h-4 w-4" strokeWidth={1.75} />
                  Open Users &amp; Scopes Directory
                </Button>
              </Link>
            </div>
            {createdStaff && (
              <div
                role="status"
                className="rounded-[6px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-900 space-y-1"
              >
                <p className="font-semibold">
                  Officer / Staff created: <span className="font-mono">{createdStaff.email}</span> ({createdStaff.role})
                </p>
                {createdStaff.temporary_password && (
                  <p>
                    Temp password:{" "}
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold border border-green-300">
                      {createdStaff.temporary_password}
                    </code>
                  </p>
                )}
              </div>
            )}
            <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3.5 text-xs space-y-1">
              <span className="font-medium text-zinc-900 block">Security Note</span>
              <span className="text-zinc-600 block">
                Officer registration is restricted exclusively to Admin and Authority roles. Citizens cannot self-register as officers.
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Alert Pipeline Simulation</CardTitle>
            <CardDescription>
              Insert tagged simulated flood weather, run predictions, and verify resulting alert delivery
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sim-taluka">Target Taluka</Label>
              <select
                id="sim-taluka"
                value={selectedTalukaId}
                onChange={(e) => setSelectedTalukaId(e.target.value)}
                disabled={simulating || clearing}
                className="flex h-10 w-full rounded-[6px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900"
              >
                {talukas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.district_name})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleSimulate()}
                disabled={simulating || clearing || !selectedTalukaId}
              >
                <Flame className="h-4 w-4" strokeWidth={1.75} />
                {simulating ? "Simulating..." : "Simulate critical flood"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleClearSimulation()}
                disabled={simulating || clearing}
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                {clearing ? "Clearing..." : "Clear simulation"}
              </Button>
            </div>

            {simError && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {simError}
              </p>
            )}
            {simStatus && (
              <div
                role="status"
                className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-700"
              >
                {simStatus}
              </div>
            )}
            {simAlert && (
              <div className="rounded-[8px] border border-red-200 bg-red-50 p-3.5 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <RiskBadge level={simAlert.level} />
                  <span className="text-red-700 tabular-nums">
                    Valid until {formatDateTimeIST(simAlert.valid_until)}
                  </span>
                </div>
                <p className="font-semibold text-red-900">{simAlert.title}</p>
                <p className="text-red-800">{simAlert.message}</p>
                {simAlert.sms_preview_mr && (
                  <p className="text-red-900 bg-white/70 rounded px-2 py-1 border border-red-200 leading-relaxed">
                    <strong>Marathi SMS ({simAlert.sms_preview_mr_units ?? simAlert.sms_preview_mr.length}/70 UTF-16 units):</strong>{" "}
                    {simAlert.sms_preview_mr}
                  </p>
                )}
                {simAlert.stats && (
                  <p className="text-red-700 pt-1">
                    In-app sent: {simAlert.stats.in_app_sent ?? 0} · SMS sent:{" "}
                    {simAlert.stats.sms_sent ?? 0} · SMS skipped:{" "}
                    {simAlert.stats.sms_skipped ?? 0} · SMS failed:{" "}
                    {simAlert.stats.sms_failed ?? 0}
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Weather Ingestion Runs</h2>
          <p className="text-xs text-zinc-600">
            Last 10 Open-Meteo weather ingestion runs across Pune Division talukas
          </p>
        </div>

        {ingestionRuns.length === 0 ? (
          <EmptyState message="No weather ingestion runs recorded yet." />
        ) : (
          <DataTable>
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Started (IST)</DataTableHeaderCell>
                <DataTableHeaderCell>Status</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Talukas OK</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Failed</DataTableHeaderCell>
                <DataTableHeaderCell>Notes</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <tbody>
              {ingestionRuns.map((run) => (
                <DataTableRow key={run.id}>
                  <DataTableCell className="text-xs text-zinc-600 tabular-nums">
                    {formatDateTimeIST(run.started_at)}
                  </DataTableCell>
                  <DataTableCell>
                    <StatusBadge status={run.status} />
                  </DataTableCell>
                  <DataTableCell numeric className="font-medium text-zinc-900">
                    {formatInteger(run.talukas_ok)}
                  </DataTableCell>
                  <DataTableCell numeric className="text-zinc-700">
                    {formatInteger(run.talukas_failed)}
                  </DataTableCell>
                  <DataTableCell
                    className="text-zinc-600 max-w-[300px]"
                    truncateText={run.error || "Completed normally"}
                  >
                    {run.error || "Completed normally"}
                  </DataTableCell>
                </DataTableRow>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>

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
