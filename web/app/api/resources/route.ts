import { NextResponse } from "next/server";
import {
  getVerifiedUserContext,
  hasPermission,
  isTalukaInCtxScope,
} from "@/lib/auth-server";
import { writeAuditLog } from "@/lib/audit";
import {
  adjustStockSchema,
  LOW_STOCK_THRESHOLD,
  RESOURCE_CATEGORIES,
  ResourceCategory,
} from "@/lib/resources";

export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (ctx.role === "citizen") {
    return NextResponse.json(
      { error: "Forbidden: relief resource inventory is restricted to responders." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const talukaId = searchParams.get("taluka_id") || "";
  const districtId = searchParams.get("district_id") || "";
  const category = searchParams.get("category") || "";
  const lowStockOnly = searchParams.get("low_stock") === "true";

  const [{ data: resourceTypes, error: typesErr }, { data: stockRows, error: stockErr }] =
    await Promise.all([
      ctx.supabase
        .from("resource_types")
        .select("*")
        .order("category", { ascending: true })
        .order("name", { ascending: true }),
      ctx.supabase
        .from("resource_stock")
        .select(
          `
          id,
          resource_type_id,
          taluka_id,
          quantity_available,
          updated_at,
          resource_types (id, name, unit, category),
          talukas (
            id,
            name,
            district_id,
            districts (id, name)
          )
        `
        )
        .order("updated_at", { ascending: false }),
    ]);

  if (typesErr) {
    return NextResponse.json({ error: typesErr.message }, { status: 500 });
  }
  if (stockErr) {
    return NextResponse.json({ error: stockErr.message }, { status: 500 });
  }

  let filteredTypes = resourceTypes || [];
  if (category && (RESOURCE_CATEGORIES as readonly string[]).includes(category)) {
    filteredTypes = filteredTypes.filter((t) => t.category === (category as ResourceCategory));
  }

  let filteredStock = stockRows || [];
  if (talukaId) {
    filteredStock = filteredStock.filter((s) => s.taluka_id === talukaId);
  }
  if (districtId) {
    filteredStock = filteredStock.filter((s) => {
      const t = s.talukas as unknown as { district_id?: string } | null;
      return t?.district_id === districtId;
    });
  }
  if (category && (RESOURCE_CATEGORIES as readonly string[]).includes(category)) {
    filteredStock = filteredStock.filter((s) => {
      const rt = s.resource_types as unknown as { category?: string } | null;
      return rt?.category === category;
    });
  }
  if (lowStockOnly) {
    filteredStock = filteredStock.filter(
      (s) => s.quantity_available < LOW_STOCK_THRESHOLD
    );
  }

  return NextResponse.json({
    resourceTypes: filteredTypes,
    stock: filteredStock,
    lowStockThreshold: LOW_STOCK_THRESHOLD,
  });
}

export async function POST(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!hasPermission(ctx, "resources.manage")) {
    return NextResponse.json(
      { error: "Forbidden: resources.manage permission required." },
      { status: 403 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = adjustStockSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Validation failed." },
      { status: 400 }
    );
  }

  const { resource_type_id, taluka_id, mode, quantity, reason } = parsed.data;

  const [{ data: resourceType }, { data: taluka }] = await Promise.all([
    ctx.supabase.from("resource_types").select("id, name, unit").eq("id", resource_type_id).single(),
    ctx.supabase.from("talukas").select("id, name, district_id").eq("id", taluka_id).single(),
  ]);

  if (!resourceType || !taluka) {
    return NextResponse.json(
      { error: "Invalid resource type or taluka." },
      { status: 400 }
    );
  }

  if (!isTalukaInCtxScope(ctx, taluka_id, taluka.district_id)) {
    return NextResponse.json(
      { error: "Forbidden: taluka is outside your assigned scope." },
      { status: 403 }
    );
  }

  const { data: existing } = await ctx.supabase
    .from("resource_stock")
    .select("*")
    .eq("resource_type_id", resource_type_id)
    .eq("taluka_id", taluka_id)
    .maybeSingle();

  const beforeQty = existing?.quantity_available ?? 0;
  let afterQty = beforeQty;

  if (mode === "add") {
    afterQty = beforeQty + quantity;
  } else if (mode === "remove") {
    afterQty = beforeQty - quantity;
    if (afterQty < 0) {
      return NextResponse.json(
        {
          error: `Cannot remove ${quantity} ${resourceType.unit}; only ${beforeQty} available in ${taluka.name}.`,
        },
        { status: 400 }
      );
    }
  } else {
    afterQty = quantity;
  }

  const { data: upserted, error: upsertErr } = await ctx.supabase
    .from("resource_stock")
    .upsert(
      {
        resource_type_id,
        taluka_id,
        quantity_available: afterQty,
      },
      { onConflict: "resource_type_id,taluka_id" }
    )
    .select(
      `
      *,
      resource_types (id, name, unit, category),
      talukas (id, name, district_id, districts (id, name))
    `
    )
    .single();

  if (upsertErr || !upserted) {
    return NextResponse.json(
      { error: upsertErr?.message || "Failed to update stock." },
      { status: 500 }
    );
  }

  await writeAuditLog({
    userId: ctx.userId,
    action: "resource_stock.adjusted",
    entity: "resource_stock",
    entityId: upserted.id,
    details: {
      resource_type_id,
      resource_name: resourceType.name,
      taluka_id,
      taluka_name: taluka.name,
      mode,
      delta_input: quantity,
      reason,
      before: { quantity_available: beforeQty },
      after: { quantity_available: afterQty },
      actor_role: ctx.role,
    },
  });

  return NextResponse.json({ stock: upserted });
}
