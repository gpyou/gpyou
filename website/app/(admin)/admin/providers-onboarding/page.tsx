// app/(admin)/admin/providers-onboarding/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { GATEWAY_BASE } from "@/lib/env";
import { fetchJson, type JsonResult } from "@/lib/http";

type Row = { id: string; email?: string; phone_e164?: string; display_name?: string; payout_address?: string; status: string; devices: number; last_score?: number };

export default function AdminProvidersOnboardingPage() {
  const [status, setStatus] = useState<string>("pending");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<any | null>(null);

  async function load() {
    setLoading(true);
    const r = await fetchJson<Row[]>(`/v1/admin/providers${status ? `?status=${status}` : ""}`, { base: GATEWAY_BASE, method: "GET", credentials: "include" });
    setLoading(false);
    if (r.ok) setRows(r.data || []);
  }
  useEffect(()=>{ load(); }, [status]);

  async function view(id: string) {
    const r = await fetchJson(`/v1/admin/providers/${id}`, { base: GATEWAY_BASE, method: "GET", credentials: "include" });
    if (r.ok) setDetail(r.data); else alert("Failed to load details");
  }
  async function approve(id: string) {
    const r = await fetchJson(`/v1/admin/providers/${id}/approve`, { base: GATEWAY_BASE, method: "POST", credentials: "include", body: {} });
    if (r.ok) { alert("Approved: " + (r.data as any).registry_provider_id); load(); }
    else alert("Approve failed");
  }
  async function suspend(id: string) {
    const r = await fetchJson(`/v1/admin/providers/${id}/suspend`, { base: GATEWAY_BASE, method: "POST", credentials: "include", body: {} });
    if (r.ok) { alert("Suspended"); load(); }
    else alert("Suspend failed");
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="mx-auto max-w-6xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Admin • Provider Onboarding</h1>
        <div className="mt-4 flex items-center gap-3">
          <label className="text-sm text-neutral-300">Status
            <select className="ml-2 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-1.5 text-sm" value={status} onChange={e=>setStatus(e.target.value)}>
              { ["","pending","approved","suspended","retired"].map(s => <option key={s} value={s}>{s || "(all)"}</option>) }
            </select>
          </label>
          <button onClick={load} className="rounded-lg border border-neutral-800 px-3 py-1.5 text-sm hover:bg-neutral-900/60 disabled:opacity-50">Refresh</button>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-neutral-800">
          <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
            <thead className="bg-neutral-900/60 text-left text-neutral-300">
              <tr>{["Name","Email","Phone","Wallet","Status","Devices","Score","Actions"].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className="border-t border-neutral-800">
                  <td className="px-3 py-2">{r.display_name || "—"}</td>
                  <td className="px-3 py-2">{r.email || "—"}</td>
                  <td className="px-3 py-2">{r.phone_e164 || "—"}</td>
                  <td className="px-3 py-2">{r.payout_address || "—"}</td>
                  <td className="px-3 py-2">{r.status}</td>
                  <td className="px-3 py-2">{r.devices}</td>
                  <td className="px-3 py-2">{r.last_score ?? "—"}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <button onClick={()=>view(r.id)} className="rounded border border-neutral-700 px-2 py-1 text-xs hover:bg-neutral-900/60">View</button>
                      {r.status === "pending" && <button onClick={()=>approve(r.id)} className="rounded border border-neutral-700 px-2 py-1 text-xs hover:bg-neutral-900/60">Approve</button>}
                      {r.status !== "suspended" && <button onClick={()=>suspend(r.id)} className="rounded border border-neutral-700 px-2 py-1 text-xs hover:bg-neutral-900/60">Suspend</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {detail && (
          <div className="mt-6 grid gap-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-2">
            <div>
              <h3 className="text-lg font-semibold">Provider</h3>
              <div className="mt-2 text-sm text-neutral-300">ID: {detail.id}</div>
              <div className="text-sm text-neutral-300">Email: {detail.email || "—"}</div>
              <div className="text-sm text-neutral-300">Phone: {detail.phone_e164 || "—"}</div>
              <div className="text-sm text-neutral-300">Wallet: {detail.payout_address || "—"}</div>
              <div className="text-sm text-neutral-300">Status: {detail.status}</div>
              <div className="text-sm text-neutral-300">ProviderId: {detail.registry_provider_id || "(not set)"}</div>
            </div>
            <div>
              <h3 className="text-lg font-semibold">Latest Benchmark</h3>
              <div className="mt-2 rounded border border-neutral-800 bg-neutral-950 p-3 text-xs">
                <pre className="overflow-x-auto">{JSON.stringify(detail.latest_benchmark || {}, null, 2)}</pre>
              </div>
            </div>
            <div className="md:col-span-2">
              <h3 className="text-lg font-semibold">Devices</h3>
              <div className="mt-2 overflow-x-auto rounded border border-neutral-800">
                <table className="w-full min-w-[640px] table-fixed border-collapse text-xs">
                  <thead className="bg-neutral-900/60 text-left text-neutral-300"><tr>{["Agent pubkey","Fingerprint","Driver","OS"].map(h => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr></thead>
                  <tbody>
                    {(detail.devices || []).map((d: any, i: number) => (
                      <tr key={i} className="border-t border-neutral-800">
                        <td className="px-2 py-1.5">{d.agent_pubkey || "—"}</td>
                        <td className="px-2 py-1.5">{d.device_fingerprint || "—"}</td>
                        <td className="px-2 py-1.5">{d.driver_version || "—"}</td>
                        <td className="px-2 py-1.5">{d.os || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

