"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ClipboardPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SeverityBadge, StatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import { DISASTER_TYPE_LABELS, type DisasterType, type IncidentStatus, type SeverityLevel } from "@/lib/incidents";

export interface OfficerQueueIncident {
  id: string;
  title: string;
  type: DisasterType;
  severity: SeverityLevel;
  status: IncidentStatus;
  taluka_id: string;
  is_guest?: boolean;
  created_at: string;
  talukas: { name: string } | null;
}

export function OfficerQueuePanel({
  initialQueue,
}: {
  initialQueue: OfficerQueueIncident[];
}) {
  const [queue, setQueue] = React.useState(initialQueue);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function decide(incidentId: string, status: "verified" | "rejected") {
    setBusyId(incidentId);
    setError(null);
    try {
      const res = await fetch(`/api/incidents/${encodeURIComponent(incidentId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          note:
            status === "verified"
              ? "Verified by Field Officer from verification queue"
              : "Rejected by Field Officer from verification queue",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to update incident.");
        return;
      }
      setQueue((prev) => prev.filter((item) => item.id !== incidentId));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="border-zinc-200 bg-white">
      <CardHeader>
        <CardTitle>Verification Queue (Oldest First)</CardTitle>
        <CardDescription>
          Reported and Guest SOS incidents inside your district scope waiting for field verification.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {error}
          </p>
        )}

        {queue.length === 0 ? (
          <EmptyState message="No unverified incidents are waiting in your scope right now." />
        ) : (
          <div className="divide-y divide-zinc-200">
            {queue.map((inc) => {
              const isBusy = busyId === inc.id;
              return (
                <div
                  key={inc.id}
                  className="py-3 first:pt-0 last:pb-0 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={inc.severity} />
                      <StatusBadge status={inc.status} />
                      {inc.is_guest && (
                        <span className="inline-flex items-center rounded-[4px] border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                          Guest SOS (unverified)
                        </span>
                      )}
                    </div>
                    <Link
                      href={`/dashboard/incidents/${inc.id}`}
                      className="text-sm font-semibold text-zinc-900 hover:underline underline-offset-4 block truncate"
                    >
                      {inc.title}
                    </Link>
                    <p className="text-xs text-zinc-500 tabular-nums">
                      {DISASTER_TYPE_LABELS[inc.type]} · {inc.talukas?.name || ""} · Reported{" "}
                      {formatDateTimeIST(inc.created_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 flex-shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      disabled={isBusy}
                      className="bg-green-700 hover:bg-green-800 text-white"
                      onClick={() => void decide(inc.id, "verified")}
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Verify
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isBusy}
                      className="border-red-200 text-red-700 hover:bg-red-50"
                      onClick={() => void decide(inc.id, "rejected")}
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </Button>
                    <Link
                      href={`/dashboard/tasks/new?incident_id=${encodeURIComponent(
                        inc.id
                      )}&taluka_id=${encodeURIComponent(inc.taluka_id)}&title=${encodeURIComponent(
                        `Verify & Respond: ${inc.title}`
                      )}`}
                      className="inline-flex h-8 items-center gap-1 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                    >
                      <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      Create task
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
