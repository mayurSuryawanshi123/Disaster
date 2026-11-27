import { NextResponse } from "next/server";
import { z } from "zod";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { adjustOccupancySchema } from "@/lib/resources";

const uuidSchema = z.string().uuid();

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "shelters.update_occupancy")) {
    return NextResponse.json(
      { error: "Forbidden: shelters.update_occupancy permission required." },
      { status: 403 }
    );
  }

  if (!uuidSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid shelter ID." }, { status: 400 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adjustOccupancySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid occupancy delta." },
      { status: 400 }
    );
  }

  const { delta, note } = parsed.data;

  const { data, error } = await ctx.supabase.rpc("adjust_shelter_occupancy", {
    p_shelter_id: params.id,
    p_delta: delta,
    p_note: note || null,
    p_allocation_id: null,
  });

  if (error) {
    const status = error.message.toLowerCase().includes("forbidden") ? 403 : 400;
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json({ shelter: data });
}
