import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";

export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const readAt = new Date().toISOString();
  const { data, error } = await ctx.supabase
    .from("notifications")
    .update({ status: "read", read_at: readAt })
    .eq("id", params.id)
    .eq("user_id", ctx.userId)
    .eq("channel", "in_app")
    .select("id, status, read_at")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Notification not found." }, { status: 404 });
  }

  return NextResponse.json({ notification: data });
}
