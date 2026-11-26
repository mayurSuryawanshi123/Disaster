import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import {
  AlertsManagementView,
  type AlertListItem,
  type AlertTalukaOption,
} from "@/components/alerts-management-view";

export const metadata: Metadata = {
  title: "Alerts Broadcast",
};

export default async function AlertsPage() {
  const supabase = createServerSupabaseClient();

  const [{ data: talukaRows }, { data: alertRows }] = await Promise.all([
    supabase
      .from("talukas")
      .select("id, name, name_mr, districts(name, name_mr)")
      .order("name", { ascending: true }),
    supabase
      .from("alerts")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const talukas: AlertTalukaOption[] = (talukaRows || []).map((row) => {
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

  const initialAlerts: AlertListItem[] = (alertRows as AlertListItem[]) || [];

  return <AlertsManagementView talukas={talukas} initialAlerts={initialAlerts} />;
}
