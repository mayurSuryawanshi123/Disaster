import { z } from "zod";

export const TASK_TYPES = [
  "verification",
  "shelter_ops",
  "rescue",
  "supply_delivery",
  "medical",
  "logistics",
  "other",
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = [
  "open",
  "assigned",
  "accepted",
  "in_progress",
  "blocked",
  "done",
  "cancelled",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  verification: "Incident Verification",
  shelter_ops: "Shelter Ops",
  rescue: "Rescue",
  supply_delivery: "Supply Delivery",
  medical: "Medical Aid",
  logistics: "Logistics",
  other: "Other",
};

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  open: "Open",
  assigned: "Assigned",
  accepted: "Accepted",
  in_progress: "In Progress",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancelled",
};

export const createTaskSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters.").max(200),
  description: z.string().trim().max(1000).optional().default(""),
  type: z.enum(TASK_TYPES),
  priority: z.enum(TASK_PRIORITIES).default("normal"),
  taluka_id: z.string().uuid("Select a valid taluka."),
  incident_id: z.string().uuid().nullable().optional(),
  shelter_id: z.string().uuid().nullable().optional(),
  allocation_id: z.string().uuid().nullable().optional(),
  assigned_to: z.string().uuid().nullable().optional(),
  assigned_team: z.string().uuid().nullable().optional(),
  due_at: z.string().nullable().optional(),
});

export const taskActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("transition"),
    status: z.enum(["accepted", "in_progress", "blocked", "done", "cancelled"]),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    action: z.literal("assign"),
    assigned_to: z.string().uuid().nullable().optional(),
    assigned_team: z.string().uuid().nullable().optional(),
    note: z.string().trim().max(500).optional().default(""),
  }),
  z.object({
    action: z.literal("comment"),
    note: z.string().trim().min(1, "Comment cannot be empty.").max(1000),
  }),
]);

export function isTaskOverdue(
  dueAt: string | null | undefined,
  status: TaskStatus
): boolean {
  if (!dueAt) return false;
  if (status === "done" || status === "cancelled") return false;
  return Date.parse(dueAt) < Date.now();
}
