import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export function DataTable({
  children,
  footer,
  className,
}: {
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-[8px] border border-zinc-200 bg-white overflow-hidden",
        className
      )}
    >
      <div className="overflow-x-auto max-w-full">
        <table className="w-full text-left border-collapse text-sm">
          {children}
        </table>
      </div>
      {footer}
    </div>
  );
}

export function DataTableHead({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <thead
      className={cn(
        "sticky top-0 z-10 bg-zinc-50 border-b border-zinc-200 text-xs font-medium text-zinc-600",
        className
      )}
    >
      {children}
    </thead>
  );
}

export function DataTableRow({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <tr
      className={cn(
        "h-11 border-b border-zinc-200 last:border-b-0 hover:bg-zinc-50 transition-[background-color] duration-120 ease-out",
        className
      )}
    >
      {children}
    </tr>
  );
}

export function DataTableHeaderCell({
  children,
  numeric,
  stickyLeft,
  className,
}: {
  children: React.ReactNode;
  numeric?: boolean;
  stickyLeft?: boolean;
  className?: string;
}) {
  return (
    <th
      scope="col"
      className={cn(
        "h-10 px-3 first:pl-4 last:pr-4 font-medium whitespace-nowrap select-none",
        numeric && "text-right",
        stickyLeft && "sticky left-0 z-20 bg-zinc-50 border-r border-zinc-200 md:static md:border-r-0",
        className
      )}
    >
      {children}
    </th>
  );
}

export function DataTableCell({
  children,
  numeric,
  truncateText,
  stickyLeft,
  className,
}: {
  children: React.ReactNode;
  numeric?: boolean;
  truncateText?: string;
  stickyLeft?: boolean;
  className?: string;
}) {
  return (
    <td
      title={truncateText}
      className={cn(
        "h-11 px-3 first:pl-4 last:pr-4 text-sm text-zinc-700 align-middle",
        numeric ? "text-right tabular-nums whitespace-nowrap" : "whitespace-nowrap",
        truncateText && "max-w-[260px] truncate",
        stickyLeft && "sticky left-0 z-10 bg-white border-r border-zinc-200 md:static md:border-r-0",
        className
      )}
    >
      {children}
    </td>
  );
}

export function DataTablePagination({
  page,
  totalPages,
  totalRows,
  loading,
  onPrev,
  onNext,
}: {
  page: number;
  totalPages: number;
  totalRows?: number;
  loading?: boolean;
  onPrev: () => void;
  onNext: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-600">
      <span className="tabular-nums">
        Page {page} of {totalPages}
        {typeof totalRows === "number" ? ` · ${totalRows.toLocaleString("en-IN")} total` : ""}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={onPrev}
          disabled={page <= 1 || loading}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={onNext}
          disabled={page >= totalPages || loading}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
