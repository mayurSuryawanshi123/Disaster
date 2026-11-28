"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { SendableLocation } from "@/components/shared/sendable-location";
import { buildSendableLocation } from "@/lib/location";
import {
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_TYPE_LABELS,
  TASK_TYPES,
  type TaskPriority,
  type TaskType,
} from "@/lib/tasks";
import type { UserRole } from "@/lib/permissions";

interface SuggestionBundle {
  teams?: Array<{ id: string; name: string; speciality: string; distance_km?: number }>;
  shelters?: Array<{
    id: string;
    name: string;
    capacity: number;
    current_occupancy: number;
    distance_km?: number;
  }>;
  stock?: Array<{
    id: string;
    quantity_available: number;
    resource_types?: { name: string; unit: string } | null;
    talukas?: { name: string } | null;
  }>;
}

export interface LinkedIncidentPreview {
  id: string;
  title: string;
  description: string;
  type: string;
  severity: string;
  lat: number | null;
  lon: number | null;
  talukaName: string | null;
  districtName: string | null;
  fallbackLat: number | null;
  fallbackLon: number | null;
}

export function TaskCreateForm({
  actorRole,
  talukas,
  shelters,
  teams,
  candidates,
  prefill,
  linkedIncident,
}: {
  actorRole: UserRole;
  talukas: Array<{ id: string; name: string; district_id: string }>;
  shelters: Array<{ id: string; name: string; taluka_id: string }>;
  teams: Array<{ id: string; name: string; taluka_id: string }>;
  candidates: Array<{
    id: string;
    full_name: string;
    role: string;
    district_id: string | null;
  }>;
  prefill: {
    incident_id?: string;
    shelter_id?: string;
    team_id?: string;
    taluka_id?: string;
    type?: string;
    priority?: string;
    title?: string;
  };
  linkedIncident?: LinkedIncidentPreview | null;
}) {
  const router = useRouter();

  const allowedTypes: TaskType[] = React.useMemo(() => {
    if (actorRole === "shelter_manager") return ["shelter_ops", "supply_delivery"];
    if (actorRole === "rescue_manager") return ["rescue", "medical"];
    return [...TASK_TYPES];
  }, [actorRole]);

  const initialType: TaskType = allowedTypes.includes(prefill.type as TaskType)
    ? (prefill.type as TaskType)
    : allowedTypes[0];

  const initialPriority: TaskPriority = TASK_PRIORITIES.includes(
    prefill.priority as TaskPriority
  )
    ? (prefill.priority as TaskPriority)
    : "normal";

  const initialDescription = React.useMemo(() => {
    if (!linkedIncident) return "";
    const loc = buildSendableLocation({
      title: linkedIncident.title,
      type: linkedIncident.type,
      severity: linkedIncident.severity,
      talukaName: linkedIncident.talukaName,
      districtName: linkedIncident.districtName,
      lat: linkedIncident.lat,
      lon: linkedIncident.lon,
      fallbackLat: linkedIncident.fallbackLat,
      fallbackLon: linkedIncident.fallbackLon,
      incidentId: linkedIncident.id,
    });
    const summarySnippet = (linkedIncident.description || "").trim().slice(0, 450);
    return `${loc.shareText}${summarySnippet ? `\n\nDetails: ${summarySnippet}` : ""}`.slice(
      0,
      1000
    );
  }, [linkedIncident]);

  const validShelterId = shelters.some((s) => s.id === prefill.shelter_id)
    ? prefill.shelter_id!
    : actorRole === "shelter_manager" && shelters.length === 1
      ? shelters[0].id
      : "";
  const validTeamId = teams.some((t) => t.id === prefill.team_id)
    ? prefill.team_id!
    : actorRole === "rescue_manager" && teams.length === 1
      ? teams[0].id
      : "";
  const shelterDefaultTaluka = shelters.find((s) => s.id === validShelterId)?.taluka_id;
  const teamDefaultTaluka = teams.find((t) => t.id === validTeamId)?.taluka_id;
  const validTalukaId = talukas.some((t) => t.id === prefill.taluka_id)
    ? prefill.taluka_id!
    : talukas.some((t) => t.id === shelterDefaultTaluka)
      ? shelterDefaultTaluka!
      : talukas.some((t) => t.id === teamDefaultTaluka)
        ? teamDefaultTaluka!
        : talukas[0]?.id || "";

  const [title, setTitle] = React.useState(prefill.title || "");
  const [description, setDescription] = React.useState(initialDescription);
  const [type, setType] = React.useState<TaskType>(initialType);
  const [priority, setPriority] = React.useState<TaskPriority>(initialPriority);
  const [talukaId, setTalukaId] = React.useState(validTalukaId);
  const [incidentId] = React.useState(prefill.incident_id || "");
  const [shelterId, setShelterId] = React.useState(validShelterId);
  const [teamId, setTeamId] = React.useState(validTeamId);

  const missingRequiredScope =
    talukas.length === 0 ||
    (actorRole === "shelter_manager" && shelters.length === 0) ||
    (actorRole === "rescue_manager" && teams.length === 0);
  const [assignedTo, setAssignedTo] = React.useState("");
  const [dueAt, setDueAt] = React.useState("");
  const [suggestions, setSuggestions] = React.useState<SuggestionBundle | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!incidentId) return;
    fetch(`/api/incidents/${encodeURIComponent(incidentId)}/suggestions`, {
      cache: "no-store",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json) setSuggestions(json as SuggestionBundle);
      })
      .catch(() => {});
  }, [incidentId]);

  const selectedTaluka = talukas.find((t) => t.id === talukaId);
  const filteredCandidates = React.useMemo(() => {
    if (!selectedTaluka) return candidates;
    return candidates.filter(
      (c) => !c.district_id || c.district_id === selectedTaluka.district_id
    );
  }, [candidates, selectedTaluka]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          type,
          priority,
          taluka_id: talukaId,
          incident_id: incidentId || null,
          shelter_id: shelterId || null,
          assigned_to: assignedTo || null,
          assigned_team: teamId || null,
          due_at: dueAt ? new Date(dueAt).toISOString() : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to create task.");
        return;
      }
      router.push(`/dashboard/tasks/${json.task?.id || ""}`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="space-y-2">
        <Link
          href={
            actorRole === "shelter_manager"
              ? "/dashboard/shelter-ops"
              : actorRole === "rescue_manager"
                ? "/dashboard/rescue-ops"
                : "/dashboard/tasks"
          }
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </Link>
        <PageHeader
          title="Create Operational Task"
          description="Create and assign a scoped field task to a responder or rescue team."
        />
      </div>

      {linkedIncident && (
        <SendableLocation
          variant="card"
          location={{
            title: linkedIncident.title,
            type: linkedIncident.type,
            severity: linkedIncident.severity,
            talukaName: linkedIncident.talukaName,
            districtName: linkedIncident.districtName,
            lat: linkedIncident.lat,
            lon: linkedIncident.lon,
            fallbackLat: linkedIncident.fallbackLat,
            fallbackLon: linkedIncident.fallbackLon,
            incidentId: linkedIncident.id,
          }}
        />
      )}

      {incidentId && suggestions && (
        <Card className="border-blue-200 bg-blue-50/40">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-1.5 text-blue-950">
              <Sparkles className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Auto-Suggestions for Linked Incident
            </CardTitle>
            <CardDescription>
              Click a recommended team or shelter below to attach it directly to this task.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {suggestions.teams && suggestions.teams.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-zinc-700">Nearest available teams:</span>
                {suggestions.teams.slice(0, 3).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTeamId(t.id)}
                    className={`rounded-[6px] border px-2 py-1 text-xs ${
                      teamId === t.id
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                    }`}
                  >
                    {t.name}
                    {typeof t.distance_km === "number" ? ` (${t.distance_km.toFixed(1)} km)` : ""}
                  </button>
                ))}
              </div>
            )}
            {suggestions.shelters && suggestions.shelters.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-zinc-700">Nearest open shelters:</span>
                {suggestions.shelters.slice(0, 3).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setShelterId(s.id)}
                    className={`rounded-[6px] border px-2 py-1 text-xs ${
                      shelterId === s.id
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50"
                    }`}
                  >
                    {s.name} ({Math.max(0, s.capacity - s.current_occupancy)} free)
                  </button>
                ))}
              </div>
            )}
            {suggestions.stock && suggestions.stock.length > 0 && (
              <div className="text-zinc-600">
                <span className="font-medium text-zinc-700">District stock highlights: </span>
                {suggestions.stock
                  .slice(0, 4)
                  .map(
                    (st) =>
                      `${st.resource_types?.name || "Supply"}: ${st.quantity_available} ${
                        st.resource_types?.unit || ""
                      } (${st.talukas?.name || ""})`
                  )
                  .join(" · ")}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6 space-y-4">
          {missingRequiredScope && (
            <div
              role="alert"
              className="rounded-[6px] border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 space-y-1"
            >
              <p className="font-semibold">
                No operational scope assigned to your account yet
              </p>
              <p>
                {actorRole === "shelter_manager"
                  ? "As a Shelter Manager, an Admin or Authority must assign at least one relief shelter under Users & Roles → Your Profile → Assigned Operational Scopes before you can create shelter tasks."
                  : actorRole === "rescue_manager"
                    ? "As a Rescue Manager, an Admin or Authority must assign at least one rescue team under Users & Roles → Your Profile → Assigned Operational Scopes before you can create rescue tasks."
                    : "Ask an Admin or Authority to assign a district or taluka scope under Users & Roles → Your Profile → Assigned Operational Scopes."}
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="task-title">Title *</Label>
              <Input
                id="task-title"
                required
                minLength={3}
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Deliver 200 water packets to Mulshi relief shelter"
              />
            </div>

            <div>
              <Label htmlFor="task-desc">Instructions / Description</Label>
              <textarea
                id="task-desc"
                maxLength={1000}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Operational instructions, landmarks, equipment needed (max 1000 chars)..."
                className="mt-1 w-full rounded-[6px] border border-zinc-200 bg-white p-3 text-sm text-zinc-900"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="task-type">Task Type *</Label>
                <select
                  id="task-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as TaskType)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
                >
                  {allowedTypes.map((t) => (
                    <option key={t} value={t}>
                      {TASK_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="task-priority">Priority *</Label>
                <select
                  id="task-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
                >
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {TASK_PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="task-taluka">Taluka *</Label>
                <select
                  id="task-taluka"
                  required
                  value={talukaId}
                  onChange={(e) => setTalukaId(e.target.value)}
                  disabled={talukas.length === 0}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm disabled:bg-zinc-50"
                >
                  {talukas.length === 0 && (
                    <option value="">No talukas in your assigned scope</option>
                  )}
                  {talukas.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="task-shelter">
                  Linked Shelter {actorRole === "shelter_manager" ? "*" : "(optional)"}
                </Label>
                <select
                  id="task-shelter"
                  required={actorRole === "shelter_manager"}
                  value={shelterId}
                  onChange={(e) => setShelterId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
                >
                  <option value="">
                    {shelters.length === 0 ? "No shelters in your assigned scope" : "None"}
                  </option>
                  {shelters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="task-team">
                  Assign Rescue Team {actorRole === "rescue_manager" ? "*" : "(optional)"}
                </Label>
                <select
                  id="task-team"
                  required={actorRole === "rescue_manager"}
                  value={teamId}
                  onChange={(e) => setTeamId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
                >
                  <option value="">
                    {teams.length === 0 ? "No rescue teams in your assigned scope" : "None"}
                  </option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="task-assignee">Assign Individual (optional)</Label>
                <select
                  id="task-assignee"
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2.5 text-sm"
                >
                  <option value="">Unassigned (Open)</option>
                  {filteredCandidates.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name} ({c.role.replace(/_/g, " ")})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <Label htmlFor="task-due">Due Time (optional)</Label>
                <Input
                  id="task-due"
                  type="datetime-local"
                  value={dueAt}
                  onChange={(e) => setDueAt(e.target.value)}
                />
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {error}
              </p>
            )}

            <Button type="submit" disabled={submitting || missingRequiredScope}>
              {submitting ? "Creating task..." : "Create Task"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
