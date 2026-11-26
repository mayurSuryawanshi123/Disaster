import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";

export async function POST() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const readAt = new Date().toISOString();
  const { error } = await ctx.supabase
    .from("notifications")
    .update({ status: "read", read_at: readAt })
    .eq("user_id", ctx.userId)
    .eq("channel", "in_app")
    .eq("status", "sent");

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, read_at: readAt });
}
