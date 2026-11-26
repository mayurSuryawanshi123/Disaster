"use client";

import * as React from "react";
import Link from "next/link";
import { Truck, CheckCircle2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { RoleBadge, SeverityBadge, StatusBadge } from "@/components/shared/badges";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import { SeverityLevel } from "@/lib/risk";
import { UserRole } from "@/lib/rbac";
import { AllocationRow, describeAllocation } from "@/components/allocations-view";

interface RescueTasksViewProps {
  initialTasks: AllocationRow[];
  userRole: UserRole;
  teamNames: string[];
}

export function RescueTasksView({
  initialTasks,
  userRole,
  teamNames,
}: RescueTasksViewProps) {
  const [tasks, setTasks] = React.useState<AllocationRow[]>(initialTasks);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const fetchTasks = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/allocations", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load assigned tasks.");
        return;
      }
      setTasks(data.allocations || []);
    } catch {
      setError("Network error while refreshing tasks.");
    }
  }, []);

  const handleStep = async (
    allocationId: string,
    nextStatus: "dispatched" | "delivered"
  ) => {
    setBusyId(allocationId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/allocations/${allocationId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to update task status.");
        return;
      }
      setNotice(
        nextStatus === "dispatched"
          ? "Task marked as dispatched."
          : "Task marked as delivered."
      );
      await fetchTasks();
    } catch {
      setError("Network error while updating task.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rescue Operations"
        description={
          teamNames.length > 0
            ? `Assigned field tasks for ${teamNames.join(", ")}`
            : userRole === "volunteer"
              ? "Tasks assigned to your rescue team"
              : "Active team dispatch tasks across Pune Division"
        }
        actions={<RoleBadge role={userRole} />}
      />

      {error && <ErrorState message={error} onRetry={fetchTasks} />}
      {notice && (
        <div
          role="status"
          className="rounded-[8px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
        >
          {notice}
        </div>
      )}

      {tasks.length === 0 ? (
        <EmptyState
          message={
            userRole === "volunteer" && teamNames.length === 0
              ? "You are not currently assigned to a rescue team. Contact an authority coordinator."
              : "No field tasks assigned to your team right now."
          }
        />
      ) : (
        <div className="space-y-4">
          {tasks.map((task) => {
            const sev = (task.incidents?.severity || "moderate") as SeverityLevel;
            const canDispatch = task.status === "approved";
            const canDeliver = task.status === "dispatched";

            return (
              <Card key={task.id}>
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <CardTitle className="text-base leading-snug">
                        <Link
                          href={`/dashboard/incidents/${task.incident_id}`}
                          className="hover:underline underline-offset-4"
                        >
                          {task.incidents?.title || "Incident Dispatch"}
                        </Link>
                      </CardTitle>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-zinc-600">
                        <MapPin className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.75} />
                        <span>
                          {task.incidents?.talukas?.name || "—"},{" "}
                          {task.incidents?.talukas?.districts?.name || "—"}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <SeverityBadge severity={sev} />
                      <StatusBadge status={task.status} />
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3 text-sm space-y-1">
                    <div className="font-medium text-zinc-900">
                      {describeAllocation(task)}
                    </div>
                    {task.note && (
                      <p className="text-xs text-zinc-600">{task.note}</p>
                    )}
                    <p className="text-xs text-zinc-500 tabular-nums">
                      Assigned {formatDateTimeIST(task.created_at)} IST
                    </p>
                  </div>

                  {/* Large mobile-friendly action buttons (375px safe) */}
                  {(canDispatch || canDeliver) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {canDispatch && (
                        <Button
                          size="lg"
                          className="w-full min-h-[48px] text-sm"
                          disabled={busyId === task.id}
                          onClick={() => handleStep(task.id, "dispatched")}
                        >
                          <Truck className="h-4 w-4" strokeWidth={1.75} />
                          <span>
                            {busyId === task.id ? "Updating..." : "Mark dispatched"}
                          </span>
                        </Button>
                      )}
                      {canDeliver && (
                        <Button
                          size="lg"
                          className="w-full min-h-[48px] text-sm"
                          disabled={busyId === task.id}
                          onClick={() => handleStep(task.id, "delivered")}
                        >
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                          <span>
                            {busyId === task.id ? "Updating..." : "Mark delivered"}
                          </span>
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
