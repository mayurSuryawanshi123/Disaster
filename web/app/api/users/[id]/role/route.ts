import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";
import { ALL_ROLES } from "@/lib/permissions";

const uuidSchema = z.string().uuid();
const roleSchema = z.object({
  new_role: z.enum(ALL_ROLES),
  reason: z.string().trim().min(3, "Reason must be at least 3 characters.").max(300),
  confirm_text: z.string().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!hasPermission(ctx, "users.manage_roles")) {
    return NextResponse.json(
      { error: "Forbidden: users.manage_roles permission required." },
      { status: 403 }
    );
  }
  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid user ID." }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const parsed = roleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid role payload." },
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
    `${apiUrl}/internal/users/${encodeURIComponent(params.id)}/role`,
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
      { error: data.detail || "Failed to update role." },
      { status: res.status }
    );
  }
  return NextResponse.json(data);
}
