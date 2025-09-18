import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const count = url.searchParams.get("count") || "8";
  const res = await fetch(`${GATEWAY_BASE}/admin/emissions/recent?count=${encodeURIComponent(count)}`, {
    headers: { cookie: req.headers.get("cookie") || "" },
    cache: "no-store",
  });
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
}

