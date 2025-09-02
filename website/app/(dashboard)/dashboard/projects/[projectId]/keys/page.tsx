"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type KeyRow = { id: string; label: string; createdAt: string; lastUsed?: string; scope: "all" | "restricted" | "read"; ipAllow?: string };

export default function ProjectKeysPage({ params }: { params: { projectId: string } }) {
  const [rows, setRows] = useState<KeyRow[]>([]);
  const [label, setLabel] = useState("");
  const [scope, setScope] = useState<KeyRow["scope"]>("restricted");
  const [ipAllow, setIpAllow] = useState("");

  useEffect(() => {
    // TODO: GET /api/projects/:id/keys
    setRows([
      { id: "k1", label: "Server key", createdAt: "2025-08-01", lastUsed: "2025-08-28T09:10:00Z", scope: "all", ipAllow: "203.0.113.0/24" },
      { id: "k2", label: "Staging CI", createdAt: "2025-08-15", scope: "restricted" },
    ]);
  }, [params.projectId]);

  function createKey() {
    // TODO: POST /api/projects/:id/keys
    alert("Key created (mock)");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", keys: "API keys" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">API keys</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Create scoped keys and IP allowlists. (OpenAI and others emphasize project-scoped keys & permissions.) {/* ref */}
          </p>

          {/* Create key */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <div className="text-sm text-neutral-300">Label</div>
                <input value={label} onChange={(e) => setLabel(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <div className="text-sm text-neutral-300">Scope</div>
                <select value={scope} onChange={(e) => setScope(e.target.value as any)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                  <option value="all">All</option>
                  <option value="restricted">Restricted</option>
                  <option value="read">Read only</option>
                </select>
              </div>
              <div>
                <div className="text-sm text-neutral-300">IP allowlist (optional)</div>
                <input value={ipAllow} onChange={(e) => setIpAllow(e.target.value)} placeholder="203.0.113.0/24" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </div>
            </div>
            <button onClick={createKey} className="mt-4 rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Create key</button>
          </div>

          {/* Keys table */}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Label", "Scope", "IP allow", "Created", "Last used", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{r.label}</td>
                    <td className="px-4 py-3"><span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs">{r.scope}</span></td>
                    <td className="px-4 py-3">{r.ipAllow ?? "—"}</td>
                    <td className="px-4 py-3">{new Date(r.createdAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3">{r.lastUsed ? new Date(r.lastUsed).toLocaleString() : "—"}</td>
                    <td className="px-4 py-3 text-right">
                      <button className="text-sm text-red-300 hover:text-red-200">Revoke</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Tip: rotate keys regularly; avoid sharing user-based keys for teams (use project keys). {/* ref */}
          </p>
        </div>
      </section>
    </main>
  );
}
