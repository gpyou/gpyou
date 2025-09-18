import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const epoch = url.searchParams.get("epoch") || "";
  const res = await fetch(`${GATEWAY_BASE}/v1/providers/payouts/proof?epoch=${encodeURIComponent(epoch)}` , {
    headers: { cookie: req.headers.get("cookie") || "" },
    cache: "no-store",
  });
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
}

