import { createServerSupabaseClient } from "@/lib/supabase-server";
import { RegisterForm, type TalukaOption } from "@/components/register-form";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  const supabase = createServerSupabaseClient();

  const { data: talukaRows } = await supabase
    .from("talukas")
    .select("id, name, districts(name)")
    .order("name", { ascending: true });

  const talukas: TalukaOption[] = (talukaRows || []).map((row) => {
    const d = row.districts as unknown as { name?: string } | null;
    return {
      id: row.id,
      name: row.name,
      district_name: d?.name || "Pune Division",
    };
  });

  return <RegisterForm talukas={talukas} />;
}
