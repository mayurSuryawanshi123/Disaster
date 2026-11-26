import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { fetchDashboardOverviewData } from "@/lib/overview-server";
import { OverviewDashboard } from "@/components/overview-dashboard";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Overview",
};

export default async function DashboardPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role: UserRole = "citizen";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile?.role) {
      role = profile.role as UserRole;
    }
  }

  const overview = await fetchDashboardOverviewData(supabase, role);

  return <OverviewDashboard initialData={overview} userRole={role} />;
}
