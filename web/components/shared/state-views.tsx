import * as React from "react";
import { AlertCircle, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function EmptyState({
  icon,
  message,
  action,
  className,
}: {
  icon?: React.ReactNode;
  message: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-[8px] border border-zinc-200 bg-white px-6 py-10 text-center gap-3",
        className
      )}
    >
      <div className="text-zinc-400" aria-hidden="true">
        {icon || <Inbox className="h-5 w-5" strokeWidth={1.75} />}
      </div>
      <p className="text-sm text-zinc-600 max-w-md">{message}</p>
      {action && <div>{action}</div>}
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
  className,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700",
        className
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0" strokeWidth={1.75} />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function StatCardSkeleton() {
  return (
    <div className="rounded-[8px] border border-zinc-200 bg-white p-4 sm:p-5 space-y-3">
      <div className="h-3 w-20 rounded-[6px] bg-zinc-100" />
      <div className="h-7 w-14 rounded-[6px] bg-zinc-100" />
    </div>
  );
}

export function CardSkeleton({ heightClass = "h-36" }: { heightClass?: string }) {
  return (
    <div
      className={cn(
        "w-full rounded-[8px] border border-zinc-200 bg-zinc-100",
        heightClass
      )}
    />
  );
}

export function TableSkeleton({
  rows = 6,
  cols = 6,
}: {
  rows?: number;
  cols?: number;
}) {
  return (
    <div className="rounded-[8px] border border-zinc-200 bg-white overflow-hidden">
      <div className="h-10 bg-zinc-50 border-b border-zinc-200 px-4 flex items-center gap-4">
        {Array.from({ length: cols }).map((_, idx) => (
          <div key={idx} className="h-3 flex-1 rounded-[6px] bg-zinc-200" />
        ))}
      </div>
      <div className="divide-y divide-zinc-200">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="h-11 px-4 flex items-center gap-4">
            {Array.from({ length: cols }).map((_, cIdx) => (
              <div key={cIdx} className="h-3.5 flex-1 rounded-[6px] bg-zinc-100" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
