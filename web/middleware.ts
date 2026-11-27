import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { jwtVerify } from "jose";
import { isPathAuthorized, UserRole } from "@/lib/rbac";
import { getMfaSecret } from "@/lib/api-url";

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const pathname = request.nextUrl.pathname;

  // Never protect public citizen portal or public APIs
  if (pathname.startsWith("/public") || pathname.startsWith("/api/public")) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://placeholder.supabase.co";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "placeholder-anon-key";

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        request.cookies.set({
          name,
          value,
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({
          name,
          value,
          ...options,
        });
      },
      remove(name: string, options: CookieOptions) {
        request.cookies.set({
          name,
          value: "",
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({
          name,
          value: "",
          ...options,
        });
      },
    },
  });

  // Verify Supabase session
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  // If user visits /verify without being logged in to Supabase, send them to /login
  if (pathname === "/verify") {
    if (authError || !user) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
    return response;
  }

  // Only protect /dashboard/* and /admin/*
  const isProtected = pathname.startsWith("/dashboard") || pathname.startsWith("/admin");
  if (!isProtected) {
    return response;
  }

  // Rule 1: No Supabase session -> /login
  if (authError || !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Rule 2: No valid mfa cookie for that same user -> /verify
  const mfaCookie = request.cookies.get("mfa")?.value;
  if (!mfaCookie) {
    return NextResponse.redirect(new URL("/verify", request.url));
  }

  const mfaSecret = getMfaSecret();
  let isMfaValid = false;
  if (mfaSecret) {
    try {
      const secretKey = new TextEncoder().encode(mfaSecret);
      const { payload } = await jwtVerify(mfaCookie, secretKey, {
        algorithms: ["HS256"],
      });

      // Check user ID match and token type
      if (payload.sub === user.id && payload.type === "mfa") {
        isMfaValid = true;
      }
    } catch {
      isMfaValid = false;
    }
  }

  if (!isMfaValid) {
    const verifyUrl = new URL("/verify", request.url);
    verifyUrl.searchParams.set("reason", "mfa_invalid");
    return NextResponse.redirect(verifyUrl);
  }

  // Rule 3: Role & active status are ALWAYS read server-side from profiles table in middleware
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_active")
    .eq("id", user.id)
    .single();

  if (profile && (profile as { is_active?: boolean | null }).is_active === false) {
    await supabase.auth.signOut();
    const suspendedUrl = new URL("/login", request.url);
    suspendedUrl.searchParams.set("error", "suspended");
    const redirectRes = NextResponse.redirect(suspendedUrl);
    redirectRes.cookies.delete("mfa");
    return redirectRes;
  }

  const userRole: UserRole = (profile?.role as UserRole) || "citizen";

  // Check RBAC route authorization
  if (!isPathAuthorized(pathname, userRole)) {
    // Role not allowed for route -> /dashboard
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/verify",
  ],
};
