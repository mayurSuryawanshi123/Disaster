import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

const uuidSchema = z.string().uuid();
const scopeEntrySchema = z.object({
  district_id: z.string().uuid().nullable().optional(),
  taluka_id: z.string().uuid().nullable().optional(),
  shelter_id: z.string().uuid().nullable().optional(),
  team_id: z.string().uuid().nullable().optional(),
});
const scopesBodySchema = z.object({
  scopes: z.array(scopeEntrySchema).max(50),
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
  const parsed = scopesBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid scope payload." },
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
    `${apiUrl}/internal/users/${encodeURIComponent(params.id)}/scopes`,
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
      { error: data.detail || "Failed to update scopes." },
      { status: res.status }
    );
  }
  return NextResponse.json(data);
}
