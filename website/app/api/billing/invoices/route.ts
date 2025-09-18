import { GATEWAY_BASE } from "@/lib/env";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const limit = url.searchParams.get("limit") || "20";
    const starting_after = url.searchParams.get("starting_after");
    const qs = new URLSearchParams({ limit });
    if (starting_after) qs.set("starting_after", starting_after);

    const res = await fetch(`${GATEWAY_BASE}/v1/billing/invoices?${qs.toString()}` , {
      headers: { cookie: req.headers.get("cookie") || "" },
      cache: "no-store",
    });
    if (!res.ok) {
      const text = await res.text();
      return new Response(text, { status: res.status });
    }
    const data = await res.json();
    return Response.json(data);
  } catch (e: any) {
    return Response.json({ error: e?.message || "unknown error" }, { status: 500 });
  }
}

