import { NextRequest } from "next/server";
import { GATEWAY_BASE } from "@/lib/env";

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const res = await fetch(`${GATEWAY_BASE}/v1/admin/pricing/overrides/${encodeURIComponent(id)}`, {
    method: "DELETE",
    // Forward cookies for admin auth
    headers: { cookie: req.headers.get("cookie") || "" },
  });
  const text = await res.text();
  return new Response(text, { status: res.status, headers: { "content-type": res.headers.get("content-type") || "application/json" } });
}
