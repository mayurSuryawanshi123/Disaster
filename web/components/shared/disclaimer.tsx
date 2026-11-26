import * as React from "react";
import { cn } from "@/lib/utils";

export function Disclaimer({
  note,
  className,
}: {
  note?: string;
  className?: string;
}) {
  return (
    <footer className={cn("pt-2 text-xs text-zinc-500 space-y-1", className)}>
      {note && <p>{note}</p>}
      <p>
        Indicative risk assessment for academic purposes. Follow official IMD,
        NDMA and district administration advisories.
      </p>
    </footer>
  );
}
