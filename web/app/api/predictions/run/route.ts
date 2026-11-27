import { NextResponse } from "next/server";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl } from "@/lib/api-url";

export async function POST() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "predictions.run")) {
    return NextResponse.json(
      { error: "Forbidden: predictions.run permission required." },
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
    const res = await fetch(`${fastApiUrl}/predict/run-admin`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "Failed to run predictions." },
        { status: res.status }
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to prediction service. Verify FastAPI is running." },
      { status: 503 }
    );
  }
}
