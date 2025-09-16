import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const qs = u.search;
    const res = await fetch(`${GATEWAY_BASE}/v1/studio/download-url${qs}`, {
      method: "GET",
      headers: { cookie: req.headers.get("cookie") || "" },
      cache: "no-store",
    });
    const text = await res.text();
    return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || "unknown error" }), { status: 500 });
  }
}

