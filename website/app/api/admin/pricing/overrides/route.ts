import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  const res = await fetch(`${GATEWAY_BASE}/admin/pricing/overrides`, {
    headers: { cookie: req.headers.get("cookie") || "" },
    cache: "no-store",
  });
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
}

export async function POST(req: Request) {
  const body = await req.text();
  const res = await fetch(`${GATEWAY_BASE}/admin/pricing/overrides`, {
    method: "POST",
    headers: { cookie: req.headers.get("cookie") || "", "content-type": "application/json" },
    body,
  });
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
}

