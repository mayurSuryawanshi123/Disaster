import { NextResponse } from "next/server";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { fetchDashboardOverviewData } from "@/lib/overview-server";

export async function GET() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const overview = await fetchDashboardOverviewData(ctx.supabase, ctx.role);
    return NextResponse.json(overview);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to load overview.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
