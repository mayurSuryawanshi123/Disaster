import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { registerSchema } from "@/lib/validation";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || "Invalid registration details.";
      return NextResponse.json({ error: firstIssue }, { status: 400 });
    }

    const { full_name, phone, taluka_id, preferred_language, email, password } =
      parsed.data;
    const supabase = createServerSupabaseClient();

    // Verify selected taluka exists
    const { data: taluka, error: talukaErr } = await supabase
      .from("talukas")
      .select("id")
      .eq("id", taluka_id)
      .maybeSingle();

    if (talukaErr || !taluka) {
      return NextResponse.json(
        { error: "Selected home taluka is invalid." },
        { status: 400 }
      );
    }

    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name,
          phone,
          taluka_id,
          preferred_language,
        },
      },
    });

    if (signUpError) {
      return NextResponse.json(
        { error: signUpError.message },
        { status: 400 }
      );
    }

    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }

    return NextResponse.json({ registered: true, phone });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to register account.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
