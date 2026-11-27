"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Play, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { PriorityBadge, TaskStatusBadge } from "@/components/shared/badges";
import { EmptyState, ErrorState } from "@/components/shared/state-views";
import { formatDateTimeIST } from "@/lib/format";
import {
  isTaskOverdue,
  TASK_STATUS_LABELS,
  TASK_TYPE_LABELS,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from "@/lib/tasks";

interface MyTaskItem {
  id: string;
  title: string;
  description: string;
  type: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  due_at: string | null;
  blocked_reason: string | null;
  talukas: { name: string } | null;
  shelters: { name: string } | null;
  rescue_teams: { name: string } | null;
}

const GROUPS: Array<{ key: string; label: string; statuses: TaskStatus[] }> = [
  { key: "action", label: "Assigned / Ready", statuses: ["assigned", "accepted"] },
  { key: "active", label: "In Progress", statuses: ["in_progress"] },
  { key: "blocked", label: "Blocked", statuses: ["blocked"] },
  { key: "completed", label: "Completed", statuses: ["done", "cancelled"] },
];

export function MyTasksView() {
  const [tasks, setTasks] = React.useState<MyTaskItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [blockingId, setBlockingId] = React.useState<string | null>(null);
  const [blockReason, setBlockReason] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);

  const loadMyTasks = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/tasks?mine=true", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to load your tasks.");
        return;
      }
      setTasks(Array.isArray(data.tasks) ? data.tasks : []);
    } catch {
      setError("Network error loading your tasks.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadMyTasks();
  }, [loadMyTasks]);

  async function transition(
    taskId: string,
    status: "accepted" | "in_progress" | "blocked" | "done",
    note = ""
  ) {
    setBusyId(taskId);
    setActionError(null);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "transition", status, note }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Could not update task status.");
        return;
      }
      setBlockingId(null);
      setBlockReason("");
      await loadMyTasks();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5 max-w-3xl mx-auto">
      <PageHeader
        title="My Tasks"
        description="Mobile-friendly queue of tasks assigned directly to you or your rescue team."
      />

      {actionError && (
        <div
          role="alert"
          className="rounded-[6px] border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-800"
        >
          {actionError}
        </div>
      )}

      {error ? (
        <ErrorState message={error} onRetry={() => void loadMyTasks()} />
      ) : loading ? (
        <div className="rounded-[8px] border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
          Loading your tasks...
        </div>
      ) : tasks.length === 0 ? (
        <EmptyState message="No tasks are currently assigned to you or your team." />
      ) : (
        <div className="space-y-6">
          {GROUPS.map((group) => {
            const items = tasks.filter((t) => group.statuses.includes(t.status));
            if (items.length === 0) return null;
            return (
              <section key={group.key} className="space-y-2.5">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {group.label} ({items.length})
                </h2>

                <div className="space-y-3">
                  {items.map((task) => {
                    const overdue = isTaskOverdue(task.due_at, task.status);
                    const isBusy = busyId === task.id;
                    return (
                      <Card
                        key={task.id}
                        className={overdue ? "border-red-300 bg-red-50/30" : "border-zinc-200 bg-white"}
                      >
                        <CardContent className="p-4 space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <PriorityBadge priority={task.priority} />
                            <TaskStatusBadge status={task.status} />
                            {overdue && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700">
                                <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                Overdue
                              </span>
                            )}
                          </div>

                          <div>
                            <Link
                              href={`/dashboard/tasks/${task.id}`}
                              className="text-base font-semibold text-zinc-900 hover:underline underline-offset-4 block"
                            >
                              {task.title}
                            </Link>
                            <p className="text-xs text-zinc-500 mt-0.5">
                              {TASK_TYPE_LABELS[task.type]}
                              {task.talukas?.name ? ` · ${task.talukas.name}` : ""}
                              {task.shelters?.name ? ` · ${task.shelters.name}` : ""}
                              {task.rescue_teams?.name ? ` · ${task.rescue_teams.name}` : ""}
                            </p>
                          </div>

                          {task.description && (
                            <p className="text-xs text-zinc-700 leading-relaxed line-clamp-2">
                              {task.description}
                            </p>
                          )}

                          {task.due_at && (
                            <p className="text-[11px] text-zinc-500 tabular-nums">
                              Due: {formatDateTimeIST(task.due_at)}
                            </p>
                          )}

                          {task.status === "blocked" && task.blocked_reason && (
                            <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                              Blocked: {task.blocked_reason}
                            </p>
                          )}

                          {/* Touch-friendly mobile buttons (min 44px height) */}
                          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap pt-1">
                            {task.status === "assigned" && (
                              <Button
                                type="button"
                                className="h-11 w-full sm:w-auto text-sm"
                                disabled={isBusy}
                                onClick={() => void transition(task.id, "accepted")}
                              >
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                Accept
                              </Button>
                            )}

                            {(task.status === "accepted" || task.status === "blocked") && (
                              <Button
                                type="button"
                                className="h-11 w-full sm:w-auto text-sm"
                                disabled={isBusy}
                                onClick={() => void transition(task.id, "in_progress")}
                              >
                                <Play className="h-4 w-4" aria-hidden="true" />
                                {task.status === "blocked" ? "Resume" : "Start"}
                              </Button>
                            )}

                            {task.status === "in_progress" && (
                              <Button
                                type="button"
                                className="h-11 w-full sm:w-auto text-sm bg-green-700 hover:bg-green-800 text-white"
                                disabled={isBusy}
                                onClick={() => void transition(task.id, "done")}
                              >
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                Mark Done
                              </Button>
                            )}

                            {(task.status === "assigned" ||
                              task.status === "accepted" ||
                              task.status === "in_progress") &&
                              blockingId !== task.id && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  className="h-11 w-full sm:w-auto text-sm border-red-200 text-red-700 hover:bg-red-50"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setBlockingId(task.id);
                                    setBlockReason("");
                                  }}
                                >
                                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                                  Mark Blocked
                                </Button>
                              )}

                            <Link
                              href={`/dashboard/tasks/${task.id}`}
                              className="inline-flex h-11 w-full sm:w-auto items-center justify-center rounded-[6px] border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
                            >
                              Details ({TASK_STATUS_LABELS[task.status]})
                            </Link>
                          </div>

                          {blockingId === task.id && (
                            <div className="space-y-2 rounded-[6px] border border-red-200 bg-red-50/50 p-3">
                              <Input
                                value={blockReason}
                                onChange={(e) => setBlockReason(e.target.value)}
                                placeholder="Reason why task is blocked..."
                                className="h-10"
                              />
                              <div className="flex gap-2">
                                <Button
                                  type="button"
                                  variant="destructive"
                                  className="h-10 flex-1"
                                  disabled={isBusy || !blockReason.trim()}
                                  onClick={() =>
                                    void transition(task.id, "blocked", blockReason.trim())
                                  }
                                >
                                  Confirm Blocked
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  className="h-10"
                                  onClick={() => setBlockingId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
