import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  SESSION_COOKIE_NAME,
  USER_SESSION_COOKIE_NAME,
} from "@/lib/auth";
import {
  normalizeRole,
  isPathAllowed,
  getDefaultRedirectForRole,
} from "@/lib/permissions";

export function middleware(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const sessionTokenQuery =
    searchParams.get("sessionToken") ||
    searchParams.get("token") ||
    searchParams.get("session_token") ||
    searchParams.get("session-token");

  // Capture SSO query token in cookie without stripping query so client AuthComp can sync localStorage & validate.
  if (sessionTokenQuery) {
    const response = NextResponse.next();
    response.cookies.set(SESSION_COOKIE_NAME, sessionTokenQuery, {
      httpOnly: false,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
    return response;
  }

  if (
    pathname.startsWith("/login") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  const userSessionCookie = request.cookies.get(USER_SESSION_COOKIE_NAME)?.value;
  if (userSessionCookie) {
    try {
      const parsed = JSON.parse(decodeURIComponent(userSessionCookie));
      const role = normalizeRole(parsed?.role);

      if (!isPathAllowed(role, pathname)) {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = getDefaultRedirectForRole(role);
        return NextResponse.redirect(redirectUrl);
      }
    } catch {
      // Ignore malformed JSON cookies
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};

