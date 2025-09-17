import { GATEWAY_BASE } from "@/lib/env";
import { RELAY_BASE } from "@/lib/env";

type MetricsOut = {
  nodesOnline: number;
  jobsToday: number; // approximated from total completed jobs (counter)
  avgLatencyMs: number; // approximated from histogram mean (if available)
  cacheHitRate: number; // not available → return 0 for now
};

function parsePromText(text: string): Record<string, number[]> {
  // Very small parser: collects numeric samples keyed by metric name (ignores labels)
  const out: Record<string, number[]> = {};
  for (const line of text.split(/\n+/)) {
    if (!line || line.startsWith("#")) continue;
    const sp = line.trim().split(/\s+/);
    if (sp.length < 2) continue;
    const name = sp[0].split("{")[0];
    const val = Number(sp[1]);
    if (!Number.isFinite(val)) continue;
    (out[name] ||= []).push(val);
  }
  return out;
}

export async function GET() {
  try {
    const [gwRes, rlRes] = await Promise.all([
      fetch(`${GATEWAY_BASE}/metrics`, { cache: "no-store" }).catch(() => null),
      fetch(`${RELAY_BASE}/metrics`, { cache: "no-store" }).catch(() => null),
    ]);

    let nodesOnline = 0;
    let jobsToday = 0;
    let avgLatencyMs = 0;

    if (rlRes && rlRes.ok) {
      const txt = await rlRes.text();
      const m = parsePromText(txt);
      // relay_registry_providers is a single gauge
      const p = m["relay_registry_providers"]?.[0];
      if (typeof p === "number") nodesOnline = Math.max(0, Math.floor(p));
    }

    if (gwRes && gwRes.ok) {
      const txt = await gwRes.text();
      const m = parsePromText(txt);
      // Sum completed jobs counters (all labels)
      const completed = (m["gpy_llm_jobs_total"] || []).reduce((a, v) => a + (Number.isFinite(v) ? v : 0), 0);
      if (Number.isFinite(completed)) jobsToday = Math.max(0, Math.floor(completed));
      // Approximate avg latency (convert seconds → ms). Histogram exposition includes *_sum and *_count
      const sum = (m["gpy_llm_job_latency_seconds_sum"] || [0]).reduce((a, v) => a + v, 0);
      const count = (m["gpy_llm_job_latency_seconds_count"] || [0]).reduce((a, v) => a + v, 0);
      if (count > 0) avgLatencyMs = Math.round((sum / count) * 1000);
    }

    const data: MetricsOut = {
      nodesOnline,
      jobsToday,
      avgLatencyMs,
      cacheHitRate: 0, // TODO: wire real cache metric when available
    };
    return Response.json(data);
  } catch (e: any) {
    return Response.json({
      nodesOnline: 0,
      jobsToday: 0,
      avgLatencyMs: 0,
      cacheHitRate: 0,
      error: e?.message || String(e),
    }, { status: 200 });
  }
}
