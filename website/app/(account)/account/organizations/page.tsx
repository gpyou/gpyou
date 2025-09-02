"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Org = { id: string; name: string; slug: string; role: "Owner" | "Admin" | "Member" | "Viewer"; createdAt: string };

export default function AccountOrganizationsPage() {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");

  useEffect(() => {
    // TODO: GET /api/account/orgs
    setOrgs([
      { id: "org_1", name: "Acme AI", slug: "acme-ai", role: "Owner", createdAt: "2025-08-01" },
    ]);
  }, []);

  function create(e: FormEvent) {
    e.preventDefault();
    // TODO: POST /api/account/orgs
    const id = `org_${Math.random().toString(36).slice(2, 8)}`;
    setOrgs([{ id, name, slug, role: "Owner", createdAt: new Date().toISOString() }, ...orgs]);
    setName("");
    setSlug("");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account", organizations: "Organizations" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Organizations</h1>
          <p className="mt-2 text-sm text-neutral-400">Create and manage organizations for shared projects and billing.</p>

          <form onSubmit={create} className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-3 sm:grid-cols-[1fr,1fr,140px]">
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Organization name" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <input required value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug-like-this" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Create</button>
            </div>
            <p className="mt-2 text-xs text-neutral-500">Slug becomes part of internal identifiers; keep it simple.</p>
          </form>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Name", "Slug", "Role", "Created", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {orgs.map((o) => (
                  <tr key={o.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{o.name}</td>
                    <td className="px-4 py-3">{o.slug}</td>
                    <td className="px-4 py-3">{o.role}</td>
                    <td className="px-4 py-3">{new Date(o.createdAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/account/organizations/${o.id}`} className="text-cyan-300 hover:text-cyan-200">Open</Link>
                    </td>
                  </tr>
                ))}
                {!orgs.length && <tr><td colSpan={5} className="px-4 py-6 text-center text-neutral-400">No organizations yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
