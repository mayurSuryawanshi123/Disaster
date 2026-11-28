import { NextResponse } from "next/server";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl } from "@/lib/api-url";

export const maxDuration = 60;

export async function POST() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (
    (ctx.role !== "admin" && ctx.role !== "authority") ||
    !hasPermission(ctx, "predictions.run")
  ) {
    return NextResponse.json(
      { error: "Forbidden: admin or authority role required to sync weather." },
      { status: 403 }
    );
  }

  const {
    data: { session },
  } = await ctx.supabase.auth.getSession();

  if (!session?.access_token) {
    return NextResponse.json(
      { error: "Missing active session token." },
      { status: 401 }
    );
  }

  const fastApiUrl = getApiBaseUrl();
  if (!fastApiUrl) {
    return NextResponse.json(
      { error: "Backend API URL is not configured (NEXT_PUBLIC_API_URL)." },
      { status: 503 }
    );
  }

  try {
    const res = await fetch(`${fastApiUrl}/ingest/run-admin`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "Failed to sync live weather." },
        { status: res.status }
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to weather ingestion service." },
      { status: 503 }
    );
  }
}
