import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

const createStaffSchema = z.object({
  email: z.string().trim().email("Valid email address is required."),
  full_name: z.string().trim().min(2, "Full name is required.").max(120),
  phone: z.string().trim().min(10, "Valid +91 mobile number is required.").max(20),
  role: z.enum([
    "officer",
    "shelter_manager",
    "rescue_manager",
    "volunteer",
    "authority",
    "citizen",
    "admin",
  ]),
  password: z.string().optional().nullable(),
  taluka_id: z.string().uuid().optional().nullable(),
  preferred_language: z.enum(["mr", "en"]).default("mr"),
  scopes: z
    .array(
      z.object({
        district_id: z.string().uuid().optional().nullable(),
        taluka_id: z.string().uuid().optional().nullable(),
        shelter_id: z.string().uuid().optional().nullable(),
        team_id: z.string().uuid().optional().nullable(),
      })
    )
    .default([]),
  reason: z.string().trim().max(300).optional(),
  confirm_text: z.string().optional(),
});

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const canRead = hasPermission(ctx, "users.view") || ctx.role === "officer";
  if (!canRead) {
    return NextResponse.json(
      { error: "Forbidden: users.view permission required." },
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

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number(searchParams.get("page_size") || "20") || 20)
  );

  const token = await signInternalServiceToken(ctx.userId);
  const res = await fetch(`${apiUrl}/internal/users/list`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Token": token,
    },
    body: JSON.stringify({
      q: searchParams.get("q") || null,
      role: searchParams.get("role") || null,
      district_id: searchParams.get("district_id") || null,
      status: searchParams.get("status") || null,
      page,
      page_size: pageSize,
    }),
    cache: "no-store",
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return NextResponse.json(
      { error: data.detail || "Failed to fetch users." },
      { status: res.status }
    );
  }
  return NextResponse.json(data);
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "users.manage_roles")) {
    return NextResponse.json(
      { error: "Forbidden: users.manage_roles permission required to add staff." },
      { status: 403 }
    );
  }

  const rawBody = await request.json().catch(() => null);
  const parsed = createStaffSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid staff details." },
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

  const token = await signInternalServiceToken(ctx.userId);
  const res = await fetch(`${apiUrl}/internal/users/create`, {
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
      { error: data.detail || "Failed to create staff account." },
      { status: res.status }
    );
  }
  return NextResponse.json(data, { status: 201 });
}
