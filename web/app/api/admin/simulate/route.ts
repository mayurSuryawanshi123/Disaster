import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

const simulateSchema = z.object({
  taluka_id: z.string().uuid("Please select a valid taluka."),
});

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: admin role required." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = simulateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid taluka_id." },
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
    const res = await fetch(`${apiUrl}/internal/admin/simulate`, {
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
        { error: data.detail || "Simulation failed." },
        { status: res.status }
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to simulation service." },
      { status: 503 }
    );
  }
}

export async function DELETE() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (ctx.role !== "admin") {
    return NextResponse.json(
      { error: "Forbidden: admin role required." },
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
    const res = await fetch(`${apiUrl}/internal/admin/simulate`, {
      method: "DELETE",
      headers: {
        "X-Internal-Token": token,
      },
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { error: data.detail || "Failed to clear simulation." },
        { status: res.status }
      );
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Unable to connect to simulation service." },
      { status: 503 }
    );
  }
}
