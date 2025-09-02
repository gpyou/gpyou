"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type ModelRow = { id: string; label: string; tier: "standard" | "pro" | "video"; enabled: boolean; default?: boolean };

export default function ProjectModelsPage({ params }: { params: { projectId: string } }) {
  const [rows, setRows] = useState<ModelRow[]>([]);

  useEffect(() => {
    // TODO: GET /api/projects/:id/models  (curated allowlist & defaults)
    setRows([
      { id: "gpt-small-8b", label: "GPYou / Small-8B", tier: "standard", enabled: true, default: true },
      { id: "qwen2.5-32b", label: "Qwen2.5 32B (hosted)", tier: "pro", enabled: true },
      { id: "sdxl-turbo", label: "SDXL Turbo (Studio)", tier: "video", enabled: false },
    ]);
  }, [params.projectId]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", models: "Models" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Models</h1>
          <p className="mt-2 text-sm text-neutral-400">Choose which models this project may call and set a default.</p>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[680px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Model", "Tier", "Default", "Enabled"].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{r.label}</td>
                    <td className="px-4 py-3"><span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs">{r.tier}</span></td>
                    <td className="px-4 py-3">{r.default ? "Yes" : "No"}</td>
                    <td className="px-4 py-3">
                      <input type="checkbox" checked={r.enabled} onChange={() => { /* TODO */ }} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Keeping a model allowlist per project is common across providers for cost/quality control. {/* ref */}
          </p>
        </div>
      </section>
    </main>
  );
}
