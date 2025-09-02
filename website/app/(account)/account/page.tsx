"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Summary = {
  displayName: string;
  email: string;
  has2fa: boolean;
  passkeys: number;
  orgs: number;
};

export default function AccountHomePage() {
  const [sum, setSum] = useState<Summary | null>(null);

  useEffect(() => {
    // TODO: GET /api/account/summary
    setSum({
      displayName: "Alex Provider",
      email: "alex@example.com",
      has2fa: true,
      passkeys: 2,
      orgs: 1,
    });
  }, []);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Account</h1>
          <p className="mt-2 text-sm text-neutral-400">Manage your profile, security, and organizations.</p>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card title="Name" value={sum?.displayName ?? "—"} link="/account/profile" />
            <Card title="Email" value={sum?.email ?? "—"} link="/account/profile" />
            <Card title="2FA" value={sum?.has2fa ? "Enabled" : "Disabled"} link="/account/security" />
            <Card title="Passkeys" value={String(sum?.passkeys ?? 0)} link="/account/security" />
          </div>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm text-neutral-400">Organizations</div>
                <div className="text-2xl font-semibold">{sum?.orgs ?? 0}</div>
              </div>
              <div className="flex gap-2">
                <Link href="/account/organizations" className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
                  Manage
                </Link>
                <Link href="/dashboard/projects" className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
                  Projects
                </Link>
              </div>
            </div>
            <p className="mt-2 text-xs text-neutral-500">Use organizations to share projects, API keys, and billing.</p>
          </div>
        </div>
      </section>
    </main>
  );
}

function Card({ title, value, link }: { title: string; value: string; link: string }) {
  return (
    <Link href={link} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:border-neutral-700">
      <div className="text-sm text-neutral-400">{title}</div>
      <div className="mt-1 text-xl font-semibold">{value}</div>
    </Link>
  );
}
