"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Org = { id: string; name: string; slug: string; domain?: string; createdAt: string };

export default function OrgOverviewPage({ params }: { params: { orgId: string } }) {
  const [org, setOrg] = useState<Org | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [domain, setDomain] = useState("");

  useEffect(() => {
    // TODO: GET /api/orgs/:id
    const o = { id: params.orgId, name: "Acme AI", slug: "acme-ai", domain: "acme.com", createdAt: "2025-08-01" };
    setOrg(o);
    setName(o.name);
    setSlug(o.slug);
    setDomain(o.domain ?? "");
  }, [params.orgId]);

  function save(e: FormEvent) {
    e.preventDefault();
    // TODO: POST /api/orgs/:id
    alert("Saved (mock).");
  }

  if (!org) {
    return <main className="min-h-screen bg-neutral-950 text-neutral-100"><div className="p-6">Loading…</div></main>;
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account", organizations: "Organizations", [org.id]: org.name }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">{org.name}</h1>
          <p className="mt-2 text-sm text-neutral-400">Organization settings and quick links.</p>

          {/* Quick links */}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Tile href={`/account/organizations/${org.id}/members`} title="Members" desc="Invite, roles, removals" />
            <Tile href={`/account/organizations/${org.id}/roles`} title="Roles" desc="Manage permissions" />
            <Tile href={`/account/organizations/${org.id}/sso`} title="SSO" desc="SAML/OIDC & SCIM" />
            <Tile href={`/dashboard/projects`} title="Projects" desc="View organization projects" />
          </div>

          {/* Settings */}
          <form onSubmit={save} className="mt-6 space-y-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div>
              <label className="text-sm text-neutral-300">Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-sm text-neutral-300">Slug</label>
              <input value={slug} onChange={(e) => setSlug(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-neutral-500">Used in URLs and internal IDs.</p>
            </div>
            <div>
              <label className="text-sm text-neutral-300">Verified domain (optional)</label>
              <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-neutral-500">Domain used for SSO auto-join and email matching (if enabled).</p>
            </div>
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Save changes</button>
          </form>
        </div>
      </section>
    </main>
  );
}

function Tile({ href, title, desc }: { href: string; title: string; desc: string }) {
  return (
    <Link href={href} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 transition hover:border-neutral-700">
      <div className="font-medium">{title}</div>
      <div className="text-sm text-neutral-400">{desc}</div>
    </Link>
  );
}
