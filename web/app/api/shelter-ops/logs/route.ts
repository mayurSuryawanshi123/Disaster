import { NextResponse } from "next/server";
import { getVerifiedUserContext, hasPermission, isShelterInCtxScope } from "@/lib/auth-server";
import { getApiBaseUrl, signInternalServiceToken } from "@/lib/api-url";

/**
 * Returns recent occupancy adjustment entries (time, delta, actor name, note)
 * from `audit_logs` (`action = 'shelter.occupancy_adjusted'`) for shelters in caller's scope.
 */
export async function GET(request: Request) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (
    !hasPermission(ctx, "shelters.update_occupancy") &&
    !hasPermission(ctx, "shelters.manage")
  ) {
    return NextResponse.json(
      { error: "Forbidden: shelters.update_occupancy permission required." },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const shelterId = searchParams.get("shelter_id") || "";

  const { data: shelters } = await ctx.supabase
    .from("shelters")
    .select("id, name, taluka_id, talukas(district_id)")
    .eq("is_active", true);

  const scopedShelters = (shelters || []).filter((s) => {
    const d = (s.talukas as unknown as { district_id?: string } | null)?.district_id;
    return isShelterInCtxScope(ctx, s.id, s.taluka_id, d);
  });
  const allowedIds = new Set(scopedShelters.map((s) => s.id));
  const shelterNames = new Map(scopedShelters.map((s) => [s.id, s.name]));

  if (shelterId && !allowedIds.has(shelterId)) {
    return NextResponse.json(
      { error: "Forbidden: shelter is outside your assigned scope." },
      { status: 403 }
    );
  }

  // Fetch via FastAPI internal audit/shelter-logs or fallback to direct audit_logs query for admin
  if (ctx.role === "admin") {
    let q = ctx.supabase
      .from("audit_logs")
      .select("id, user_id, entity_id, details, created_at")
      .eq("action", "shelter.occupancy_adjusted")
      .order("created_at", { ascending: false })
      .limit(30);
    if (shelterId) q = q.eq("entity_id", shelterId);
    const { data } = await q;

    const actorIds = Array.from(
      new Set((data || []).map((r) => r.user_id).filter((v): v is string => Boolean(v)))
    );
    const names: Record<string, string> = {};
    if (actorIds.length > 0) {
      const { data: profs } = await ctx.supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", actorIds);
      for (const p of profs || []) names[p.id] = p.full_name || "Staff";
    }

    return NextResponse.json({
      logs: (data || []).map((r) => ({
        id: r.id,
        shelter_id: r.entity_id,
        shelter_name: shelterNames.get(r.entity_id) || "Shelter",
        actor_name: r.user_id ? names[r.user_id] || "Staff" : "System",
        delta: (r.details as Record<string, unknown> | null)?.delta ?? 0,
        note: (r.details as Record<string, unknown> | null)?.note ?? null,
        created_at: r.created_at,
      })),
    });
  }

  const apiUrl = getApiBaseUrl();
  if (!apiUrl) {
    return NextResponse.json({ logs: [] });
  }

  const token = await signInternalServiceToken(ctx.userId);
  const res = await fetch(
    `${apiUrl}/internal/users/internal-audit/shelter-occupancy?${new URLSearchParams({
      shelter_ids: (shelterId ? [shelterId] : Array.from(allowedIds)).join(","),
    }).toString()}`,
    { headers: { "X-Internal-Token": token }, cache: "no-store" }
  ).catch(() => null);

  if (!res || !res.ok) {
    return NextResponse.json({ logs: [] });
  }
  return NextResponse.json(await res.json());
}
