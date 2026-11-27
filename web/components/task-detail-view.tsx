"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/page-header";
import { SendableLocation } from "@/components/shared/sendable-location";
import { PriorityBadge, StatusBadge, TaskStatusBadge } from "@/components/shared/badges";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from "@/lib/tasks";

interface TaskDetailPayload {
  task: {
    id: string;
    title: string;
    description: string;
    type: TaskType;
    priority: TaskPriority;
    status: TaskStatus;
    incident_id: string | null;
    shelter_id: string | null;
    allocation_id: string | null;
    taluka_id: string;
    assigned_to: string | null;
    assigned_team: string | null;
    created_by: string;
    due_at: string | null;
    created_at: string;
    completed_at: string | null;
    blocked_reason: string | null;
    talukas: {
      id: string;
      name: string;
      lat?: number | null;
      lon?: number | null;
      district_id: string;
      districts: { id: string; name: string } | null;
    } | null;
    shelters: { id: string; name: string; address: string; status: string; capacity: number; current_occupancy: number } | null;
    rescue_teams: { id: string; name: string; status: string; speciality: string } | null;
    incidents: {
      id: string;
      title: string;
      type: string;
      severity: string;
      status: string;
      lat?: number | null;
      lon?: number | null;
      talukas?: {
        id: string;
        name: string;
        lat?: number | null;
        lon?: number | null;
        districts?: { id: string; name: string } | null;
      } | null;
    } | null;
    allocations: { id: string; kind: string; status: string; quantity: number | null } | null;
  };
  events: Array<{
    id: string;
    user_id: string | null;
    kind: string;
    old_status: TaskStatus | null;
    new_status: TaskStatus | null;
    note: string | null;
    created_at: string;
    actor_profile: { full_name: string; role: string } | null;
  }>;
  profiles: Record<string, { full_name: string; role: string }>;
}

export function TaskDetailView({
  taskId,
  actorId,
  actorCanAssign,
  actorCanCancel,
  isTeamAssignee,
  candidates,
  teams,
}: {
  taskId: string;
  actorId: string;
  actorCanAssign: boolean;
  actorCanCancel: boolean;
  isTeamAssignee: boolean;
  candidates: Array<{ id: string; full_name: string; role: string }>;
  teams: Array<{ id: string; name: string }>;
}) {
  const [data, setData] = React.useState<TaskDetailPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [blockReason, setBlockReason] = React.useState("");
  const [showBlockInput, setShowBlockInput] = React.useState(false);
  const [commentText, setCommentText] = React.useState("");

  const [reassignUserId, setReassignUserId] = React.useState("");
  const [reassignTeamId, setReassignTeamId] = React.useState("");
  const [reassignNote, setReassignNote] = React.useState("");

  const loadDetail = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to load task.");
        return;
      }
      setData(json as TaskDetailPayload);
      setReassignUserId(json.task.assigned_to || "");
      setReassignTeamId(json.task.assigned_team || "");
    } catch {
      setError("Network error while loading task.");
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  React.useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function runTransition(
    status: "accepted" | "in_progress" | "blocked" | "done" | "cancelled",
    note = ""
  ) {
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "transition", status, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Action failed.");
        return;
      }
      setBlockReason("");
      setShowBlockInput(false);
      await loadDetail();
    } finally {
      setBusy(false);
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assign",
          assigned_to: reassignUserId || null,
          assigned_team: reassignTeamId || null,
          note: reassignNote,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Reassignment failed.");
        return;
      }
      setReassignNote("");
      await loadDetail();
    } finally {
      setBusy(false);
    }
  }

  async function handleComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentText.trim()) return;
    setActionError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "comment", note: commentText.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Comment failed.");
        return;
      }
      setCommentText("");
      await loadDetail();
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-[8px] border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
        Loading task...
      </div>
    );
  }
  if (error || !data) {
    return <ErrorState message={error || "Task not found."} onRetry={() => void loadDetail()} />;
  }

  const { task, events, profiles } = data;
  const isAssignee = task.assigned_to === actorId || isTeamAssignee;
  const isTerminal = task.status === "done" || task.status === "cancelled";
  const canCancel =
    !isTerminal && (task.created_by === actorId || actorCanCancel);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href="/dashboard/my-tasks"
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to tasks
        </Link>
        <PageHeader
          title={task.title}
          description={`${TASK_TYPE_LABELS[task.type]} · ${task.talukas?.name || ""}${
            task.talukas?.districts?.name ? `, ${task.talukas.districts.name}` : ""
          }`}
          actions={
            <div className="flex items-center gap-2">
              <PriorityBadge priority={task.priority} />
              <TaskStatusBadge status={task.status} />
            </div>
          }
        />
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-[6px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
        >
          {actionError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 items-start">
        {/* Left main column */}
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Task Instructions & Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <p className="text-zinc-800 whitespace-pre-wrap leading-relaxed">
                {task.description || "No detailed instructions provided."}
              </p>

              <SendableLocation
                variant="card"
                location={{
                  title: task.incidents?.title || task.title,
                  type: task.incidents?.type || task.type,
                  severity: task.incidents?.severity || task.priority,
                  talukaName: task.incidents?.talukas?.name || task.talukas?.name,
                  districtName:
                    task.incidents?.talukas?.districts?.name ||
                    task.talukas?.districts?.name,
                  lat: task.incidents?.lat ?? null,
                  lon: task.incidents?.lon ?? null,
                  fallbackLat:
                    task.incidents?.talukas?.lat ?? task.talukas?.lat ?? null,
                  fallbackLon:
                    task.incidents?.talukas?.lon ?? task.talukas?.lon ?? null,
                  incidentId: task.incidents?.id ?? task.incident_id,
                }}
              />

              {task.status === "blocked" && task.blocked_reason && (
                <div className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  <strong>Blocked reason:</strong> {task.blocked_reason}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-zinc-100">
                <div>
                  <span className="text-zinc-500 block">Assignee</span>
                  <span className="font-medium text-zinc-900">
                    {(task.assigned_to && profiles[task.assigned_to]?.full_name) ||
                      task.rescue_teams?.name ||
                      "Unassigned"}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Created by</span>
                  <span className="font-medium text-zinc-900">
                    {profiles[task.created_by]?.full_name || "Staff"}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Created at</span>
                  <span className="tabular-nums text-zinc-700">
                    {formatDateTimeIST(task.created_at)}
                  </span>
                </div>
                <div>
                  <span className="text-zinc-500 block">Due at</span>
                  <span className="tabular-nums text-zinc-700">
                    {task.due_at ? formatDateTimeIST(task.due_at) : "—"}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Linked Entities */}
          {(task.incidents || task.shelters || task.rescue_teams || task.allocations) && (
            <Card>
              <CardHeader>
                <CardTitle>Linked Entities</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                {task.incidents && (
                  <div className="flex items-center justify-between border border-zinc-200 rounded-[6px] p-2.5">
                    <div>
                      <span className="text-zinc-500">Incident:</span>{" "}
                      <span className="font-semibold text-zinc-900">{task.incidents.title}</span>
                    </div>
                    <Link
                      href={`/dashboard/incidents/${task.incidents.id}`}
                      className="font-medium underline underline-offset-4"
                    >
                      Open
                    </Link>
                  </div>
                )}
                {task.shelters && (
                  <div className="flex items-center justify-between border border-zinc-200 rounded-[6px] p-2.5">
                    <div>
                      <span className="text-zinc-500">Shelter:</span>{" "}
                      <span className="font-semibold text-zinc-900">{task.shelters.name}</span>{" "}
                      ({task.shelters.current_occupancy}/{task.shelters.capacity})
                    </div>
                    <StatusBadge status={task.shelters.status as "open"} />
                  </div>
                )}
                {task.rescue_teams && (
                  <div className="flex items-center justify-between border border-zinc-200 rounded-[6px] p-2.5">
                    <div>
                      <span className="text-zinc-500">Rescue Team:</span>{" "}
                      <span className="font-semibold text-zinc-900">{task.rescue_teams.name}</span>{" "}
                      ({task.rescue_teams.speciality})
                    </div>
                    <StatusBadge status={task.rescue_teams.status as "available"} />
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Timeline & Comments */}
          <Card>
            <CardHeader>
              <CardTitle>Timeline & Activity</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {events.length === 0 ? (
                <EmptyState message="No events logged yet." />
              ) : (
                <div className="space-y-3 border-l-2 border-zinc-200 pl-4">
                  {events.map((ev) => (
                    <div key={ev.id} className="text-xs space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-zinc-900">
                          {ev.actor_profile?.full_name || "System"}
                        </span>
                        <span className="uppercase tracking-wide text-[10px] text-zinc-500">
                          {ev.kind.replace("_", " ")}
                        </span>
                        {ev.old_status && ev.new_status && ev.old_status !== ev.new_status && (
                          <span className="text-zinc-600">
                            {TASK_STATUS_LABELS[ev.old_status]} → {TASK_STATUS_LABELS[ev.new_status]}
                          </span>
                        )}
                        <span className="text-zinc-400 tabular-nums ml-auto">
                          {formatDateTimeIST(ev.created_at)}
                        </span>
                      </div>
                      {ev.note && <p className="text-zinc-700 leading-relaxed">{ev.note}</p>}
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleComment} className="flex gap-2 pt-3 border-t border-zinc-100">
                <Input
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add an operational note or update..."
                  maxLength={1000}
                />
                <Button type="submit" size="sm" variant="outline" disabled={busy || !commentText.trim()}>
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Comment
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        {/* Right controls column */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Workflow Controls</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {isAssignee && task.status === "assigned" && (
                <Button
                  type="button"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void runTransition("accepted")}
                >
                  Accept Task
                </Button>
              )}

              {isAssignee && (task.status === "accepted" || task.status === "blocked") && (
                <Button
                  type="button"
                  className="w-full"
                  disabled={busy}
                  onClick={() => void runTransition("in_progress")}
                >
                  {task.status === "blocked" ? "Resume Work" : "Start Work"}
                </Button>
              )}

              {isAssignee && task.status === "in_progress" && (
                <Button
                  type="button"
                  className="w-full bg-green-700 hover:bg-green-800 text-white"
                  disabled={busy}
                  onClick={() => void runTransition("done")}
                >
                  Mark Done
                </Button>
              )}

              {isAssignee &&
                (task.status === "assigned" ||
                  task.status === "accepted" ||
                  task.status === "in_progress") && (
                  <div className="space-y-2 pt-1">
                    {!showBlockInput ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full border-red-200 text-red-700 hover:bg-red-50"
                        onClick={() => setShowBlockInput(true)}
                      >
                        Mark Blocked
                      </Button>
                    ) : (
                      <div className="space-y-2 rounded-[6px] border border-red-200 bg-red-50/50 p-2.5">
                        <Label htmlFor="block-reason" className="text-xs text-red-900">
                          Blocked reason *
                        </Label>
                        <Input
                          id="block-reason"
                          value={blockReason}
                          onChange={(e) => setBlockReason(e.target.value)}
                          placeholder="e.g. Road submerged near bridge"
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            disabled={busy || !blockReason.trim()}
                            onClick={() => void runTransition("blocked", blockReason.trim())}
                          >
                            Confirm Blocked
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setShowBlockInput(false)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {canCancel && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full text-zinc-700"
                  disabled={busy}
                  onClick={() => void runTransition("cancelled", "Cancelled by staff")}
                >
                  Cancel Task
                </Button>
              )}

              {!isAssignee && !canCancel && (
                <p className="text-xs text-zinc-500">
                  Workflow transitions are restricted to the assigned responder/team.
                </p>
              )}
            </CardContent>
          </Card>

          {actorCanAssign && !isTerminal && (
            <Card>
              <CardHeader>
                <CardTitle>Assign / Reassign</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleAssign} className="space-y-3">
                  <div>
                    <Label htmlFor="reassign-user" className="text-xs">
                      Assignee user
                    </Label>
                    <select
                      id="reassign-user"
                      value={reassignUserId}
                      onChange={(e) => setReassignUserId(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      <option value="">None</option>
                      {candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.role.replace(/_/g, " ")})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label htmlFor="reassign-team" className="text-xs">
                      Rescue team
                    </Label>
                    <select
                      id="reassign-team"
                      value={reassignTeamId}
                      onChange={(e) => setReassignTeamId(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[6px] border border-zinc-200 bg-white px-2 text-xs"
                    >
                      <option value="">None</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <Label htmlFor="reassign-note" className="text-xs">
                      Assignment note
                    </Label>
                    <Input
                      id="reassign-note"
                      value={reassignNote}
                      onChange={(e) => setReassignNote(e.target.value)}
                      placeholder="Optional handoff note..."
                    />
                  </div>

                  <Button type="submit" size="sm" variant="outline" className="w-full" disabled={busy}>
                    Save Assignment
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
