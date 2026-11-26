import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { IncidentsTable } from "@/components/incidents-table";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Incidents",
};

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: { district?: string };
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userRole: UserRole = "citizen";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile?.role) {
      userRole = profile.role as UserRole;
    }
  }

  const { data: districts } = await supabase
    .from("districts")
    .select("id, name")
    .order("name", { ascending: true });

  const districtList = districts || [];
  const requestedDistrict = (searchParams.district || "").trim().toLowerCase();
  const initialDistrictId =
    districtList.find((d) => d.name.trim().toLowerCase() === requestedDistrict)?.id || "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Incidents"
        description={
          userRole === "citizen"
            ? "Track status updates on incidents you reported"
            : "Monitor and manage reported incidents across Pune Division"
        }
        actions={
          <Link href="/dashboard/incidents/new">
            <Button variant="outline" size="sm">
              <Plus className="h-3.5 w-3.5 text-zinc-700" strokeWidth={1.75} />
              <span>Report incident</span>
            </Button>
          </Link>
        }
      />

      <IncidentsTable
        districts={districtList}
        userRole={userRole}
        initialDistrictId={initialDistrictId}
      />
    </div>
  );
}
