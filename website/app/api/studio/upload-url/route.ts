import { GATEWAY_BASE } from "@/lib/env";

export async function POST(req: Request) {
  try {
    const body = await req.text();
    const res = await fetch(`${GATEWAY_BASE}/v1/studio/upload-url`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: req.headers.get("cookie") || "",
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

