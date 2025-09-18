import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = url.searchParams.get("limit") || "8";
  const res = await fetch(`${GATEWAY_BASE}/v1/providers/payouts/summary?limit=${encodeURIComponent(limit)}` , {
    headers: { cookie: req.headers.get("cookie") || "" },
    cache: "no-store",
  });
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
}

