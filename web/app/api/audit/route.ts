import { NextResponse } from "next/server";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "audit.view")) {
    return NextResponse.json(
      { error: "Forbidden: audit.view permission required." },
      { status: 403 }
    );
  }

  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return NextResponse.json(
      { error: "Backend API URL is not configured." },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const qs = new URLSearchParams();
  if (searchParams.get("action")) qs.set("action", searchParams.get("action")!);
  if (searchParams.get("entity")) qs.set("entity", searchParams.get("entity")!);
  if (searchParams.get("limit")) qs.set("limit", searchParams.get("limit")!);

  const token = await signInternalServiceToken(ctx.userId);
  const res = await fetch(
    `${apiUrl}/internal/users/internal-audit/logs?${qs.toString()}`,
    {
      headers: { "X-Internal-Token": token },
      cache: "no-store",
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { error: data.detail || "Failed to fetch audit logs." },
      { status: res.status }
    );
  }
  return NextResponse.json(data);
}
