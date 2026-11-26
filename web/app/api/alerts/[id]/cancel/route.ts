import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "authority" && ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: only authority or admin can cancel alerts." },
      { status: 403 }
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
    const res = await fetch(
      `${apiUrl}/internal/alerts/${encodeURIComponent(params.id)}/cancel`,
      {
        method: "POST",
        headers: {
          "X-Internal-Token": token,
        },
        cache: "no-store",
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "Failed to cancel alert." },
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
