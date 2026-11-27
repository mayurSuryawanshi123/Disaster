import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { getMfaSecret } from "@/lib/api-url";

export default async function Home() {
  try {
    const supabase = createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const mfaCookie = cookies().get("mfa")?.value;
      const secret = getMfaSecret();
      if (mfaCookie && secret) {
        const { payload } = await jwtVerify(
          mfaCookie,
          new TextEncoder().encode(secret),
          { algorithms: ["HS256"] }
        );
        if (payload.sub === user.id && payload.type === "mfa") {
          redirect("/dashboard");
        }
      }
      redirect("/verify");
    }
  } catch (err: unknown) {
    // Re-throw Next.js redirect sentinel errors
    if (
      err &&
      typeof err === "object" &&
      "digest" in err &&
      String((err as { digest?: string }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw err;
    }
  }

  redirect("/public");
}
