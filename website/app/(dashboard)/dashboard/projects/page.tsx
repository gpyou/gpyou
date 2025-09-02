"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type ProjectRow = {
  id: string;
  name: string;
  env: "production" | "staging" | "dev";
  monthlyUSD: number;
  tokens30d: number;
  keys: number;
};

export default function ProjectsPage() {
  const [rows, setRows] = useState<ProjectRow[]>([]);

  useEffect(() => {
    // TODO: GET /api/projects
    setRows([
      { id: "p1", name: "My App", env: "production", monthlyUSD: 73.12, tokens30d: 8_400_000, keys: 3 },
      { id: "p2", name: "Staging", env: "staging", monthlyUSD: 12.88, tokens30d: 930_000, keys: 2 },
    ]);
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects" }} />
          <div className="flex items-center justify-between">
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">Projects</h1>
            <Link href="/dashboard/projects/new" className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">New project</Link>
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Name", "Env", "Keys", "30-day tokens", "30-day spend", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium text-neutral-100">{r.name}</td>
                    <td className="px-4 py-3"><span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs">{r.env}</span></td>
                    <td className="px-4 py-3">{r.keys}</td>
                    <td className="px-4 py-3">{r.tokens30d.toLocaleString()}</td>
                    <td className="px-4 py-3">${r.monthlyUSD.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right"><Link className="text-cyan-300 hover:text-cyan-200" href={`/dashboard/projects/${r.id}`}>Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Per-project keys, limits, and usage give safe multi-team collaboration (similar to OpenAI Projects). {/* ref */}
          </p>
        </div>
      </section>
    </main>
  );
}
