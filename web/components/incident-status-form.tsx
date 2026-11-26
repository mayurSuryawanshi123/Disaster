"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ErrorState } from "@/components/shared/state-views";
import {
  INCIDENT_STATUSES,
  STATUS_LABELS,
  IncidentStatus,
} from "@/lib/incidents";

interface IncidentStatusFormProps {
  incidentId: string;
  currentStatus: IncidentStatus;
}

export function IncidentStatusForm({
  incidentId,
  currentStatus,
}: IncidentStatusFormProps) {
  const router = useRouter();
  const [status, setStatus] = React.useState<IncidentStatus>(currentStatus);
  const [note, setNote] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const res = await fetch(`/api/incidents/${incidentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, note }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to update incident status.");
        setLoading(false);
        return;
      }

      setNote("");
      setSuccess("Status updated and recorded in timeline.");
      setLoading(false);
      router.refresh();
    } catch {
      setError("Network error while updating status.");
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <ErrorState message={error} />}
      {success && (
        <div
          role="status"
          className="rounded-[8px] border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700"
        >
          {success}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="status-select">New Status</Label>
        <select
          id="status-select"
          value={status}
          onChange={(e) => setStatus(e.target.value as IncidentStatus)}
          disabled={loading}
          className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 transition-[color,background-color,border-color] duration-120 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
        >
          {INCIDENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="status-note">Action Note (Optional)</Label>
        <textarea
          id="status-note"
          rows={3}
          placeholder="Add verification findings, team dispatch info, or resolution notes..."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={loading}
          className="flex w-full rounded-[8px] border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 transition-[color,background-color,border-color] duration-120 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
        />
      </div>

      <Button type="submit" disabled={loading} className="w-full">
        {loading ? "Updating..." : "Update Status"}
      </Button>
    </form>
  );
}
