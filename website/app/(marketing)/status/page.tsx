// app/status/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { REGIONS, type RegionCode } from "../models/_data";

// This page is static for now (no backend). When metrics are live,
// swap the hardcoded objects with fetches to your status API.

type ServiceStatus =
  | "operational"
  | "degraded"
  | "partial_outage"
  | "major_outage"
  | "maintenance";

type Service = { name: string; status: ServiceStatus; notes?: string };

type RegionMetrics = {
  code: RegionCode;
  uptime24h: number; // percent
  uptime7d: number; // percent
  p50ms: number;
  p95ms: number;
  incidents?: number;
};

// ---- Synthetic demo data (replace once backend lands) ----
const SERVICES: Service[] = [
  { name: "API Gateway", status: "operational" },
  { name: "Chat Completions", status: "operational" },
  { name: "Embeddings", status: "operational" },
  { name: "Webhooks", status: "operational" },
  { name: "Playground", status: "operational" },
  { name: "Dashboard", status: "degraded", notes: "Read-only analytics cache rebuilding (demo)" },
  { name: "Provider Network", status: "operational" },
];

const REGION_METRICS: RegionMetrics[] = [
  { code: "us-east", uptime24h: 99.99, uptime7d: 99.98, p50ms: 230, p95ms: 480, incidents: 0 },
  { code: "us-west", uptime24h: 99.95, uptime7d: 99.96, p50ms: 260, p95ms: 520, incidents: 1 },
  { code: "eu-west", uptime24h: 99.98, uptime7d: 99.97, p50ms: 320, p95ms: 600, incidents: 0 },
];

const INCIDENTS = [
  {
    id: "2025-08-24-usw-errors",
    startedAt: "2025-08-24T18:30:00Z",
    resolvedAt: "2025-08-24T19:05:00Z",
    title: "Elevated 5xx errors in US West",
    impact: "minor" as const,
    updates: [
      { at: "2025-08-24T18:35:00Z", text: "Identified upstream node regression; hedged routing engaged." },
      { at: "2025-08-24T18:50:00Z", text: "Mitigation in place; error rate declining." },
      { at: "2025-08-24T19:05:00Z", text: "Resolved. Monitoring for recurrences." },
    ],
  },
];

// ---- Helpers ----
function statusRank(s: ServiceStatus) {
  switch (s) {
    case "operational":
      return 0;
    case "maintenance":
      return 1;
    case "degraded":
      return 2;
    case "partial_outage":
      return 3;
    case "major_outage":
      return 4;
  }
}

function worstStatus(services: Service[]): ServiceStatus {
  return services.reduce<ServiceStatus>((worst, s) =>
    statusRank(s.status) > statusRank(worst) ? s.status : worst,
  "operational");
}

function OverallBadge({ status }: { status: ServiceStatus }) {
  const copy: Record<ServiceStatus, string> = {
    operational: "All systems operational",
    maintenance: "Scheduled maintenance",
    degraded: "Degraded performance",
    partial_outage: "Partial outage",
    major_outage: "Major outage",
  };
  const color =
    status === "operational"
      ? "bg-emerald-600/20 text-emerald-300 ring-emerald-400/30"
      : status === "maintenance"
      ? "bg-amber-600/20 text-amber-300 ring-amber-400/30"
      : status === "degraded"
      ? "bg-amber-600/20 text-amber-300 ring-amber-400/30"
      : status === "partial_outage"
      ? "bg-orange-600/20 text-orange-300 ring-orange-400/30"
      : "bg-red-600/20 text-red-300 ring-red-400/30";
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm ring-1 ${color}`}>
      <span className="inline-block h-2 w-2 rounded-full bg-current opacity-70" />
      {copy[status]}
    </span>
  );
}

function ServiceBadge({ status }: { status: ServiceStatus }) {
  const map: Record<ServiceStatus, string> = {
    operational: "text-emerald-300",
    maintenance: "text-amber-300",
    degraded: "text-amber-300",
    partial_outage: "text-orange-300",
    major_outage: "text-red-300",
  };
  const label: Record<ServiceStatus, string> = {
    operational: "Operational",
    maintenance: "Maintenance",
    degraded: "Degraded",
    partial_outage: "Partial outage",
    major_outage: "Major outage",
  };
  return <span className={`text-xs font-medium ${map[status]}`}>{label[status]}</span>;
}

function msPill(ms: number) {
  const sev = ms <= 300 ? "emerald" : ms <= 500 ? "amber" : "red";
  const cls =
    sev === "emerald"
      ? "bg-emerald-600/20 text-emerald-300"
      : sev === "amber"
      ? "bg-amber-600/20 text-amber-300"
      : "bg-red-600/20 text-red-300";
  return <span className={`rounded-md px-2 py-0.5 text-xs ${cls}`}>{ms} ms</span>;
}

function pctPill(pct: number) {
  const sev = pct >= 99.95 ? "emerald" : pct >= 99.9 ? "amber" : "red";
  const cls =
    sev === "emerald"
      ? "bg-emerald-600/20 text-emerald-300"
      : sev === "amber"
      ? "bg-amber-600/20 text-amber-300"
      : "bg-red-600/20 text-red-300";
  return <span className={`rounded-md px-2 py-0.5 text-xs ${cls}`}>{pct.toFixed(2)}%</span>;
}

export default function StatusPage() {
  // Colors are provided by <body> CSS vars from app/layout.tsx
  const updatedAt = new Date().toISOString();
  const overall = worstStatus(SERVICES);
  const incidentCount = INCIDENTS.length;

  return (
    <main className="min-h-screen bg-[var(--c-carbon)] text-neutral-100">
      {/* Breadcrumbs (styled like legal/docs) */}
      <Breadcrumbs baseHref="/" baseLabel="Home" />

      {/* Hero / Summary */}
      <section className="px-6 pt-8">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Network Status</h1>
          <p className="mt-2 text-neutral-300">
            Public status for API, Playground, and the GPYou provider network. Data below is illustrative
            until the backend is connected.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <OverallBadge status={overall} />
            <span className="text-xs text-neutral-500">Updated {new Date(updatedAt).toUTCString()}</span>
          </div>

          {/* Quick links */}
          <div className="mt-4 text-sm text-neutral-300">
            <Link className="underline underline-offset-4 hover:text-neutral-200" href="/playground">
              Try the Playground
            </Link>
            <span className="px-2 text-neutral-700">•</span>
            <Link className="underline underline-offset-4 hover:text-neutral-200" href="/docs">
              Read the API docs
            </Link>
          </div>
        </div>
      </section>

      {/* Components */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-xl font-semibold">Components</h2>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {SERVICES.map((s) => (
              <div
                key={s.name}
                className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-neutral-200">{s.name}</div>
                    {s.notes && <div className="mt-1 text-xs text-neutral-500">{s.notes}</div>}
                  </div>
                  <ServiceBadge status={s.status} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Regions */}
      <section className="px-6 py-2">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-xl font-semibold">Regional uptime & latency</h2>
          <div className="mt-3 overflow-hidden rounded-2xl border border-neutral-800">
            <table className="w-full text-sm">
              <thead className="bg-neutral-950/60 text-neutral-400">
                <tr>
                  <th className="px-4 py-3 text-left font-medium">Region</th>
                  <th className="px-4 py-3 text-left font-medium">24h Uptime</th>
                  <th className="px-4 py-3 text-left font-medium">7d Uptime</th>
                  <th className="px-4 py-3 text-left font-medium">p50</th>
                  <th className="px-4 py-3 text-left font-medium">p95</th>
                  <th className="px-4 py-3 text-left font-medium">Incidents (30d)</th>
                </tr>
              </thead>
              <tbody>
                {REGION_METRICS.map((r) => (
                  <tr key={r.code} className="border-t border-neutral-900/80">
                    <td className="px-4 py-3 text-neutral-200">{REGIONS[r.code]}</td>
                    <td className="px-4 py-3">{pctPill(r.uptime24h)}</td>
                    <td className="px-4 py-3">{pctPill(r.uptime7d)}</td>
                    <td className="px-4 py-3">{msPill(r.p50ms)}</td>
                    <td className="px-4 py-3">{msPill(r.p95ms)}</td>
                    <td className="px-4 py-3 text-neutral-300">{r.incidents ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-neutral-500">
            Latency measured as end-to-end server processing time (no client/network jitter). When live, this table will update continuously.
          </p>
        </div>
      </section>

      {/* Incidents */}
      <section className="px-6 py-8">
        <div className="mx-auto max-w-6xl">
          <div className="flex items-baseline justify-between">
            <h2 className="text-xl font-semibold">Incidents</h2>
            <span className="text-sm text-neutral-400">
              {incidentCount === 0 ? "No incidents in the last 30 days" : `${incidentCount} in the last 30 days`}
            </span>
          </div>

          {incidentCount === 0 ? (
            <div className="mt-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 text-sm text-neutral-300">
              No active or recent incidents.
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {INCIDENTS.map((i) => (
                <li key={i.id} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-neutral-200">{i.title}</div>
                      <div className="mt-1 text-xs text-neutral-400">
                        {new Date(i.startedAt).toUTCString()} → {new Date(i.resolvedAt).toUTCString()} (UTC)
                      </div>
                    </div>
                    <span className="rounded-md bg-amber-600/20 px-2 py-0.5 text-xs text-amber-300">Minor</span>
                  </div>
                  <ol className="mt-3 space-y-2 text-sm text-neutral-300">
                    {i.updates.map((u, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1 inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-600" />
                        <div>
                          <div className="text-xs text-neutral-400">{new Date(u.at).toUTCString()} (UTC)</div>
                          <div>{u.text}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Footer helper text */}
      <section className="px-6 pb-16">
        <div className="mx-auto max-w-6xl text-xs text-neutral-400">
          <p>
            <span className="font-medium">How we measure:</span> uptime is the percentage of successful requests over time.
            p50/p95 are request latencies at the 50th/95th percentile for successful calls.
          </p>
        </div>
      </section>
    </main>
  );
}
