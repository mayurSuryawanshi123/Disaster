"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, Columns, List, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { PriorityBadge, TaskStatusBadge } from "@/components/shared/badges";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableHeaderCell,
  DataTableRow,
} from "@/components/shared/data-table";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  isTaskOverdue,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
  TASK_STATUSES,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  TASK_TYPES,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from "@/lib/tasks";

export interface TaskRowItem {
  id: string;
  title: string;
  description: string;
  type: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  taluka_id: string;
  assigned_to: string | null;
  assigned_team: string | null;
  due_at: string | null;
  created_at: string;
  blocked_reason: string | null;
  talukas: {
    id: string;
    name: string;
    district_id: string;
    districts: { id: string; name: string } | null;
  } | null;
  shelters: { id: string; name: string } | null;
  rescue_teams: { id: string; name: string } | null;
  incidents: { id: string; title: string } | null;
  assignee_profile: { full_name: string; role: string } | null;
}

const BOARD_COLUMNS: Array<{
  key: string;
  label: string;
  statuses: TaskStatus[];
}> = [
  { key: "open", label: "Open", statuses: ["open"] },
  { key: "assigned", label: "Assigned / Accepted", statuses: ["assigned", "accepted"] },
  { key: "in_progress", label: "In Progress", statuses: ["in_progress"] },
  { key: "blocked", label: "Blocked", statuses: ["blocked"] },
  { key: "done", label: "Done", statuses: ["done"] },
];

export function TasksBoardView({
  districts,
  assignees,
  canCreate,
}: {
  districts: Array<{ id: string; name: string }>;
  assignees: Array<{ id: string; full_name: string }>;
  canCreate: boolean;
}) {
  const [tasks, setTasks] = React.useState<TaskRowItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [viewMode, setViewMode] = React.useState<"board" | "list">("board");

  const [districtFilter, setDistrictFilter] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState("");
  const [priorityFilter, setPriorityFilter] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [assigneeFilter, setAssigneeFilter] = React.useState("");
  const [overdueOnly, setOverdueOnly] = React.useState(false);

  const loadTasks = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (districtFilter) params.set("district_id", districtFilter);
      if (typeFilter) params.set("type", typeFilter);
      if (priorityFilter) params.set("priority", priorityFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (assigneeFilter) params.set("assignee_id", assigneeFilter);
      if (overdueOnly) params.set("overdue", "true");

      const res = await fetch(`/api/tasks?${params.toString()}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to load tasks.");
        return;
      }
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
    } catch {
      setError("Network error while loading tasks.");
    } finally {
      setLoading(false);
    }
  }, [districtFilter, typeFilter, priorityFilter, statusFilter, assigneeFilter, overdueOnly]);

  React.useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operational Tasks"
        description="Assign, track, and unblock incident verification, rescue, shelter, and supply tasks in your scope."
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-[6px] border border-zinc-200 bg-zinc-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode("board")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 font-medium ${
                  viewMode === "board"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-700 hover:text-zinc-900"
                }`}
              >
                <Columns className="h-3.5 w-3.5" aria-hidden="true" />
                Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className={`inline-flex items-center gap-1 rounded-[4px] px-2.5 py-1 font-medium ${
                  viewMode === "list"
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-700 hover:text-zinc-900"
                }`}
              >
                <List className="h-3.5 w-3.5" aria-hidden="true" />
                List
              </button>
            </div>

            {canCreate && (
              <Link
                href="/dashboard/tasks/new"
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Task
              </Link>
            )}
          </div>
        }
      />

      {/* Filter Bar */}
      <div className="rounded-[8px] border border-zinc-200 bg-white p-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <select
          aria-label="Filter by district"
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          className="h-9 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs"
        >
          <option value="">All districts</option>
          {districts.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="h-9 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs"
        >
          <option value="">All types</option>
          {TASK_TYPES.map((t) => (
            <option key={t} value={t}>
              {TASK_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="h-9 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs"
        >
          <option value="">All priorities</option>
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {TASK_PRIORITY_LABELS[p]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs"
        >
          <option value="">All statuses</option>
          {TASK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {TASK_STATUS_LABELS[s]}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by assignee"
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className="h-9 rounded-[6px] border border-zinc-200 bg-white px-2.5 text-xs"
        >
          <option value="">All assignees</option>
          {assignees.map((a) => (
            <option key={a.id} value={a.id}>
              {a.full_name}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-2 text-xs text-zinc-700 px-2 cursor-pointer">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
            className="rounded border-zinc-300"
          />
          <span>Overdue only</span>
        </label>
      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => void loadTasks()} />
      ) : loading ? (
        <div className="rounded-[8px] border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
          Loading tasks...
        </div>
      ) : tasks.length === 0 ? (
        <EmptyState
          message="No operational tasks matched the current filters."
          action={
            canCreate ? (
              <Link
                href="/dashboard/tasks/new"
                className="inline-flex h-8 items-center gap-1.5 rounded-[6px] bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
              >
                Create first task
              </Link>
            ) : undefined
          }
        />
      ) : viewMode === "board" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3 xl:grid-cols-5 items-start">
          {BOARD_COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => col.statuses.includes(t.status));
            return (
              <div
                key={col.key}
                className="rounded-[8px] border border-zinc-200 bg-zinc-50/70 p-2.5 space-y-2.5"
              >
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold text-zinc-700">{col.label}</h2>
                  <span className="rounded-full bg-white border border-zinc-200 px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-700">
                    {colTasks.length}
                  </span>
                </div>

                {colTasks.length === 0 ? (
                  <p className="text-[11px] text-zinc-400 px-1 py-4 text-center">
                    No tasks
                  </p>
                ) : (
                  colTasks.map((task) => {
                    const overdue = isTaskOverdue(task.due_at, task.status);
                    return (
                      <Link key={task.id} href={`/dashboard/tasks/${task.id}`} className="block">
                        <Card
                          className={`hover:border-zinc-400 transition-colors ${
                            overdue ? "border-red-300 bg-red-50/30" : "border-zinc-200 bg-white"
                          }`}
                        >
                          <CardContent className="p-3 space-y-2">
                            <div className="flex items-center justify-between gap-1.5">
                              <PriorityBadge priority={task.priority} />
                              {overdue && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-700">
                                  <AlertCircle className="h-3 w-3" aria-hidden="true" />
                                  Overdue
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold text-zinc-900 line-clamp-2">
                              {task.title}
                            </p>
                            <div className="text-[11px] text-zinc-500 space-y-0.5">
                              <div>{TASK_TYPE_LABELS[task.type]}</div>
                              <div>{task.talukas?.name || "—"}</div>
                              <div className="text-zinc-700 font-medium">
                                {task.assignee_profile?.full_name ||
                                  task.rescue_teams?.name ||
                                  "Unassigned"}
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      </Link>
                    );
                  })
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <DataTable>
          <DataTableHead>
            <tr>
              <DataTableHeaderCell stickyLeft>Title</DataTableHeaderCell>
              <DataTableHeaderCell>Type</DataTableHeaderCell>
              <DataTableHeaderCell>Priority</DataTableHeaderCell>
              <DataTableHeaderCell>Status</DataTableHeaderCell>
              <DataTableHeaderCell>Taluka</DataTableHeaderCell>
              <DataTableHeaderCell>Assignee</DataTableHeaderCell>
              <DataTableHeaderCell>Due</DataTableHeaderCell>
            </tr>
          </DataTableHead>
          <tbody>
            {tasks.map((task) => {
              const overdue = isTaskOverdue(task.due_at, task.status);
              return (
                <DataTableRow key={task.id} className={overdue ? "bg-red-50/30" : undefined}>
                  <DataTableCell stickyLeft>
                    <Link
                      href={`/dashboard/tasks/${task.id}`}
                      className="font-medium text-zinc-900 hover:underline underline-offset-4"
                    >
                      {task.title}
                    </Link>
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-600">
                    {TASK_TYPE_LABELS[task.type]}
                  </DataTableCell>
                  <DataTableCell>
                    <PriorityBadge priority={task.priority} />
                  </DataTableCell>
                  <DataTableCell>
                    <TaskStatusBadge status={task.status} />
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-600">
                    {task.talukas?.name || "—"}
                  </DataTableCell>
                  <DataTableCell className="text-xs text-zinc-700">
                    {task.assignee_profile?.full_name || task.rescue_teams?.name || "Unassigned"}
                  </DataTableCell>
                  <DataTableCell className="text-xs tabular-nums">
                    {task.due_at ? (
                      <span className={overdue ? "font-semibold text-red-700" : "text-zinc-500"}>
                        {formatDateTimeIST(task.due_at)}
                        {overdue ? " (Overdue)" : ""}
                      </span>
                    ) : (
                      "—"
                    )}
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
