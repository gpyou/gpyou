import { NextResponse, type NextRequest } from "next/server";

export async function middleware(req: NextRequest) {
  const { pathname, search, origin } = req.nextUrl;

  // Skip middleware for public routes and assets
  if (
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico"
  ) {
    return NextResponse.next();
  }

  // Harden API routes: same-origin CORS and CSRF block for mutations
  if (pathname.startsWith("/api")) {
    const method = req.method.toUpperCase();
    const requestOrigin = req.headers.get("origin") || "";
    const referer = req.headers.get("referer") || "";
    const sameOrigin = requestOrigin === origin || referer.startsWith(origin + "/");

    if (method === "OPTIONS") {
      if (!sameOrigin) return new NextResponse("CORS preflight blocked", { status: 403 });
      const res = new NextResponse(null, { status: 204 });
      res.headers.set("Access-Control-Allow-Origin", origin);
      res.headers.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
      res.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization, Idempotency-Key, X-CSRF-Token");
      res.headers.set("Access-Control-Allow-Credentials", "true");
      res.headers.set("Vary", "Origin");
      return res;
    }
    if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && !sameOrigin) {
      return NextResponse.json({ error: "CSRF blocked" }, { status: 403 });
    }
    return NextResponse.next();
  }

  // Allow marketing pages to be public (app/(marketing)) and Docs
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
    "/docs",
    "/legal",
    "/token",
    "/benchmarks",
    // Public: auth flows and provider marketing pages
    "/auth",
    "/providers",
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

  // Dev-only: open admin pages without requiring website sign-in
  const isDev = process.env.NODE_ENV !== "production";
  // In development, make admin pages open by default. Keep the env var for explicit control too.
  const openAdmin = isDev || String(process.env.NEXT_PUBLIC_ENABLE_DEV_ADMIN || "") === "1";
  if (openAdmin && (pathname === "/admin" || pathname.startsWith("/admin/"))) {
    return NextResponse.next();
  }

  // Dev-only: open provider console without sign-in
  if (isDev && (pathname === "/provider" || pathname.startsWith("/provider/"))) {
    return NextResponse.next();
  }

  // Dev-only: open chat tooling without sign-in to streamline local testing
  if (isDev && (pathname === "/chat" || pathname.startsWith("/chat/"))) {
    return NextResponse.next();
  }

  // Dev helper: if a local dev cookie is present, allow access to protected pages.
  // This pairs with the dev-login page which sets `dev_ok=1` on the website origin.
  if (isDev) {
    const devOk = req.cookies.get("dev_ok")?.value === "1";
    if (devOk) return NextResponse.next();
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
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
