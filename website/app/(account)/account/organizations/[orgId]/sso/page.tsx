"use client";

import { FormEvent, useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Mode = "disabled" | "oidc" | "saml";
type Jit = "off" | "on";
type Domain = { id: string; domain: string; verified: boolean, addedAt: string };

export default function OrgSsoPage({ params }: { params: { orgId: string } }) {
  const [mode, setMode] = useState<Mode>("disabled");
  const [issuer, setIssuer] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [ssoUrl, setSsoUrl] = useState("");
  const [jit, setJit] = useState<Jit>("on");
  const [domains, setDomains] = useState<Domain[]>([]);
  const [newDomain, setNewDomain] = useState("");
  const [scimToken, setScimToken] = useState("sk_scim_********************************");

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch(`/api/orgs/${params.orgId}/sso`);
        if (!res.ok) throw new Error("failed to fetch sso settings");
        const data = await res.json();
        if (data) {
          setMode(data.mode ?? "disabled");
          setIssuer(data.issuer ?? "");
          setClientId(data.client_id ?? "");
          setClientSecret(data.client_secret ?? "");
          setSsoUrl(data.sso_url ?? "");
          setJit(data.jit ?? "on");
          setDomains(data.domains ?? []);
          setScimToken(data.scimToken ?? "");
        } else {
          setMode("disabled");
          setIssuer("");
          setClientId("");
          setClientSecret("");
          setSsoUrl("");
          setJit("on");
          setDomains([]);
          setScimToken("");
        }
      } catch (err) {
        console.error(err);
      }
    }
    load();
  }, [params.orgId]);

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      await fetch(`/api/orgs/${params.orgId}/sso`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          issuer,
          client_id: clientId,
          client_secret: clientSecret,
          sso_url: ssoUrl,
          jit,
        }),
      });
    } catch (err) {
      console.error(err);
    }
  }

  async function addDomain(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await fetch(`/api/orgs/${params.orgId}/sso/domains`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain: newDomain }),
      });
      if (res.ok) {
        const domain = await res.json();
        if (domain) {
          setDomains((d) => [domain, ...d]);
          setNewDomain("");
        } else {
          setDomains([]);
          setNewDomain("");
        }
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function removeDomain(id: string) {
    try {
      const res = await fetch(`/api/orgs/${params.orgId}/sso/domains/${id}`, { method: "DELETE" });
      if (res.ok) setDomains((d) => d.filter((x) => x.id !== id));
    } catch (err) {
      console.error(err);
    }
  }

  async function rotateScim() {
    try {
      const res = await fetch(`/api/orgs/${params.orgId}/sso/scim/rotate`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data) {
          setScimToken(data.token ?? "");
        } else {
          setScimToken("");
        }
      }
    } catch (err) {
      console.error(err);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account", organizations: "Organizations", [params.orgId]: "Org", sso: "SSO" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Single Sign-On & SCIM</h1>
          <p className="mt-2 text-sm text-neutral-400">Configure SAML/OIDC, auto-provision (JIT), and domain allowlists.</p>

          {/* SSO settings */}
          <form onSubmit={save} className="mt-6 space-y-5 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div>
              <label className="text-sm text-neutral-300">Mode</label>
              <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                <option value="disabled">Disabled</option>
                <option value="oidc">OIDC</option>
                <option value="saml">SAML</option>
              </select>
            </div>

            {mode === "oidc" && (
              <>
                <div>
                  <label className="text-sm text-neutral-300">Issuer</label>
                  <input value={issuer} onChange={(e) => setIssuer(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-sm text-neutral-300">Client ID</label>
                    <input value={clientId} onChange={(e) => setClientId(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="text-sm text-neutral-300">Client secret</label>
                    <input value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
                  </div>
                </div>
                <div>
                  <label className="text-sm text-neutral-300">Redirect URL</label>
                  <input value={ssoUrl} onChange={(e) => setSsoUrl(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
                  <p className="mt-1 text-xs text-neutral-500">Configure this in your IdP console.</p>
                </div>
              </>
            )}

            {mode === "saml" && (
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm text-neutral-300">
                <div className="font-medium">SAML configuration</div>
                <div className="mt-1 text-neutral-400">Upload metadata XML via the API (coming soon).</div>
              </div>
            )}

            <div>
              <label className="text-sm text-neutral-300">Just-in-Time provisioning</label>
              <select value={jit} onChange={(e) => setJit(e.target.value as Jit)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                <option value="on">On (recommended)</option>
                <option value="off">Off</option>
              </select>
              <p className="mt-1 text-xs text-neutral-500">Create users in GPYou on first successful SSO login.</p>
            </div>

            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Save SSO settings</button>
          </form>

          {/* Domain allowlist */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-base font-semibold text-neutral-200">Allowed email domains</div>
            <form onSubmit={addDomain} className="mt-3 flex gap-2">
              <input required value={newDomain} onChange={(e) => setNewDomain(e.target.value)} placeholder="example.com" className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Add</button>
            </form>
            <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-800">
              <table className="w-full min-w-[560px] table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>{["Domain", "Verified", "Added", ""].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {domains.map((d) => (
                    <tr key={d.id} className="border-t border-neutral-800">
                      <td className="px-4 py-2">{d.domain}</td>
                      <td className="px-4 py-2">{d.verified ? "Yes" : "No"}</td>
                      <td className="px-4 py-2">{new Date(d.addedAt).toLocaleDateString()}</td>
                      <td className="px-4 py-2 text-right">
                        <button onClick={() => removeDomain(d.id)} className="text-sm text-red-300 hover:text-red-200">Remove</button>
                      </td>
                    </tr>
                  ))}
                  {!domains.length && <tr><td colSpan={4} className="px-4 py-4 text-center text-neutral-400">No domains yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-neutral-500">Verify ownership by adding a DNS TXT record (flow coming soon).</p>
          </div>

          {/* SCIM */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-base font-semibold text-neutral-200">SCIM provisioning</div>
                <div className="mt-1 text-sm text-neutral-400">Manage users and groups from your IdP.</div>
              </div>
              <button onClick={rotateScim} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Rotate token</button>
            </div>
            <div className="mt-3 overflow-hidden text-ellipsis whitespace-nowrap rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 font-mono text-sm">
              {scimToken}
            </div>
            <p className="mt-2 text-xs text-neutral-500">Use this bearer token for the SCIM API. Keep it secret.</p>
          </div>
        </div>
      </section>
    </main>
  );
}
