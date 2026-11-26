"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

export function DashboardMainShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isMap = pathname === "/dashboard/map";

  if (isMap) {
    return (
      <main className="flex-1 min-w-0 p-0 overflow-hidden">
        {children}
      </main>
    );
  }

  return (
    <main className="flex-1 min-w-0 p-4 md:p-6 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1280px]">{children}</div>
    </main>
  );
}
