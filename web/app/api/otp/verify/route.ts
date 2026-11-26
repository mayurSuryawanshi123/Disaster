import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { getApiBaseUrl } from "@/lib/api-url";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { code, access_token: bodyToken } = body;

    if (!code || typeof code !== "string" || code.trim().length !== 6) {
      return NextResponse.json(
        { error: "Please enter a valid 6-digit verification code." },
        { status: 400 }
      );
    }

    // Retrieve Supabase access token: either from body or current SSR session
    let accessToken = bodyToken;
    const cookieStore = cookies();

    if (!accessToken) {
      const supabase = createServerSupabaseClient();
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) {
        accessToken = session.access_token;
      }
    }

    if (!accessToken) {
      return NextResponse.json(
        { error: "Authentication session expired. Please log in again." },
        { status: 401 }
      );
    }

    // Call FastAPI /otp/verify
    const fastApiUrl = getApiBaseUrl();
    if (!fastApiUrl) {
      return NextResponse.json(
        { error: "Backend API URL is not configured (NEXT_PUBLIC_API_URL)." },
        { status: 503 }
      );
    }

    let apiResponse: Response;
    try {
      apiResponse = await fetch(`${fastApiUrl}/otp/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          code: code.trim(),
          access_token: accessToken,
        }),
      });
    } catch {
      return NextResponse.json(
        { error: "Unable to reach OTP verification service. Please ensure the backend is running." },
        { status: 503 }
      );
    }

    const data = await apiResponse.json();

    if (!apiResponse.ok) {
      return NextResponse.json(
        { error: data.detail || "Verification failed. Please check your code." },
        { status: apiResponse.status }
      );
    }

    const mfaToken = data.mfa_token;
    if (!mfaToken) {
      return NextResponse.json(
        { error: "Invalid response from verification service." },
        { status: 500 }
      );
    }

    // Store MFA token in an httpOnly cookie named 'mfa' (8 hours expiry)
    cookieStore.set("mfa", mfaToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 8 * 60 * 60, // 8 hours
    });

    return NextResponse.json({
      success: true,
      redirect: "/dashboard",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "An unexpected error occurred.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
