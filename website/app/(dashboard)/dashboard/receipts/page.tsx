"use client";

import { useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Receipt = {
  id: string;
  project: string;
  model: string;
  startedAt: string;
  tokens: number;
  usdEst: number;
  status: "ok" | "errored";
};

export default function ReceiptsPage() {
  const [rows, setRows] = useState<Receipt[]>([]);
  const [q, setQ] = useState("");
  const [project, setProject] = useState<string>("all");

  useEffect(() => {
    // TODO: GET /api/receipts?project=...&q=...
    setRows([
      { id: "rcpt_001", project: "Default", model: "gpt-small-8b", startedAt: "2025-08-28T10:01Z", tokens: 1200, usdEst: 0.002, status: "ok" },
      { id: "rcpt_002", project: "Demo", model: "clip-vit-l/14", startedAt: "2025-08-28T10:06Z", tokens: 0, usdEst: 0, status: "errored" },
    ]);
  }, [project, q]);

  const filtered = useMemo(() =>
    rows.filter((r) => (project === "all" || r.project === project) && (!q || r.id.includes(q) || r.model.includes(q))),
  [rows, project, q]);

  function exportCSV() {
    // Simple CSV export (mock)
    const header = "id,project,model,startedAt,tokens,usdEst,status\n";
    const body = filtered.map(r => [r.id, r.project, r.model, r.startedAt, r.tokens, r.usdEst, r.status].join(",")).join("\n");
    const blob = new Blob([header + body], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "receipts.csv"; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", receipts: "Receipts" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Usage receipts</h1>
          <p className="mt-2 text-sm text-neutral-400">Signed records of your requests for billing and on-chain payouts.</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr,220px,160px]">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search receipt id or model…" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            <select value={project} onChange={(e) => setProject(e.target.value)} className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
              <option value="all">All projects</option>
              <option value="Default">Default</option>
              <option value="Demo">Demo</option>
            </select>
            <button onClick={exportCSV} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
              Export CSV
            </button>
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[860px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Receipt", "Project", "Model", "Started", "Tokens", "USD (est.)", "Status"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {filtered.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{r.id}</td>
                    <td className="px-4 py-3">{r.project}</td>
                    <td className="px-4 py-3">{r.model}</td>
                    <td className="px-4 py-3">{new Date(r.startedAt).toLocaleString()}</td>
                    <td className="px-4 py-3">{r.tokens.toLocaleString()}</td>
                    <td className="px-4 py-3">${r.usdEst.toFixed(3)}</td>
                    <td className="px-4 py-3">
                      <span className={[
                        "rounded-md px-2 py-0.5 text-xs",
                        r.status === "ok" ? "bg-emerald-900/40 text-emerald-300 border border-emerald-900" :
                        "bg-red-900/40 text-red-300 border border-red-900"
                      ].join(" ")}>{r.status}</span>
                    </td>
                  </tr>
                ))}
                {!filtered.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-neutral-400">No receipts.</td></tr>}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">To verify a receipt’s signature, use the CLI or SDK verify helper.</p>
        </div>
      </section>
    </main>
  );
}
