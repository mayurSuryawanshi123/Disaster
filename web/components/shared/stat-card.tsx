import * as React from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { RISK_LEVEL_STYLES, type RiskLevel } from "@/lib/risk";

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  dotLevel?: RiskLevel;
  href?: string;
  rightSlot?: React.ReactNode;
  className?: string;
}

export function StatCard({
  label,
  value,
  hint,
  dotLevel,
  href,
  rightSlot,
  className,
}: StatCardProps) {
  const content = (
    <div
      className={cn(
        "rounded-[8px] border border-zinc-200 bg-white p-4 sm:p-5 transition-[color,background-color,border-color] duration-120 ease-out",
        href && "hover:border-zinc-400 hover:bg-zinc-50/50",
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-xs font-medium text-zinc-600">
          {dotLevel && (
            <span
              className={cn(
                "h-2 w-2 rounded-full flex-shrink-0",
                RISK_LEVEL_STYLES[dotLevel].dotClass
              )}
              aria-hidden="true"
            />
          )}
          <span>{label}</span>
        </span>
        {rightSlot}
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="text-[28px] leading-8 font-semibold tracking-tight text-zinc-900 tabular-nums">
          {value}
        </span>
      </div>
      {hint && <p className="mt-1 text-xs text-zinc-500">{hint}</p>}
    </div>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block rounded-[8px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
      >
        {content}
      </Link>
    );
  }

  return content;
}
