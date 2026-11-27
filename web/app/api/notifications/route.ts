import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";

export async function GET() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const nowIso = new Date().toISOString();

  const [{ data: profile }, { data: talukaRows }, { data: notifRows, error: notifErr }] =
    await Promise.all([
      ctx.supabase
        .from("profiles")
        .select("taluka_id, preferred_language")
        .eq("id", ctx.userId)
        .single(),
      ctx.supabase.from("talukas").select("id, name, name_mr"),
      ctx.supabase
        .from("notifications")
        .select(
          `
        id,
        alert_id,
        kind,
        title,
        body,
        link_href,
        channel,
        language,
        status,
        created_at,
        read_at,
        alerts (
          id,
          disaster_type,
          hazards,
          level,
          title,
          message,
          custom_note,
          taluka_ids,
          valid_until,
          status,
          source,
          is_simulated,
          created_at
        )
      `
        )
        .eq("user_id", ctx.userId)
        .eq("channel", "in_app")
        .order("created_at", { ascending: false })
        .limit(50),
    ]);

  if (notifErr) {
    return NextResponse.json({ error: notifErr.message }, { status: 500 });
  }

  const preferredLanguage =
    profile?.preferred_language === "en" ? "en" : "mr";

  const talukaLookup: Record<string, { name: string; name_mr: string | null }> = {};
  for (const t of talukaRows || []) {
    talukaLookup[t.id] = {
      name: t.name,
      name_mr: (t as { name_mr?: string | null }).name_mr ?? null,
    };
  }

  const notifications = notifRows || [];
  const unreadCount = notifications.filter(
    (n) => n.status === "sent" && !n.read_at
  ).length;

  let activeCriticalAlerts: Array<{
    id: string;
    disaster_type: string;
    hazards?: string[] | null;
    level: string;
    title: string;
    message: string;
    custom_note?: string | null;
    taluka_ids: string[];
    valid_until: string;
    is_simulated: boolean;
  }> = [];

  if (profile?.taluka_id) {
    const { data: critAlerts } = await ctx.supabase
      .from("alerts")
      .select(
        "id, disaster_type, hazards, level, title, message, custom_note, taluka_ids, valid_until, is_simulated"
      )
      .eq("status", "sent")
      .eq("level", "critical")
      .gt("valid_until", nowIso)
      .contains("taluka_ids", [profile.taluka_id])
      .order("created_at", { ascending: false })
      .limit(5);

    activeCriticalAlerts = critAlerts || [];
  }

  return NextResponse.json({
    preferred_language: preferredLanguage,
    taluka_lookup: talukaLookup,
    notifications,
    unread_count: unreadCount,
    active_critical_alerts: activeCriticalAlerts,
  });
}
