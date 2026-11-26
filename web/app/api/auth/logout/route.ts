import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function POST() {
  const cookieStore = cookies();

  // 1. Sign out of Supabase
  try {
    const supabase = createServerSupabaseClient();
    await supabase.auth.signOut();
  } catch {
    // Continue cleanup even if supabase call fails
  }

  // 2. Clear mfa httpOnly cookie
  cookieStore.set("mfa", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  return NextResponse.json({ success: true, redirect: "/login" });
}
