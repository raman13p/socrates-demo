import { getToken } from "next-auth/jwt";
import { NextResponse, type NextRequest } from "next/server";
import { authSecret, guardRequest, sessionTrusted } from "./lib/auth/policy";

// Next 16 needs a plain exported function named `proxy`. Wrapping with the lazy-config
// `auth()` helper does not give one, so read the session JWT directly.
export async function proxy(req: NextRequest) {
  const token = await getToken({
    req,
    secret: authSecret(),
    secureCookie: req.nextUrl.protocol === "https:",
  });
  const redirectPath = guardRequest({
    pathname: req.nextUrl.pathname,
    search: req.nextUrl.search,
    email: typeof token?.email === "string" && sessionTrusted(token.provider) ? token.email : undefined,
  });
  if (!redirectPath) return NextResponse.next();
  return NextResponse.redirect(new URL(redirectPath, req.nextUrl.origin));
}

export const config = {
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
