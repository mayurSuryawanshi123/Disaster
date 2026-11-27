"use client";

import * as React from "react";
import Link from "next/link";
import { Plus, UserPlus, UserMinus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/badges";
import { FilterBar, FILTER_SELECT_CLASS } from "@/components/shared/filter-bar";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { Modal } from "@/components/shared/modal";
import {
  TEAM_STATUSES,
  TeamStatus,
  createTeamSchema,
  teamMemberSchema,
} from "@/lib/resources";
import { roleHasPermission } from "@/lib/permissions";
import { UserRole } from "@/lib/rbac";

export interface TeamMemberInfo {
  user_id: string;
  full_name: string;
  phone: string;
  role: string;
}

export interface RescueTeamRow {
  id: string;
  name: string;
  taluka_id: string;
  lead_user_id: string | null;
  member_count: number;
  speciality: string;
  status: TeamStatus;
  lat: number | null;
  lon: number | null;
  is_active: boolean;
  updated_at: string;
  talukas: {
    id: string;
    name: string;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;
  members: TeamMemberInfo[];
}

export interface VolunteerOption {
  id: string;
  full_name: string;
  phone: string;
  role: string;
}

interface TeamsViewProps {
  initialTeams: RescueTeamRow[];
  initialVolunteers: VolunteerOption[];
  districts: Array<{ id: string; name: string }>;
  talukas: Array<{ id: string; name: string; district_id: string; lat: number; lon: number }>;
  userRole: UserRole;
}

export function TeamsView({
  initialTeams,
  initialVolunteers,
  districts,
  talukas,
  userRole,
}: TeamsViewProps) {
  const canManage = roleHasPermission(userRole, "teams.manage");
  const canCreateTask = roleHasPermission(userRole, "tasks.create");
  const [teams, setTeams] = React.useState<RescueTeamRow[]>(initialTeams);
  const [volunteers, setVolunteers] = React.useState<VolunteerOption[]>(initialVolunteers);
  const [districtFilter, setDistrictFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  // Create team modal
  const [createOpen, setCreateOpen] = React.useState(false);
  const [tName, setTName] = React.useState("");
  const [tTalukaId, setTTalukaId] = React.useState(talukas[0]?.id || "");
  const [tMemberCount, setTMemberCount] = React.useState("6");
  const [tSpeciality, setTSpeciality] = React.useState("");
  const [tLeadId, setTLeadId] = React.useState("");
  const [createErr, setCreateErr] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  // Manage members modal
  const [memberTeam, setMemberTeam] = React.useState<RescueTeamRow | null>(null);
  const [selectedVolId, setSelectedVolId] = React.useState(
    initialVolunteers[0]?.id || ""
  );
  const [memberErr, setMemberErr] = React.useState<string | null>(null);
  const [memberBusy, setMemberBusy] = React.useState(false);

  const fetchTeams = React.useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/teams", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to load rescue teams.");
        return;
      }
      setTeams(data.teams || []);
      if (data.availableVolunteers) {
        setVolunteers(data.availableVolunteers);
      }
      if (memberTeam) {
        const refreshed = (data.teams || []).find(
          (t: RescueTeamRow) => t.id === memberTeam.id
        );
        setMemberTeam(refreshed || null);
      }
    } catch {
      setError("Network error while loading rescue teams.");
    }
  }, [memberTeam]);

  const filteredTeams = React.useMemo(() => {
    return teams.filter((t) => {
      if (districtFilter && t.talukas?.district_id !== districtFilter) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      return true;
    });
  }, [teams, districtFilter, statusFilter]);

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateErr(null);

    const taluka = talukas.find((t) => t.id === tTalukaId);
    const parsed = createTeamSchema.safeParse({
      name: tName,
      taluka_id: tTalukaId,
      lead_user_id: tLeadId || null,
      member_count: Number(tMemberCount),
      speciality: tSpeciality,
      status: "available",
      lat: taluka?.lat ?? null,
      lon: taluka?.lon ?? null,
    });

    if (!parsed.success) {
      setCreateErr(parsed.error.issues[0]?.message || "Invalid team input.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateErr(data.error || "Failed to create team.");
        return;
      }
      await fetchTeams();
      setCreateOpen(false);
      setTName("");
      setTSpeciality("");
    } catch {
      setCreateErr("Network error while creating team.");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (teamId: string, nextStatus: TeamStatus) => {
    setError(null);
    try {
      const res = await fetch(`/api/teams/${teamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to update team status.");
        return;
      }
      await fetchTeams();
    } catch {
      setError("Network error while updating team status.");
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberTeam) return;
    setMemberErr(null);

    const parsed = teamMemberSchema.safeParse({ user_id: selectedVolId });
    if (!parsed.success) {
      setMemberErr(parsed.error.issues[0]?.message || "Please choose a volunteer.");
      return;
    }

    setMemberBusy(true);
    try {
      const res = await fetch(`/api/teams/${memberTeam.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json();
      if (!res.ok) {
        setMemberErr(data.error || "Failed to add volunteer.");
        return;
      }
      await fetchTeams();
    } catch {
      setMemberErr("Network error while adding member.");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleRemoveMember = async (teamId: string, userId: string) => {
    setMemberErr(null);
    setMemberBusy(true);
    try {
      const res = await fetch(
        `/api/teams/${teamId}/members?user_id=${encodeURIComponent(userId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setMemberErr(data.error || "Failed to remove member.");
        return;
      }
      await fetchTeams();
    } catch {
      setMemberErr("Network error while removing member.");
    } finally {
      setMemberBusy(false);
    }
  };

  const handleDeactivateTeam = async (team: RescueTeamRow) => {
    if (!confirm(`Deactivate team "${team.name}"?`)) return;
    setError(null);
    try {
      const res = await fetch(`/api/teams/${team.id}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to deactivate team.");
        return;
      }
      await fetchTeams();
    } catch {
      setError("Network error while deactivating team.");
    }
  };

  const activeFilters = (districtFilter ? 1 : 0) + (statusFilter ? 1 : 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rescue Teams"
        description="Active field response units, specialities, base talukas, and assigned volunteers"
        actions={
          <div className="flex items-center gap-2">
            {canCreateTask && (
              <Link
                href={`/dashboard/tasks/new?type=rescue${teams[0] ? `&team_id=${encodeURIComponent(teams[0].id)}&taluka_id=${encodeURIComponent(teams[0].taluka_id)}` : ""}`}
                className="inline-flex h-8 items-center rounded-[6px] border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                Create task
              </Link>
            )}
            {canManage && (
              <Button
                size="sm"
                onClick={() => {
                  setCreateErr(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Create team</span>
              </Button>
            )}
          </div>
        }
      />

      {error && <ErrorState message={error} onRetry={fetchTeams} />}

      <FilterBar
        activeCount={activeFilters}
        onClear={() => {
          setDistrictFilter("");
          setStatusFilter("");
        }}
        meta={`${filteredTeams.length} team(s)`}
      >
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

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={FILTER_SELECT_CLASS}
        >
          <option value="">All statuses</option>
          {TEAM_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st === "off_duty" ? "Off Duty" : st.charAt(0).toUpperCase() + st.slice(1)}
            </option>
          ))}
        </select>
      </FilterBar>

      {filteredTeams.length === 0 ? (
        <EmptyState message="No rescue teams match your current filters." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTeams.map((team) => (
            <Card key={team.id} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{team.name}</CardTitle>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      {team.talukas?.name || "—"}, {team.talukas?.districts?.name || "—"}
                    </p>
                  </div>
                  <StatusBadge status={team.status} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm flex-1 flex flex-col justify-between">
                <div className="space-y-2">
                  <div>
                    <span className="text-xs text-zinc-500 block">Speciality</span>
                    <span className="text-zinc-900">{team.speciality}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-1 border-t border-zinc-200">
                    <span className="text-zinc-500">Team Strength</span>
                    <span className="font-medium text-zinc-900 tabular-nums">
                      {team.member_count} personnel ({team.members.length} linked)
                    </span>
                  </div>
                  {team.members.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {team.members.map((m) => (
                        <span
                          key={m.user_id}
                          className="rounded-[6px] border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-xs text-zinc-700"
                        >
                          {m.full_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {canManage && (
                  <div className="pt-3 border-t border-zinc-200 flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Change status for ${team.name}`}
                      value={team.status}
                      onChange={(e) =>
                        handleStatusChange(team.id, e.target.value as TeamStatus)
                      }
                      className="h-8 rounded-[6px] border border-zinc-200 bg-white px-2 text-xs text-zinc-900 flex-1 min-w-[110px]"
                    >
                      <option value="available">Available</option>
                      <option value="deployed">Deployed</option>
                      <option value="off_duty">Off Duty</option>
                    </select>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setMemberTeam(team);
                        setMemberErr(null);
                      }}
                    >
                      <UserPlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Members</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Deactivate ${team.name}`}
                      onClick={() => handleDeactivateTeam(team)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-red-600" strokeWidth={1.75} />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Create Team Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Rescue Team"
        description="Register a field response team stationed at a Pune Division taluka."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateTeam} className="space-y-4">
          {createErr && <ErrorState message={createErr} />}

          <div className="space-y-1.5">
            <Label htmlFor="team-name">Team Name</Label>
            <Input
              id="team-name"
              value={tName}
              onChange={(e) => setTName(e.target.value)}
              placeholder="e.g., Maval Ghat Response Unit"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="team-taluka">Base Taluka</Label>
              <select
                id="team-taluka"
                value={tTalukaId}
                onChange={(e) => setTTalukaId(e.target.value)}
                className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
              >
                {talukas.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="team-count">Member Count</Label>
              <Input
                id="team-count"
                type="number"
                min={1}
                value={tMemberCount}
                onChange={(e) => setTMemberCount(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="team-speciality">Speciality</Label>
            <Input
              id="team-speciality"
              value={tSpeciality}
              onChange={(e) => setTSpeciality(e.target.value)}
              placeholder="e.g., Swift-water & boat rescue"
              required
            />
          </div>

          {volunteers.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="team-lead">Team Lead (Optional Volunteer)</Label>
              <select
                id="team-lead"
                value={tLeadId}
                onChange={(e) => setTLeadId(e.target.value)}
                className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
              >
                <option value="">None assigned</option>
                {volunteers.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.full_name} ({v.phone})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Creating..." : "Create team"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Manage Team Members Modal */}
      <Modal
        open={Boolean(memberTeam)}
        onClose={() => setMemberTeam(null)}
        title={memberTeam ? `Manage Members · ${memberTeam.name}` : "Manage Members"}
        description="Assign or remove volunteer users on this rescue team."
        maxWidthClass="max-w-md"
      >
        {memberTeam && (
          <div className="space-y-4">
            {memberErr && <ErrorState message={memberErr} />}

            <form onSubmit={handleAddMember} className="flex items-end gap-2">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="add-volunteer">Add Volunteer</Label>
                <select
                  id="add-volunteer"
                  value={selectedVolId}
                  onChange={(e) => setSelectedVolId(e.target.value)}
                  className="flex h-10 w-full rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900"
                >
                  {volunteers.length === 0 ? (
                    <option value="">No volunteer users found</option>
                  ) : (
                    volunteers.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.full_name} ({v.phone})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <Button
                type="submit"
                disabled={memberBusy || volunteers.length === 0 || !selectedVolId}
              >
                Add
              </Button>
            </form>

            <div className="border-t border-zinc-200 pt-3 space-y-2">
              <p className="text-xs font-medium text-zinc-700">
                Current Assigned Volunteers ({memberTeam.members.length})
              </p>
              {memberTeam.members.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No volunteers linked to this team yet.
                </p>
              ) : (
                <ul className="divide-y divide-zinc-200 border border-zinc-200 rounded-[8px]">
                  {memberTeam.members.map((m) => (
                    <li
                      key={m.user_id}
                      className="flex items-center justify-between px-3 py-2 text-sm"
                    >
                      <div>
                        <div className="font-medium text-zinc-900">{m.full_name}</div>
                        {m.phone && (
                          <div className="text-xs text-zinc-500 tabular-nums">{m.phone}</div>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={memberBusy}
                        onClick={() => handleRemoveMember(memberTeam.id, m.user_id)}
                      >
                        <UserMinus className="h-3.5 w-3.5 text-red-600" strokeWidth={1.75} />
                        <span>Remove</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
