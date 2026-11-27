import { NextResponse } from "next/server";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";
import { alertPreviewSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(ctx, "alerts.create")) {
    return NextResponse.json(
      { error: "Forbidden: alerts.create permission required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = alertPreviewSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid preview request." },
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
    const res = await fetch(`${apiUrl}/internal/alerts/preview`, {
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
        { error: data.detail || "Failed to preview alert recipients." },
        { status: res.status }
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to alerts backend service." },
      { status: 503 }
    );
  }
}
