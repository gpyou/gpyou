import { GATEWAY_BASE } from "@/lib/env";

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const id = params.id;
    const res = await fetch(`${GATEWAY_BASE}/v1/billing/payment_methods/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { cookie: req.headers.get("cookie") || "" },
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

