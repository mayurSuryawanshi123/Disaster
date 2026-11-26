import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { HistoryView } from "@/components/history-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "History",
};

export default async function HistoryPage({
  searchParams,
}: {
  searchParams: { taluka?: string };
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

  const [{ data: districts }, { data: talukas }] = await Promise.all([
    supabase.from("districts").select("id, name").order("name", { ascending: true }),
    supabase
      .from("talukas")
      .select("id, name, district_id")
      .order("name", { ascending: true }),
  ]);

  return (
    <HistoryView
      districts={districts || []}
      talukas={talukas || []}
      userRole={userRole}
      initialTalukaId={searchParams.taluka || ""}
    />
  );
}
