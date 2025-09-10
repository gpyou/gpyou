import { GATEWAY_BASE } from "@/lib/env";

export async function POST(req: Request) {
  try {
    const { packId } = await req.json();
    const res = await fetch(`${GATEWAY_BASE}/v1/billing/credits/checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: req.headers.get("cookie") || "",
      },
      body: JSON.stringify({ pack_id: packId }),
    });

    if (!res.ok) {
      const text = await res.text();
      return new Response(text, { status: res.status });
    }

    const data = await res.json();
    return Response.json({ url: data.url });
  } catch (e: any) {
    return Response.json({ error: e?.message || "unknown error" }, { status: 500 });
  }
}

