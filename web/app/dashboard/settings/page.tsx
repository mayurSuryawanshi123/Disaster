import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { PageHeader } from "@/components/shared/page-header";
import { SettingsForm, type SettingsTalukaOption } from "@/components/settings-form";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const [{ data: profile }, { data: talukaRows }] = await Promise.all([
    user
      ? supabase
          .from("profiles")
          .select("full_name, phone, role, taluka_id, alerts_enabled, sms_alerts_enabled")
          .eq("id", user.id)
          .single()
      : Promise.resolve({ data: null }),
    supabase
      .from("talukas")
      .select("id, name, districts(name)")
      .order("name", { ascending: true }),
  ]);

  const talukas: SettingsTalukaOption[] = (talukaRows || []).map((row) => {
    const d = row.districts as unknown as { name?: string } | null;
    return {
      id: row.id,
      name: row.name,
      district_name: d?.name || "Pune Division",
    };
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your home taluka and alert notification preferences"
      />
      <SettingsForm
        initialTalukaId={profile?.taluka_id || ""}
        initialAlertsEnabled={profile?.alerts_enabled ?? true}
        initialSmsAlertsEnabled={profile?.sms_alerts_enabled ?? true}
        fullName={profile?.full_name || "User"}
        email={user?.email || ""}
        phone={profile?.phone || ""}
        role={profile?.role || "citizen"}
        talukas={talukas}
      />
    </div>
  );
}
