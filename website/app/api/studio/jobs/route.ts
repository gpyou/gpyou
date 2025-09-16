import { GATEWAY_BASE } from "@/lib/env";

export async function POST(req: Request) {
  try {
    const body = await req.text();
    const res = await fetch(`${GATEWAY_BASE}/v1/studio/jobs`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: req.headers.get("cookie") || "",
        ...(req.headers.get("idempotency-key") ? { "Idempotency-Key": req.headers.get("idempotency-key")! } : {}),
        ...(req.headers.get("authorization") ? { authorization: req.headers.get("authorization")! } : {}),
      },
      body,
      cache: "no-store",
    });
    const text = await res.text();
    return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || "unknown error" }), { status: 500 });
  }
}

