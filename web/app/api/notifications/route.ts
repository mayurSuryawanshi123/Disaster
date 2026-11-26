import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";

export async function GET() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const nowIso = new Date().toISOString();

  const [{ data: profile }, { data: notifRows, error: notifErr }] = await Promise.all([
    ctx.supabase
      .from("profiles")
      .select("taluka_id")
      .eq("id", ctx.userId)
      .single(),
    ctx.supabase
      .from("notifications")
      .select(
        `
        id,
        alert_id,
        channel,
        status,
        created_at,
        read_at,
        alerts (
          id,
          disaster_type,
          level,
          title,
          message,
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

  const notifications = notifRows || [];
  const unreadCount = notifications.filter((n) => n.status === "sent" && !n.read_at).length;

  let activeCriticalAlerts: Array<{
    id: string;
    disaster_type: string;
    level: string;
    title: string;
    message: string;
    valid_until: string;
    is_simulated: boolean;
  }> = [];

  if (profile?.taluka_id) {
    const { data: critAlerts } = await ctx.supabase
      .from("alerts")
      .select("id, disaster_type, level, title, message, valid_until, is_simulated")
      .eq("status", "sent")
      .eq("level", "critical")
      .gt("valid_until", nowIso)
      .contains("taluka_ids", [profile.taluka_id])
      .order("created_at", { ascending: false })
      .limit(5);

    activeCriticalAlerts = critAlerts || [];
  }

  return NextResponse.json({
    notifications,
    unread_count: unreadCount,
    active_critical_alerts: activeCriticalAlerts,
  });
}
