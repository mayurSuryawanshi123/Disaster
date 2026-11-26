import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { RoleBadge, StatusBadge } from "@/components/shared/badges";
import {
  DataTable,
  DataTableHead,
  DataTableRow,
  DataTableHeaderCell,
  DataTableCell,
} from "@/components/shared/data-table";
import { EmptyState } from "@/components/shared/state-views";
import { formatDateTimeIST, formatInteger } from "@/lib/format";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Admin Control",
};

interface IngestionRun {
  id: string;
  started_at: string;
  finished_at: string | null;
  status: "success" | "partial" | "failed";
  talukas_ok: number;
  talukas_failed: number;
  error: string | null;
}

export default async function AdminPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role: UserRole = "admin";
  let fullName = "Administrator";

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, full_name")
      .eq("id", user.id)
      .single();

    if (profile) {
      role = profile.role as UserRole;
      fullName = profile.full_name;
    }
  }

  const { data: runs } = await supabase
    .from("ingestion_runs")
    .select("*")
    .order("started_at", { ascending: false })
    .limit(10);

  const ingestionRuns: IngestionRun[] = (runs as IngestionRun[]) || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Admin Control"
        description="System configuration, weather ingestion health, and role governance"
        actions={<RoleBadge role={role} />}
      />

      <Card>
        <CardHeader>
          <CardTitle>System Administration Console</CardTitle>
          <CardDescription>
            Strictly restricted to users with role &lsquo;admin&rsquo;
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-zinc-600">
            Signed in as <strong className="text-zinc-900 font-medium">{fullName}</strong>.
          </p>
          <div className="rounded-[8px] border border-zinc-200 bg-zinc-50 p-3.5 text-xs space-y-1">
            <span className="font-medium text-zinc-900 block">Security Note</span>
            <span className="text-zinc-600 block">
              Roles are enforced server-side via Supabase profiles and Next.js middleware.
              Citizen and volunteer accounts cannot access this route.
            </span>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900">Weather Ingestion Runs</h2>
          <p className="text-xs text-zinc-600">
            Last 10 Open-Meteo weather ingestion runs across Pune Division talukas
          </p>
        </div>

        {ingestionRuns.length === 0 ? (
          <EmptyState message="No weather ingestion runs recorded yet." />
        ) : (
          <DataTable>
            <DataTableHead>
              <tr>
                <DataTableHeaderCell>Started (IST)</DataTableHeaderCell>
                <DataTableHeaderCell>Status</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Talukas OK</DataTableHeaderCell>
                <DataTableHeaderCell numeric>Failed</DataTableHeaderCell>
                <DataTableHeaderCell>Notes</DataTableHeaderCell>
              </tr>
            </DataTableHead>
            <tbody>
              {ingestionRuns.map((run) => (
                <DataTableRow key={run.id}>
                  <DataTableCell className="text-xs text-zinc-600 tabular-nums">
                    {formatDateTimeIST(run.started_at)}
                  </DataTableCell>
                  <DataTableCell>
                    <StatusBadge status={run.status} />
                  </DataTableCell>
                  <DataTableCell numeric className="font-medium text-zinc-900">
                    {formatInteger(run.talukas_ok)}
                  </DataTableCell>
                  <DataTableCell numeric className="text-zinc-700">
                    {formatInteger(run.talukas_failed)}
                  </DataTableCell>
                  <DataTableCell
                    className="text-zinc-600 max-w-[300px]"
                    truncateText={run.error || "Completed normally"}
                  >
                    {run.error || "Completed normally"}
                  </DataTableCell>
                </DataTableRow>
              ))}
            </tbody>
          </DataTable>
        )}
      </div>
    </div>
  );
}
