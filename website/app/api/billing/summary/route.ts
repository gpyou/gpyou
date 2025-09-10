import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  try {
    const res = await fetch(`${GATEWAY_BASE}/v1/billing/balance`, {
      headers: {
        cookie: req.headers.get("cookie") || "",
      },
      cache: "no-store",
    });

    if (!res.ok) {
      const text = await res.text();
      return new Response(text, { status: res.status });
    }

    const data = await res.json();
    return Response.json({ creditsUSD: data.balance_usd, credits: data.balance_credits });
  } catch (e: any) {
    return Response.json({ error: e?.message || "unknown error" }, { status: 500 });
  }
}
