import { NextResponse } from "next/server";
import { getApiBaseUrl } from "@/lib/api-url";

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get("authorization") || "";
    const body = (await request.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;

    const tokenFromBody =
      typeof body.access_token === "string" ? body.access_token.trim() : "";
    const effectiveAuth =
      authHeader || (tokenFromBody ? `Bearer ${tokenFromBody}` : "");

    if (!effectiveAuth) {
      return NextResponse.json(
        { detail: "Missing authentication token." },
        { status: 401 }
      );
    }

    const apiUrl = getApiBaseUrl();
    if (!apiUrl) {
      return NextResponse.json(
        { detail: "Backend API URL is not configured (NEXT_PUBLIC_API_URL)." },
        { status: 503 }
      );
    }

    let apiResponse: Response;
    try {
      apiResponse = await fetch(`${apiUrl}/otp/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: effectiveAuth,
        },
        body: JSON.stringify(body),
      });
    } catch {
      return NextResponse.json(
        {
          detail:
            "Unable to connect to OTP SMS service. Please verify the backend is running.",
        },
        { status: 503 }
      );
    }

    const data = await apiResponse
      .json()
      .catch(() => ({ detail: `OTP service returned HTTP ${apiResponse.status}.` }));
    return NextResponse.json(data, { status: apiResponse.status });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to dispatch OTP.";
    return NextResponse.json({ detail: message }, { status: 500 });
  }
}
