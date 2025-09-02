// app/status/incidents/page.tsx
import Link from "next/link";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Incident = {
  id: string;
  title: string;
  startedAt: string;
  resolvedAt: string;
  impact: "minor" | "major" | "maintenance";
  updates: Array<{ at: string; text: string }>;
};

const INCIDENTS: Incident[] = [
  {
    id: "2025-08-24-usw-errors",
    title: "Elevated 5xx errors in US West",
    startedAt: "2025-08-24T18:30:00Z",
    resolvedAt: "2025-08-24T19:05:00Z",
    impact: "minor",
    updates: [
      { at: "2025-08-24T18:35:00Z", text: "Identified upstream node regression; hedged routing engaged." },
      { at: "2025-08-24T18:50:00Z", text: "Mitigation in place; error rate declining." },
      { at: "2025-08-24T19:05:00Z", text: "Resolved. Monitoring for recurrences." },
    ],
  },
];

export default function StatusIncidentsPage() {
  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-12 md:py-16">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ status: "Status", incidents: "Incidents" }} />
          <h1 className="mt-4 text-3xl font-semibold tracking-tight md:text-4xl">Incidents</h1>
          <p className="mt-3 max-w-2xl text-neutral-300">
            Historical incidents and postmortems (demo data).
          </p>

          <div className="mt-6 space-y-4">
            {INCIDENTS.map((i) => (
              <article key={i.id} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-base font-medium text-neutral-200">{i.title}</h2>
                    <div className="mt-1 text-xs text-neutral-400">
                      {new Date(i.startedAt).toUTCString()} &rarr; {new Date(i.resolvedAt).toUTCString()} (UTC)
                    </div>
                  </div>
                  <span className="rounded-md bg-amber-600/20 px-2 py-0.5 text-xs text-amber-300">{i.impact === "minor" ? "Minor" : i.impact === "major" ? "Major" : "Maintenance"}</span>
                </div>
                <ol className="mt-3 space-y-2 text-sm text-neutral-300">
                  {i.updates.map((u, idx) => (
                    <li key={idx}>
                      <span className="text-neutral-500">{new Date(u.at).toUTCString()} — </span>
                      {u.text}
                    </li>
                  ))}
                </ol>
              </article>
            ))}
          </div>

          <div className="mt-6 text-sm text-neutral-300">
            <Link href="/status" className="text-cyan-300 hover:text-cyan-200">← Back to Status</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
