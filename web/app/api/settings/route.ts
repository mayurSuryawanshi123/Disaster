import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";
import { settingsSchema } from "@/lib/validation";

export async function GET() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { data: profile, error } = await ctx.supabase
    .from("profiles")
    .select(
      "id, full_name, phone, role, taluka_id, preferred_language, alerts_enabled, sms_alerts_enabled"
    )
    .eq("id", ctx.userId)
    .single();

  if (error || !profile) {
    return NextResponse.json(
      { error: error?.message || "Profile not found." },
      { status: 404 }
    );
  }

  return NextResponse.json({ profile });
}

export async function PATCH(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid settings payload." },
      { status: 400 }
    );
  }

  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return NextResponse.json(
      { error: "Backend API URL is not configured (NEXT_PUBLIC_API_URL)." },
      { status: 503 }
    );
  }

  try {
    const token = await signInternalServiceToken(ctx.userId);
    const res = await fetch(`${apiUrl}/internal/profiles/settings`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Token": token,
      },
      body: JSON.stringify(parsed.data),
      cache: "no-store",
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "Failed to update settings." },
        { status: res.status }
      );
    }

    return NextResponse.json({ profile: data.profile });
  } catch {
    return NextResponse.json(
      { error: "Unable to reach backend service." },
      { status: 503 }
    );
  }
}
