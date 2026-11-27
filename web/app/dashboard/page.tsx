import type { Metadata } from "next";
import { fetchDashboardOverviewData } from "@/lib/overview-server";
import { getVerifiedUserContext, isTalukaInCtxScope } from "@/lib/auth-server";
import { OverviewDashboard } from "@/components/overview-dashboard";
import {
  OfficerQueuePanel,
  type OfficerQueueIncident,
} from "@/components/officer-queue-panel";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Overview",
};

export default async function DashboardPage() {
  const ctx = await getVerifiedUserContext();
  const role: UserRole = ctx?.role || "citizen";
  const supabase = ctx?.supabase;

  if (!supabase) {
    return null;
  }

  const overview = await fetchDashboardOverviewData(supabase, role);

  let officerQueue: OfficerQueueIncident[] = [];
  if (role === "officer" && ctx) {
    const { data: reported } = await supabase
      .from("incidents")
      .select("id, title, type, severity, status, taluka_id, is_guest, created_at, talukas(name, district_id)")
      .eq("status", "reported")
      .order("created_at", { ascending: true })
      .limit(30);

    officerQueue = ((reported as unknown as Array<
      OfficerQueueIncident & { talukas: { name: string; district_id?: string } | null }
    >) || []).filter((i) =>
      isTalukaInCtxScope(ctx, i.taluka_id, i.talukas?.district_id)
    );
  }

  return (
    <div className="space-y-6">
      {role === "officer" && <OfficerQueuePanel initialQueue={officerQueue} />}
      <OverviewDashboard initialData={overview} userRole={role} />
    </div>
  );
}
