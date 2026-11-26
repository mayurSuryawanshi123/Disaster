import { createServerSupabaseClient } from "@/lib/supabase-server";
import { RegisterForm, type TalukaOption } from "@/components/register-form";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const supabase = createServerSupabaseClient();

  const { data: talukaRows } = await supabase
    .from("talukas")
    .select("id, name, name_mr, districts(name, name_mr)")
    .order("name", { ascending: true });

  const talukas: TalukaOption[] = (talukaRows || []).map((row) => {
    const d = row.districts as unknown as {
      name?: string;
      name_mr?: string | null;
    } | null;
    return {
      id: row.id,
      name: row.name,
      name_mr: (row as { name_mr?: string | null }).name_mr || row.name,
      district_name: d?.name || "Pune Division",
      district_name_mr: d?.name_mr || d?.name || "पुणे विभाग",
    };
  });

  return <RegisterForm talukas={talukas} />;
}
