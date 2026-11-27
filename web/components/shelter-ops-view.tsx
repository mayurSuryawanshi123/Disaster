"use client";

import * as React from "react";
import Link from "next/link";
import { Droplets, HeartPulse, Home, PackagePlus, Utensils } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge, TaskStatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import { SHELTER_STATUSES, type ShelterStatus } from "@/lib/resources";
import type { TaskStatus } from "@/lib/tasks";

export interface ScopedShelterItem {
  id: string;
  name: string;
  taluka_id: string;
  address: string;
  capacity: number;
  current_occupancy: number;
  status: ShelterStatus;
  has_food: boolean;
  has_water: boolean;
  has_medical: boolean;
  talukas: {
    id: string;
    name: string;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;
}

interface OccupancyLogEntry {
  id: string;
  shelter_id: string;
  shelter_name: string;
  actor_name: string;
  delta: number;
  note: string | null;
  created_at: string;
}

export function ShelterOpsView({
  initialShelters,
  incidents,
  resourceTypes,
  talukas,
  shelterTasks,
}: {
  initialShelters: ScopedShelterItem[];
  incidents: Array<{ id: string; title: string; taluka_id: string }>;
  resourceTypes: Array<{ id: string; name: string; unit: string }>;
  talukas: Array<{ id: string; name: string }>;
  shelterTasks: Array<{
    id: string;
    title: string;
    status: TaskStatus;
    shelter_id: string | null;
    due_at: string | null;
  }>;
}) {
  const [shelters, setShelters] = React.useState(initialShelters);
  const [logs, setLogs] = React.useState<OccupancyLogEntry[]>([]);
  const [occNotes, setOccNotes] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Supply request form state
  const [reqIncidentId, setReqIncidentId] = React.useState(incidents[0]?.id || "");
  const [reqResourceId, setReqResourceId] = React.useState(resourceTypes[0]?.id || "");
  const [reqTalukaId, setReqTalukaId] = React.useState(talukas[0]?.id || "");
  const [reqQty, setReqQty] = React.useState("25");
  const [reqNote, setReqNote] = React.useState("");
  const [reqSaving, setReqSaving] = React.useState(false);

  const loadLogs = React.useCallback(async () => {
    const res = await fetch("/api/shelter-ops/logs", { cache: "no-store" }).catch(() => null);
    if (res && res.ok) {
      const json = await res.json().catch(() => ({}));
      setLogs(Array.isArray(json.logs) ? json.logs : []);
    }
  }, []);

  React.useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  async function adjustOccupancy(shelterId: string, delta: number) {
    setBusyId(shelterId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/shelters/${encodeURIComponent(shelterId)}/occupancy`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta, note: occNotes[shelterId] || "" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Occupancy update failed.");
        return;
      }
      setShelters((prev) =>
        prev.map((s) => (s.id === shelterId ? { ...s, ...json.shelter } : s))
      );
      setOccNotes((prev) => ({ ...prev, [shelterId]: "" }));
      setMessage(`Occupancy updated (${delta > 0 ? `+${delta}` : delta}).`);
      await loadLogs();
    } finally {
      setBusyId(null);
    }
  }

  async function patchShelter(
    shelterId: string,
    patch: Partial<{
      has_food: boolean;
      has_water: boolean;
      has_medical: boolean;
      status: ShelterStatus;
    }>
  ) {
    setBusyId(shelterId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/shelters/${encodeURIComponent(shelterId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to update shelter.");
        return;
      }
      setShelters((prev) =>
        prev.map((s) => (s.id === shelterId ? { ...s, ...json.shelter } : s))
      );
      setMessage("Shelter updated.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSupplyRequest(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setReqSaving(true);
    try {
      const res = await fetch("/api/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          incident_id: reqIncidentId,
          kind: "resource",
          resource_type_id: reqResourceId,
          quantity: Math.max(1, Number(reqQty) || 1),
          from_taluka_id: reqTalukaId,
          note: reqNote || "Requested by Shelter Ops",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Resource request failed.");
        return;
      }
      setReqNote("");
      setMessage("Supply request submitted for authority approval.");
    } finally {
      setReqSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shelter Operations"
        description="Manage assigned shelters: live occupancy, amenities, supply requests, and shelter tasks."
      />

      {message && (
        <div role="status" className="rounded-[6px] border border-green-200 bg-green-50 px-3.5 py-2 text-xs font-medium text-green-800">
          {message}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-medium text-red-800">
          {error}
        </div>
      )}

      {shelters.length === 0 ? (
        <EmptyState message="No relief shelters are assigned to your scope yet. Ask an authority or admin to assign a shelter scope." />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shelters.map((shelter) => {
            const pct =
              shelter.capacity > 0
                ? Math.min(100, Math.round((shelter.current_occupancy / shelter.capacity) * 100))
                : 0;
            const isBusy = busyId === shelter.id;
            const linkedTasks = shelterTasks.filter((t) => t.shelter_id === shelter.id);
            return (
              <Card key={shelter.id} className="border-zinc-200 bg-white">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base flex items-center gap-1.5">
                        <Home className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                        {shelter.name}
                      </CardTitle>
                      <CardDescription>
                        {shelter.talukas?.name || ""} · {shelter.address}
                      </CardDescription>
                    </div>
                    <StatusBadge status={shelter.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Occupancy bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs tabular-nums">
                      <span className="font-medium text-zinc-800">
                        Occupancy: {shelter.current_occupancy} / {shelter.capacity}
                      </span>
                      <span className="text-zinc-500">{pct}%</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-zinc-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 95 ? "bg-red-600" : pct >= 75 ? "bg-amber-500" : "bg-teal-700"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Quick occupancy +/- controls */}
                  <div className="space-y-2 rounded-[6px] border border-zinc-200 bg-zinc-50/70 p-3">
                    <Label htmlFor={`occ-note-${shelter.id}`} className="text-xs">
                      Quick Occupancy Update (note optional, no evacuee PII)
                    </Label>
                    <Input
                      id={`occ-note-${shelter.id}`}
                      value={occNotes[shelter.id] || ""}
                      onChange={(e) =>
                        setOccNotes((prev) => ({ ...prev, [shelter.id]: e.target.value }))
                      }
                      placeholder="e.g. Evening intake batch"
                      className="h-9 bg-white"
                    />
                    <div className="grid grid-cols-4 gap-2">
                      {[-5, -1, 1, 5].map((delta) => (
                        <Button
                          key={delta}
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          className="h-10 tabular-nums"
                          onClick={() => void adjustOccupancy(shelter.id, delta)}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {/* Amenity & status toggles */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={shelter.has_food ? "default" : "outline"}
                        disabled={isBusy}
                        onClick={() =>
                          void patchShelter(shelter.id, { has_food: !shelter.has_food })
                        }
                      >
                        <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
                        Food: {shelter.has_food ? "Yes" : "No"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={shelter.has_water ? "default" : "outline"}
                        disabled={isBusy}
                        onClick={() =>
                          void patchShelter(shelter.id, { has_water: !shelter.has_water })
                        }
                      >
                        <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                        Water: {shelter.has_water ? "Yes" : "No"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={shelter.has_medical ? "default" : "outline"}
                        disabled={isBusy}
                        onClick={() =>
                          void patchShelter(shelter.id, { has_medical: !shelter.has_medical })
                        }
                      >
                        <HeartPulse className="h-3.5 w-3.5" aria-hidden="true" />
                        Medical: {shelter.has_medical ? "Yes" : "No"}
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <span className="text-xs text-zinc-500">Status:</span>
                      {SHELTER_STATUSES.map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={isBusy}
                          onClick={() => void patchShelter(shelter.id, { status: st })}
                          className={`rounded-[6px] border px-2 py-1 text-xs font-medium capitalize ${
                            shelter.status === st
                              ? "border-zinc-900 bg-zinc-900 text-white"
                              : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                          }`}
                        >
                          {st.replace("_", " ")}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Shelter tasks */}
                  <div className="pt-2 border-t border-zinc-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-800">
                        Shelter Tasks ({linkedTasks.length})
                      </span>
                      <Link
                        href={`/dashboard/tasks/new?shelter_id=${encodeURIComponent(
                          shelter.id
                        )}&taluka_id=${encodeURIComponent(shelter.taluka_id)}&type=shelter_ops`}
                        className="text-xs font-medium underline underline-offset-4 text-zinc-900"
                      >
                        + Create shelter task
                      </Link>
                    </div>
                    {linkedTasks.slice(0, 3).map((t) => (
                      <Link
                        key={t.id}
                        href={`/dashboard/tasks/${t.id}`}
                        className="flex items-center justify-between text-xs border border-zinc-200 rounded-[6px] px-2.5 py-1.5 hover:bg-zinc-50"
                      >
                        <span className="truncate font-medium text-zinc-800">{t.title}</span>
                        <TaskStatusBadge status={t.status} />
                      </Link>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Request Supplies (pending allocation) & Occupancy Log */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-1.5 text-base">
              <PackagePlus className="h-4 w-4 text-zinc-600" aria-hidden="true" />
              Request Relief Supplies
            </CardTitle>
            <CardDescription>
              Creates a pending allocation request for Authority approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {incidents.length === 0 || resourceTypes.length === 0 ? (
              <EmptyState message="No verified/active incidents in scope to attach supply requests." />
            ) : (
              <form onSubmit={handleSupplyRequest} className="space-y-3">
                <div>
                  <Label htmlFor="req-incident" className="text-xs">Incident *</Label>
                  <select
                    id="req-incident"
                    value={reqIncidentId}
                    onChange={(e) => setReqIncidentId(e.target.value)}
                    className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                  >
                    {incidents.map((inc) => (
                      <option key={inc.id} value={inc.id}>
                        {inc.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <Label htmlFor="req-resource" className="text-xs">Resource *</Label>
                    <select
                      id="req-resource"
                      value={reqResourceId}
                      onChange={(e) => setReqResourceId(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      {resourceTypes.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="req-taluka" className="text-xs">Depot Taluka *</Label>
                    <select
                      id="req-taluka"
                      value={reqTalukaId}
                      onChange={(e) => setReqTalukaId(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      {talukas.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="req-qty" className="text-xs">Quantity *</Label>
                    <Input
                      id="req-qty"
                      type="number"
                      min={1}
                      value={reqQty}
                      onChange={(e) => setReqQty(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="req-note" className="text-xs">Delivery note</Label>
                  <Input
                    id="req-note"
                    value={reqNote}
                    onChange={(e) => setReqNote(e.target.value)}
                    placeholder="Shelter delivery details..."
                  />
                </div>

                <Button type="submit" size="sm" disabled={reqSaving}>
                  {reqSaving ? "Submitting..." : "Submit Supply Request"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Occupancy Log</CardTitle>
            <CardDescription>Recent adjustments (time, delta, staff member)</CardDescription>
          </CardHeader>
          <CardContent>
            {logs.length === 0 ? (
              <EmptyState message="No occupancy adjustments logged yet." />
            ) : (
              <div className="divide-y divide-zinc-200 text-xs max-h-80 overflow-y-auto">
                {logs.map((log) => (
                  <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-zinc-900">{log.shelter_name}</span>{" "}
                      <span
                        className={`font-semibold tabular-nums ${
                          Number(log.delta) >= 0 ? "text-teal-700" : "text-amber-700"
                        }`}
                      >
                        {Number(log.delta) > 0 ? `+${log.delta}` : log.delta}
                      </span>
                      <div className="text-zinc-500">
                        {log.actor_name}
                        {log.note ? ` · ${log.note}` : ""}
                      </div>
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
    </div>
  );
}
