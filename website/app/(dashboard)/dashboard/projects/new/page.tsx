"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function NewProjectPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [env, setEnv] = useState<"production" | "staging" | "dev">("production");
  const [spendCap, setSpendCap] = useState<number>(50);
  const [rpm, setRpm] = useState<number>(120);
  const [ipAllow, setIpAllow] = useState<string>("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    // TODO: POST /api/projects { name, env, spendCap, rpm, ipAllow }
    router.replace("/dashboard/projects");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-2xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", new: "New" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Create project</h1>

          <form className="mt-6 space-y-5" onSubmit={onSubmit}>
            <Field label="Name">
              <input value={name} onChange={(e) => setName(e.target.value)} required className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <Field label="Environment">
              <select value={env} onChange={(e) => setEnv(e.target.value as any)} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                <option value="production">Production</option>
                <option value="staging">Staging</option>
                <option value="dev">Dev</option>
              </select>
            </Field>
            <Field label="Spend cap (USD / month)">
              <input type="number" min={0} value={spendCap} onChange={(e) => setSpendCap(Number(e.target.value))} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-neutral-500">Per-project spend caps are common in provider consoles. {/* ref */}</p>
            </Field>
            <Field label="Rate limit (requests per minute)">
              <input type="number" min={0} value={rpm} onChange={(e) => setRpm(Number(e.target.value))} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <Field label="IP allowlist (CIDR, comma-separated)">
              <input value={ipAllow} onChange={(e) => setIpAllow(e.target.value)} placeholder="203.0.113.0/24, 198.51.100.10/32" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </Field>
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Create</button>
          </form>
        </div>
      </section>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-sm text-neutral-300">{label}</div>
      <div className="mt-1">{children}</div>
    </div>
  );
}
