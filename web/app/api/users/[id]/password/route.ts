import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

const uuidSchema = z.string().uuid();
const passwordSchema = z.object({
  new_password: z
    .string()
    .trim()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password must be 128 characters or less."),
  reason: z
    .string()
    .trim()
    .min(3, "Audit reason must be at least 3 characters.")
    .max(300, "Audit reason must be 300 characters or less."),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (
    (ctx.role !== "admin" && ctx.role !== "authority") ||
    !hasPermission(ctx, "users.manage_roles")
  ) {
    return NextResponse.json(
      { error: "Forbidden: only admin or authority can change passwords." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = passwordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid password payload." },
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
    `${apiUrl}/internal/users/${encodeURIComponent(params.id)}/password`,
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
      { error: data.detail || "Failed to update password." },
      { status: res.status }
    );
  }
  return NextResponse.json(data);
}
