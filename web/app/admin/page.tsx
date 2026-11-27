import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  AdminConsoleView,
  type AdminTalukaOption,
  type IngestionRun,
} from "@/components/admin-console-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Admin Control",
};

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

  const [{ data: runs }, { data: talukaRows }, { data: districts }, { data: shelters }, { data: teams }] =
    await Promise.all([
      supabase
        .from("ingestion_runs")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(10),
      supabase
        .from("talukas")
        .select("id, name, district_id, districts(name)")
        .order("name", { ascending: true }),
      supabase.from("districts").select("id, name").order("name", { ascending: true }),
      supabase
        .from("shelters")
        .select("id, name, taluka_id")
        .eq("is_active", true)
        .order("name", { ascending: true }),
      supabase
        .from("rescue_teams")
        .select("id, name, taluka_id")
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

  const ingestionRuns: IngestionRun[] = (runs as IngestionRun[]) || [];
  const talukas: AdminTalukaOption[] = (talukaRows || []).map((row) => {
    const d = row.districts as unknown as { name?: string } | null;
    return {
      id: row.id,
      name: row.name,
      district_name: d?.name || "Pune Division",
    };
  });

  const scopeOptions = {
    districts: districts || [],
    talukas: (talukaRows || []).map((row) => ({
      id: row.id,
      name: row.name,
      district_id: row.district_id,
    })),
    shelters: shelters || [],
    teams: teams || [],
  };

  return (
    <AdminConsoleView
      role={role}
      fullName={fullName}
      ingestionRuns={ingestionRuns}
      talukas={talukas}
      scopeOptions={scopeOptions}
    />
  );
}
