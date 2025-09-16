import { GATEWAY_BASE } from "@/lib/env";

export const revalidate = 60;

export async function GET() {
  const res = await fetch(`${GATEWAY_BASE}/v1/pricing`, { cache: "force-cache" });
  const text = await res.text();
  return new Response(text, {
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=60, stale-while-revalidate=60",
    },
  });
}

