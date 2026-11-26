import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { PredictionsView, PredictionRow } from "@/components/predictions-view";
import { UserRole } from "@/lib/rbac";
import { fetchLatestPredictionRunAt } from "@/lib/backend-internal";

export const metadata: Metadata = {
  title: "Predictions",
};

export default async function PredictionsPage({
  searchParams,
}: {
  searchParams: { district?: string };
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userRole: UserRole = "citizen";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile?.role) {
      userRole = profile.role as UserRole;
    }
  }

  const [{ data: predictions }, { data: districts }] = await Promise.all([
    supabase
      .from("predictions_latest")
      .select("*")
      .order("risk_score", { ascending: false }),
    supabase.from("districts").select("id, name").order("name", { ascending: true }),
  ]);

  const rows: PredictionRow[] = (predictions as PredictionRow[]) || [];

  // Read last successful prediction_runs timestamp via FastAPI backend
  let lastSuccessAt: string | null = await fetchLatestPredictionRunAt();
  if (!lastSuccessAt && rows.length > 0) {
    lastSuccessAt = rows[0].created_at;
  }

  const districtList = districts || [];
  const requestedDistrict = (searchParams.district || "").trim().toLowerCase();
  const initialDistrictId =
    districtList.find((d) => d.name.trim().toLowerCase() === requestedDistrict)?.id || "";

  return (
    <PredictionsView
      rows={rows}
      districts={districtList}
      userRole={userRole}
      lastSuccessAt={lastSuccessAt}
      initialDistrictId={initialDistrictId}
    />
  );
}
