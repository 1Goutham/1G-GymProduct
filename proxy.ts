import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "ax_session";

/**
 * Optimistic gate: no session cookie → sign-in page (or 401 for /api). The API still
 * checks the token on every call; an expired one sends the person back here.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const hasSession = req.cookies.has(SESSION_COOKIE);

  if (pathname === "/login") {
    if (req.nextUrl.searchParams.has("expired")) {
      const res = NextResponse.next();
      res.cookies.delete(SESSION_COOKIE);
      return res;
    }
    return NextResponse.next();
  }
  if (hasSession) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const url = new URL("/login", req.url);
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // Terminals (/iclock, /api/biometric) authenticate themselves at the API; assets are public.
  matcher: ["/((?!_next/static|_next/image|iclock|api/biometric|icon.png|apple-icon.png|favicon.ico|brand/).*)"],
};
