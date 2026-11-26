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

export function RoleBadge({
  role,
  className,
}: {
  role: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        BASE_BADGE,
        "border-zinc-200 bg-zinc-50 text-zinc-700 capitalize",
        className
      )}
    >
      <span
        className="h-1.5 w-1.5 rounded-full bg-zinc-400 flex-shrink-0"
        aria-hidden="true"
      />
      <span>{role}</span>
    </span>
  );
}
