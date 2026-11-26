import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { PageHeader } from "@/components/shared/page-header";
import { SettingsForm, type SettingsTalukaOption } from "@/components/settings-form";
import type { AlertLang } from "@/lib/i18n-alerts";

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
          .select(
            "full_name, phone, role, taluka_id, preferred_language, alerts_enabled, sms_alerts_enabled"
          )
          .eq("id", user.id)
          .single()
      : Promise.resolve({ data: null }),
    supabase
      .from("talukas")
      .select("id, name, name_mr, districts(name, name_mr)")
      .order("name", { ascending: true }),
  ]);

  const talukas: SettingsTalukaOption[] = (talukaRows || []).map((row) => {
    const d = row.districts as unknown as {
      name?: string;
      name_mr?: string | null;
    } | null;
    return {
      id: row.id,
      name: row.name,
      name_mr: (row as { name_mr?: string | null }).name_mr || row.name,
      district_name: d?.name || "Pune Division",
      district_name_mr: d?.name_mr || d?.name || "पुणे विभाग",
    };
  });

  const prefLang: AlertLang =
    profile?.preferred_language === "en" ? "en" : "mr";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Manage your home taluka, language, and alert notification preferences"
      />
      <SettingsForm
        initialTalukaId={profile?.taluka_id || ""}
        initialLanguage={prefLang}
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
