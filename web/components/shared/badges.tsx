import * as React from "react";
import { cn } from "@/lib/utils";
import {
  RISK_LEVEL_STYLES,
  STATUS_STYLES,
  type RiskLevel,
  type SeverityLevel,
  type UnifiedStatus,
} from "@/lib/risk";

const BASE_BADGE =
  "inline-flex items-center gap-1.5 rounded-[6px] border px-2 py-0.5 text-xs font-medium whitespace-nowrap";

export function RiskBadge({
  level,
  className,
}: {
  level: RiskLevel;
  className?: string;
}) {
  const meta = RISK_LEVEL_STYLES[level] || RISK_LEVEL_STYLES.low;
  return (
    <span className={cn(BASE_BADGE, meta.badgeClass, className)}>
      <span
        className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", meta.dotClass)}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

export function SeverityBadge({
  severity,
  className,
}: {
  severity: SeverityLevel;
  className?: string;
}) {
  const meta = RISK_LEVEL_STYLES[severity] || RISK_LEVEL_STYLES.low;
  return (
    <span className={cn(BASE_BADGE, meta.badgeClass, className)}>
      <span
        className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", meta.dotClass)}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

export function StatusBadge({
  status,
  className,
}: {
  status: UnifiedStatus;
  className?: string;
}) {
  const meta = STATUS_STYLES[status] || STATUS_STYLES.reported;
  return (
    <span className={cn(BASE_BADGE, meta.badgeClass, className)}>
      <span
        className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", meta.dotClass)}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

export function InfoBadge({
  label = "Info",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        BASE_BADGE,
        "border-blue-200 bg-blue-50 text-blue-700",
        className
      )}
    >
      <span
        className="h-1.5 w-1.5 rounded-full bg-blue-600 flex-shrink-0"
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}

const ROLE_BADGE_META: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  admin: {
    label: "Admin",
    badgeClass: "border-zinc-900 bg-zinc-900 text-white",
    dotClass: "bg-white",
  },
  authority: {
    label: "Authority",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-800",
    dotClass: "bg-blue-600",
  },
  officer: {
    label: "Field Officer",
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-800",
    dotClass: "bg-indigo-600",
  },
  shelter_manager: {
    label: "Shelter Manager",
    badgeClass: "border-teal-200 bg-teal-50 text-teal-800",
    dotClass: "bg-teal-600",
  },
  rescue_manager: {
    label: "Rescue Manager",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-800",
    dotClass: "bg-orange-600",
  },
  volunteer: {
    label: "Volunteer",
    badgeClass: "border-green-200 bg-green-50 text-green-800",
    dotClass: "bg-green-600",
  },
  citizen: {
    label: "Citizen",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
};

export function RoleBadge({
  role,
  className,
}: {
  role: string;
  className?: string;
}) {
  const meta = ROLE_BADGE_META[role] ?? {
    label: role.replace(/_/g, " "),
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700 capitalize",
    dotClass: "bg-zinc-400",
  };
  return (
    <span className={cn(BASE_BADGE, meta.badgeClass, className)}>
      <span
        className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", meta.dotClass)}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

const PRIORITY_BADGE_META: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  low: {
    label: "Low",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-400",
  },
  normal: {
    label: "Normal",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    dotClass: "bg-blue-600",
  },
  high: {
    label: "High",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-700",
    dotClass: "bg-orange-500",
  },
  urgent: {
    label: "Urgent",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
  },
};

export function PriorityBadge({
  priority,
  className,
}: {
  priority: string;
  className?: string;
}) {
  const meta = PRIORITY_BADGE_META[priority] ?? PRIORITY_BADGE_META.normal;
  return (
    <span className={cn(BASE_BADGE, meta.badgeClass, className)}>
      <span
        className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", meta.dotClass)}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}

const TASK_STATUS_BADGE_META: Record<
  string,
  { label: string; badgeClass: string; dotClass: string }
> = {
  open: {
    label: "Open",
    badgeClass: "border-zinc-200 bg-zinc-50 text-zinc-700",
    dotClass: "bg-zinc-500",
  },
  assigned: {
    label: "Assigned",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
    dotClass: "bg-blue-600",
  },
  accepted: {
    label: "Accepted",
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
    dotClass: "bg-indigo-600",
  },
  in_progress: {
    label: "In Progress",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    dotClass: "bg-amber-500",
  },
  blocked: {
    label: "Blocked",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
    dotClass: "bg-red-600",
  },
  done: {
    label: "Done",
    badgeClass: "border-green-200 bg-green-50 text-green-700",
    dotClass: "bg-green-600",
  },
  cancelled: {
    label: "Cancelled",
    badgeClass: "border-zinc-200 bg-zinc-100 text-zinc-500",
    dotClass: "bg-zinc-400",
  },
};

export function TaskStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  const meta = TASK_STATUS_BADGE_META[status] ?? TASK_STATUS_BADGE_META.open;
  return (
    <span className={cn(BASE_BADGE, meta.badgeClass, className)}>
      <span
        className={cn("h-1.5 w-1.5 rounded-full flex-shrink-0", meta.dotClass)}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}
