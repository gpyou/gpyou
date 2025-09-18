import { NextRequest } from "next/server";
import { GATEWAY_BASE } from "@/lib/env";

export const dynamic = "force-dynamic"; // ensure no caching/static

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const target = `${GATEWAY_BASE}/v1/studio/jobs/${encodeURIComponent(id)}/events`;
    const res = await fetch(target, {
      method: "GET",
      headers: { cookie: req.headers.get("cookie") || "" },
      cache: "no-store",
    });

    if (!res.ok) {
      const text = await res.text();
      return new Response(text, { status: res.status });
    }

    // Stream body through untouched with SSE headers
    const headers = new Headers();
    headers.set("content-type", res.headers.get("content-type") || "text/event-stream");
    headers.set("cache-control", "no-cache");
    headers.set("x-accel-buffering", "no");
    return new Response(res.body, { status: 200, headers });
  } catch (e: any) {
    return new Response(`event: error\ndata: ${JSON.stringify({ error: e?.message || "unknown error" })}\n\n`, {
      status: 200,
      headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" },
    });
  }
}
