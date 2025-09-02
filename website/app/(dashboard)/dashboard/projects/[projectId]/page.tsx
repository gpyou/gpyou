"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Project = { id: string; name: string; env: "production" | "staging" | "dev"; monthlyUSD: number; tokens30d: number };

export default function ProjectOverview({ params }: { params: { projectId: string } }) {
  const [p, setP] = useState<Project | null>(null);

  useEffect(() => {
    // TODO: GET /api/projects/:id
    setP({ id: params.projectId, name: "My App", env: "production", monthlyUSD: 73.12, tokens30d: 8_400_000 });
  }, [params.projectId]);

  if (!p) return null;

  const tiles = [
    { href: `/dashboard/projects/${p.id}/keys`, title: "API keys", desc: "Create keys, set scopes & IPs" },
    { href: `/dashboard/projects/${p.id}/usage`, title: "Usage", desc: "Tokens, spend, model mix" },
    { href: `/dashboard/projects/${p.id}/models`, title: "Models", desc: "Allow models, defaults" },
    { href: `/dashboard/projects/${p.id}/limits`, title: "Limits", desc: "Spend caps, RPM, TPM" },
    { href: `/dashboard/projects/${p.id}/logs`, title: "Logs", desc: "Request logs & filters" },
    { href: `/dashboard/projects/${p.id}/webhooks`, title: "Webhooks", desc: "Events & signing secret" },
    { href: `/dashboard/projects/${p.id}/team`, title: "Team", desc: "Members & roles" },
  ];

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [p.id]: p.name }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">{p.name}</h1>
          <p className="mt-2 text-sm text-neutral-400">
            Environment: <span className="rounded-md bg-neutral-800 px-2 py-0.5 text-xs">{p.env}</span>
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <Stat label="30-day tokens" value={p.tokens30d.toLocaleString()} />
            <Stat label="30-day spend (est.)" value={`$${p.monthlyUSD.toFixed(2)}`} />
            <Stat label="Active keys" value={3} />
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {tiles.map((t) => (
              <Link key={t.href} href={t.href} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 hover:border-neutral-700 hover:bg-neutral-900/60">
                <div className="font-medium">{t.title}</div>
                <div className="text-sm text-neutral-400">{t.desc}</div>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="mt-1 text-sm text-neutral-400">{label}</div>
    </div>
  );
}
