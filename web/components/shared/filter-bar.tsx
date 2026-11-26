"use client";

import * as React from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export const FILTER_SELECT_CLASS =
  "h-10 sm:h-9 rounded-[8px] border border-zinc-200 bg-white px-3 text-sm text-zinc-900 transition-[color,background-color,border-color] duration-120 ease-out focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:cursor-not-allowed disabled:opacity-50";

interface FilterBarProps {
  children: React.ReactNode;
  activeCount?: number;
  onClear?: () => void;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export function FilterBar({
  children,
  activeCount = 0,
  onClear,
  meta,
  actions,
  className,
}: FilterBarProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  return (
    <div
      className={cn(
        "rounded-[8px] border border-zinc-200 bg-white p-3 sm:p-4",
        className
      )}
    >
      {/* Mobile Filter Trigger Bar */}
      <div className="flex md:hidden items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setMobileOpen((o) => !o)}
          aria-expanded={mobileOpen}
          className="h-10 px-3 text-sm"
        >
          <SlidersHorizontal className="h-4 w-4 text-zinc-600" strokeWidth={1.75} />
          <span>Filters</span>
          {activeCount > 0 && (
            <span className="ml-1 inline-flex items-center justify-center rounded-[6px] bg-zinc-900 px-1.5 py-0.5 text-xs font-medium text-white tabular-nums">
              {activeCount}
            </span>
          )}
        </Button>

        <div className="flex items-center gap-2 min-w-0">
          {meta && <div className="text-xs text-zinc-600 truncate">{meta}</div>}
          {actions}
        </div>
      </div>

      {/* Filter Controls (always visible on md+, collapsible popover panel on mobile) */}
      <div
        className={cn(
          mobileOpen ? "mt-3 pt-3 border-t border-zinc-200 flex flex-col gap-3" : "hidden",
          "md:flex md:flex-row md:flex-wrap md:items-center md:gap-3 md:mt-0 md:pt-0 md:border-t-0"
        )}
      >
        {children}

        {activeCount > 0 && onClear && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClear}
            className="text-xs text-zinc-600 hover:text-zinc-900 self-start md:self-auto"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Clear</span>
          </Button>
        )}

        {(meta || actions) && (
          <div className="hidden md:flex items-center gap-3 ml-auto">
            {meta && <span className="text-xs text-zinc-600 tabular-nums">{meta}</span>}
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
