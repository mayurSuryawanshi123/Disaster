import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  ResourcesView,
  ResourceStockRow,
  ResourceTypeRow,
} from "@/components/resources-view";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Resources",
};

export default async function ResourcesPage() {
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

  if (userRole === "citizen") {
    redirect("/dashboard");
  }

  const [{ data: resourceTypes }, { data: stock }, { data: talukas }, { data: districts }] =
    await Promise.all([
      supabase
        .from("resource_types")
        .select("*")
        .order("category", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("resource_stock")
        .select(
          `
          id,
          resource_type_id,
          taluka_id,
          quantity_available,
          updated_at,
          resource_types (id, name, unit, category),
          talukas (
            id,
            name,
            district_id,
            districts (id, name)
          )
        `
        )
        .order("updated_at", { ascending: false }),
      supabase
        .from("talukas")
        .select("id, name, district_id")
        .order("name", { ascending: true }),
      supabase.from("districts").select("id, name").order("name", { ascending: true }),
    ]);

  return (
    <ResourcesView
      initialTypes={(resourceTypes as unknown as ResourceTypeRow[]) || []}
      initialStock={(stock as unknown as ResourceStockRow[]) || []}
      talukas={talukas || []}
      districts={districts || []}
      userRole={userRole}
    />
  );
}
