import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

const uuidSchema = z.string().uuid();
const statusBodySchema = z.object({
  is_active: z.boolean(),
  reason: z.string().trim().min(3, "Reason must be at least 3 characters.").max(300),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(ctx, "users.suspend")) {
    return NextResponse.json(
      { error: "Forbidden: users.suspend permission required." },
      { status: 403 }
    );
  }
  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = statusBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid status payload." },
      { status: 400 }
    );
  }

  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return NextResponse.json(
      { error: "Backend API URL is not configured." },
      { status: 503 }
    );
  }

  const token = await signInternalServiceToken(ctx.userId);
  const res = await fetch(
    `${apiUrl}/internal/users/${encodeURIComponent(params.id)}/status`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Token": token,
      },
      body: JSON.stringify(parsed.data),
      cache: "no-store",
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { error: data.detail || "Failed to update account status." },
      { status: res.status }
    );
  }
  return NextResponse.json(data);
}
