import { NextResponse, type NextRequest } from "next/server";

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  // Skip middleware for public routes and assets
  if (
    pathname.startsWith("/auth") ||
    pathname.startsWith("/api") ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  // Allow marketing pages to be public (app/(marketing))
  // Note: route groups don't appear in URLs, so we match by slugs.
  const marketingPrefixes = [
    "/pricing",
    "/blog",
    "/status",
    "/models",
    "/network",
    "/about",
    "/playground",
    "/contact",
    "/investors",
  ];
  const marketingStudioPrefixes = [
    "/studio/how-it-works",
    "/studio/faq",
    "/studio/examples",
    "/studio/changelog",
    "/studio/presets",
  ];
  const isMarketingPath =
    pathname === "/" ||
    marketingPrefixes.some((p) => pathname === p || pathname.startsWith(p + "/")) ||
    marketingStudioPrefixes.some((p) => pathname === p || pathname.startsWith(p + "/"));

  if (isMarketingPath) {
    return NextResponse.next();
  }

  try {
    const res = await fetch(new URL("/api/auth/me", req.url), {
      headers: { cookie: req.headers.get("cookie") ?? "" },
    });
    if (res.ok) {
      return NextResponse.next();
    }
  } catch {
    // ignore errors and redirect to login
  }

  const loginUrl = new URL("/auth/login", req.url);
  loginUrl.searchParams.set("next", pathname + search);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|auth).*)"],
};
