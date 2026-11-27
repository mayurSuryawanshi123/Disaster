"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error("Dashboard route error:", error);
  }, [error]);

  return (
    <Card className="border-red-200 bg-red-50/60 max-w-xl mx-auto my-8">
      <CardContent className="pt-6 space-y-3">
        <p className="text-sm font-semibold text-red-900">
          Something went wrong while rendering this view.
        </p>
        <p className="text-xs text-red-800">
          {error?.message || "Unexpected client-side error."}
        </p>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" onClick={() => reset()}>
            Try again
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => window.location.reload()}
          >
            Reload page
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
