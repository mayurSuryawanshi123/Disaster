"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { formatDateTimeIST, formatRelativeFreshness } from "@/lib/format";

interface FreshnessIndicatorProps {
  timestamp: string | null | undefined;
  prefix?: string;
  showExactIST?: boolean;
  className?: string;
}

/**
 * Displays "Updated 4 min ago" with green (<=6h), amber (6-12h), or red (>12h/missing) dot.
 * Defers relative age computation to client mount to prevent SSR/hydration mismatches.
 */
export function FreshnessIndicator({
  timestamp,
  prefix = "Updated",
  showExactIST = false,
  className,
}: FreshnessIndicatorProps) {
  const [nowMs, setNowMs] = React.useState<number | null>(null);

  React.useEffect(() => {
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  let dotClass = "bg-zinc-400";
  let statusText = "loading";

  if (!timestamp) {
    dotClass = "bg-red-600";
    statusText = "never";
  } else if (nowMs !== null) {
    const ageHours = (nowMs - new Date(timestamp).getTime()) / (1000 * 60 * 60);
    if (Number.isNaN(ageHours) || ageHours > 12) {
      dotClass = "bg-red-600";
    } else if (ageHours > 6) {
      dotClass = "bg-amber-500";
    } else {
      dotClass = "bg-green-600";
    }
    statusText = formatRelativeFreshness(timestamp, nowMs);
  } else {
    // Deterministic SSR fallback without relative clock drift
    dotClass = "bg-green-600";
    statusText = showExactIST ? formatDateTimeIST(timestamp) : "recently";
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs text-zinc-600 tabular-nums",
        className
      )}
    >
      <span
        className={cn("h-2 w-2 rounded-full flex-shrink-0", dotClass)}
        aria-hidden="true"
      />
      <span>
        {prefix} {statusText}
        {showExactIST && timestamp && nowMs !== null
          ? ` (${formatDateTimeIST(timestamp)} IST)`
          : ""}
      </span>
    </span>
  );
}
