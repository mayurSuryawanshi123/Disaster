"use client";

import * as React from "react";
import Link from "next/link";
import { LifeBuoy, MapPin, UserMinus, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge, TaskStatusBadge } from "@/components/shared/badges";
import { EmptyState } from "@/components/shared/state-views";
import { TEAM_STATUSES, type TeamStatus } from "@/lib/resources";
import type { TaskStatus } from "@/lib/tasks";

export interface ScopedTeamItem {
  id: string;
  name: string;
  taluka_id: string;
  member_count: number;
  speciality: string;
  status: TeamStatus;
  lat: number | null;
  lon: number | null;
  talukas: {
    id: string;
    name: string;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;
  members: Array<{
    user_id: string;
    full_name: string;
    role: string;
  }>;
}

export function RescueOpsView({
  initialTeams,
  volunteers,
  incidents,
  teamTasks,
}: {
  initialTeams: ScopedTeamItem[];
  volunteers: Array<{ id: string; full_name: string }>;
  incidents: Array<{ id: string; title: string }>;
  teamTasks: Array<{
    id: string;
    title: string;
    status: TaskStatus;
    assigned_team: string | null;
  }>;
}) {
  const [teams, setTeams] = React.useState(initialTeams);
  const [selectedVol, setSelectedVol] = React.useState<Record<string, string>>({});
  const [coordsDraft, setCoordsDraft] = React.useState<
    Record<string, { lat: string; lon: string }>
  >(() =>
    Object.fromEntries(
      initialTeams.map((t) => [
        t.id,
        {
          lat: t.lat !== null ? String(t.lat) : "",
          lon: t.lon !== null ? String(t.lon) : "",
        },
      ])
    )
  );
  const [assignTeamId, setAssignTeamId] = React.useState(initialTeams[0]?.id || "");
  const [assignIncidentId, setAssignIncidentId] = React.useState(incidents[0]?.id || "");
  const [assignNote, setAssignNote] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function patchTeam(
    teamId: string,
    patch: Partial<{ status: TeamStatus; lat: number; lon: number }>
  ) {
    setBusyId(teamId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Team update failed.");
        return;
      }
      setTeams((prev) =>
        prev.map((t) => (t.id === teamId ? { ...t, ...json.team } : t))
      );
      setMessage("Rescue team updated.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddMember(teamId: string) {
    const uid = selectedVol[teamId] || volunteers[0]?.id;
    if (!uid) return;
    setBusyId(teamId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/teams/${encodeURIComponent(teamId)}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: uid }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to add member.");
        return;
      }
      const vol = volunteers.find((v) => v.id === uid);
      setTeams((prev) =>
        prev.map((t) => {
          if (t.id !== teamId) return t;
          if (t.members.some((m) => m.user_id === uid)) return t;
          return {
            ...t,
            members: [
              ...t.members,
              { user_id: uid, full_name: vol?.full_name || "Volunteer", role: "volunteer" },
            ],
            member_count: t.member_count + 1,
          };
        })
      );
      setMessage("Member added to team.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveMember(teamId: string, userId: string) {
    setBusyId(teamId);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(
        `/api/teams/${encodeURIComponent(teamId)}/members?user_id=${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to remove member.");
        return;
      }
      setTeams((prev) =>
        prev.map((t) =>
          t.id === teamId
            ? { ...t, members: t.members.filter((m) => m.user_id !== userId) }
            : t
        )
      );
      setMessage("Member removed from team.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleAssignToIncident(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setError(null);
    setBusyId("assign-inc");
    try {
      const res = await fetch("/api/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          incident_id: assignIncidentId,
          kind: "team",
          team_id: assignTeamId,
          note: assignNote || "Requested via Rescue Ops",
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to assign team to incident.");
        return;
      }
      setAssignNote("");
      setMessage("Team deployment request created.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rescue Team Operations"
        description="Manage assigned rescue teams, volunteer rosters, live coordinates, and field rescue tasks."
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

      {teams.length === 0 ? (
        <EmptyState message="No rescue teams are assigned to your scope yet." />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {teams.map((team) => {
            const isBusy = busyId === team.id;
            const coords = coordsDraft[team.id] || { lat: "", lon: "" };
            const linkedTasks = teamTasks.filter((t) => t.assigned_team === team.id);
            return (
              <Card key={team.id} className="border-zinc-200 bg-white">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base flex items-center gap-1.5">
                        <LifeBuoy className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                        {team.name}
                      </CardTitle>
                      <CardDescription>
                        {team.talukas?.name || ""} · {team.speciality}
                      </CardDescription>
                    </div>
                    <StatusBadge status={team.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Status toggles */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-zinc-500">Status:</span>
                    {TEAM_STATUSES.map((st) => (
                      <button
                        key={st}
                        type="button"
                        disabled={isBusy}
                        onClick={() => void patchTeam(team.id, { status: st })}
                        className={`rounded-[6px] border px-2.5 py-1 text-xs font-medium capitalize ${
                          team.status === st
                            ? "border-zinc-900 bg-zinc-900 text-white"
                            : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                        }`}
                      >
                        {st.replace("_", " ")}
                      </button>
                    ))}
                  </div>

                  {/* Location update */}
                  <div className="rounded-[6px] border border-zinc-200 bg-zinc-50/70 p-3 space-y-2">
                    <Label className="text-xs flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      Last Known Coordinates
                    </Label>
                    <div className="grid grid-cols-3 gap-2">
                      <Input
                        placeholder="Lat"
                        value={coords.lat}
                        onChange={(e) =>
                          setCoordsDraft((prev) => ({
                            ...prev,
                            [team.id]: { ...coords, lat: e.target.value },
                          }))
                        }
                        className="h-9 bg-white text-xs"
                      />
                      <Input
                        placeholder="Lon"
                        value={coords.lon}
                        onChange={(e) =>
                          setCoordsDraft((prev) => ({
                            ...prev,
                            [team.id]: { ...coords, lon: e.target.value },
                          }))
                        }
                        className="h-9 bg-white text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() =>
                          void patchTeam(team.id, {
                            lat: Number(coords.lat),
                            lon: Number(coords.lon),
                          })
                        }
                      >
                        Update
                      </Button>
                    </div>
                  </div>

                  {/* Roster management */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-zinc-800">
                      Members ({team.members.length})
                    </p>
                    <div className="space-y-1">
                      {team.members.map((m) => (
                        <div
                          key={m.user_id}
                          className="flex items-center justify-between text-xs border border-zinc-200 rounded px-2.5 py-1.5"
                        >
                          <span>{m.full_name}</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRemoveMember(team.id, m.user_id)}
                            className="text-red-600 hover:underline inline-flex items-center gap-1"
                          >
                            <UserMinus className="h-3 w-3" aria-hidden="true" />
                            Remove
                          </button>
                        </div>
                      ))}
                    </div>

                    {volunteers.length > 0 && (
                      <div className="flex gap-2">
                        <select
                          value={selectedVol[team.id] || volunteers[0]?.id || ""}
                          onChange={(e) =>
                            setSelectedVol((prev) => ({ ...prev, [team.id]: e.target.value }))
                          }
                          className="h-9 flex-1 rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                        >
                          {volunteers.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.full_name}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void handleAddMember(team.id)}
                        >
                          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          Add
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Team tasks */}
                  <div className="pt-2 border-t border-zinc-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-800">
                        Rescue Tasks ({linkedTasks.length})
                      </span>
                      <Link
                        href={`/dashboard/tasks/new?team_id=${encodeURIComponent(
                          team.id
                        )}&taluka_id=${encodeURIComponent(team.taluka_id)}&type=rescue`}
                        className="text-xs font-medium underline underline-offset-4 text-zinc-900"
                      >
                        + Create rescue task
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

      {/* Assign team to an incident */}
      {teams.length > 0 && incidents.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Assign Team to Incident</CardTitle>
            <CardDescription>
              Creates a team deployment allocation request for an active incident in your scope.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAssignToIncident} className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
              <div>
                <Label className="text-xs">Team</Label>
                <select
                  value={assignTeamId}
                  onChange={(e) => setAssignTeamId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Incident</Label>
                <select
                  value={assignIncidentId}
                  onChange={(e) => setAssignIncidentId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                >
                  {incidents.map((inc) => (
                    <option key={inc.id} value={inc.id}>
                      {inc.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className="text-xs">Dispatch note</Label>
                <Input
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  placeholder="Optional instructions..."
                />
              </div>
              <Button type="submit" size="sm" disabled={busyId === "assign-inc"}>
                Assign to Incident
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
