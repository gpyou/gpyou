"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type LogRow = { id: string; ts: string; model: string; status: number; tokensIn: number; tokensOut: number; latencyMs: number; keyLabel?: string };

export default function ProjectLogsPage({ params }: { params: { projectId: string } }) {
  const [rows, setRows] = useState<LogRow[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    // TODO: GET /api/projects/:id/logs?q=...
    setRows([
      { id: "r1", ts: new Date().toISOString(), model: "gpt-small-8b", status: 200, tokensIn: 1200, tokensOut: 320, latencyMs: 540, keyLabel: "Server key" },
      { id: "r2", ts: new Date(Date.now() - 90000).toISOString(), model: "qwen2.5-32b", status: 429, tokensIn: 800, tokensOut: 0, latencyMs: 22, keyLabel: "Staging CI" },
    ]);
  }, [params.projectId, q]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", logs: "Logs" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Request logs</h1>
          <div className="mt-4 flex gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder='Filter (e.g., status:429 model:gpt-small-8b)' className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Export</button>
          </div>

          <div className="mt-4 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[820px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Time", "Model", "Status", "Tok in", "Tok out", "p95 (ms)", "Key"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{new Date(r.ts).toLocaleString()}</td>
                    <td className="px-4 py-3">{r.model}</td>
                    <td className="px-4 py-3">{r.status}</td>
                    <td className="px-4 py-3">{r.tokensIn}</td>
                    <td className="px-4 py-3">{r.tokensOut}</td>
                    <td className="px-4 py-3">{r.latencyMs}</td>
                    <td className="px-4 py-3">{r.keyLabel ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Exportable logs with status/tokens align with provider consoles and compliance needs. {/* ref */}
          </p>
        </div>
      </section>
    </main>
  );
}
