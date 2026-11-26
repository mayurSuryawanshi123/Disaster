import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";
import { manualAlertSchema } from "@/lib/validation";

export async function GET() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "authority" && ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: authority or admin role required." },
      { status: 403 }
    );
  }

  const { data: alerts, error } = await ctx.supabase
    .from("alerts")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ alerts: alerts || [] });
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "authority" && ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: only authority or admin can broadcast alerts." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = manualAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid alert payload." },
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
    const res = await fetch(`${apiUrl}/internal/alerts/create`, {
      method: "POST",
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
        { error: data.detail || "Failed to send alert." },
        { status: res.status }
      );
    }
    return NextResponse.json(data, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to alerts backend service." },
      { status: 503 }
    );
  }
}
