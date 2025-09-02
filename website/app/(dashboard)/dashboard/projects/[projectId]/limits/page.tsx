"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Limits = { rpm: number; tpm: number; concurrent: number; spendCapUSD: number };

export default function ProjectLimitsPage({ params }: { params: { projectId: string } }) {
  const [v, setV] = useState<Limits>({ rpm: 120, tpm: 400_000, concurrent: 8, spendCapUSD: 100 });

  useEffect(() => {
    // TODO: GET /api/projects/:id/limits
  }, [params.projectId]);

  function save() {
    // TODO: POST /api/projects/:id/limits
    alert("Saved (mock).");
  }

  const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div><div className="text-sm text-neutral-300">{label}</div><div className="mt-1">{children}</div></div>
  );

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-2xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", limits: "Limits" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Limits</h1>
          <p className="mt-2 text-sm text-neutral-400">Set per-project rate & spend limits to control costs and abuse.</p>

          <div className="mt-6 space-y-5 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <Field label="Requests per minute (RPM)">
              <input type="number" min={0} value={v.rpm} onChange={(e) => setV({ ...v, rpm: Number(e.target.value) })} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <Field label="Tokens per minute (TPM)">
              <input type="number" min={0} value={v.tpm} onChange={(e) => setV({ ...v, tpm: Number(e.target.value) })} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <Field label="Concurrent requests">
              <input type="number" min={0} value={v.concurrent} onChange={(e) => setV({ ...v, concurrent: Number(e.target.value) })} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <Field label="Monthly spend cap (USD)">
              <input type="number" min={0} value={v.spendCapUSD} onChange={(e) => setV({ ...v, spendCapUSD: Number(e.target.value) })} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <button onClick={save} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Save</button>
          </div>

          <p className="mt-3 text-xs text-neutral-500">
            Providers expose RPM/TPM/caps in their consoles (OpenAI Projects, Anthropic Workspaces, OpenRouter). {/* ref */}
          </p>
        </div>
      </section>
    </main>
  );
}
