// app/(admin)/admin/incidents/page.tsx
"use client";

import { useEffect, useState } from "react";
import { DEV_ADMIN_ENABLED, GATEWAY_BASE, setToLS } from "@/lib/env";
import { fetchJson, type JsonResult } from "@/lib/http";
import ResultPanel from "@/app/components/ResultPanel";

type Incident = { id: string; when: string; severity: "low"|"med"|"high"; message: string; resolved?: boolean };

export default function AdminIncidentsPage() {
  const [gateway, setGateway] = useState<string>(GATEWAY_BASE);
  useEffect(() => { setToLS("admin.gateway", gateway); }, [gateway]);

  const [items, setItems] = useState<Incident[]>([]);
  const [severity, setSeverity] = useState<"low"|"med"|"high">("low");
  const [message, setMessage] = useState("");
  const [lastResult, setLastResult] = useState<JsonResult | null>(null);
  const [remote, setRemote] = useState<boolean>(DEV_ADMIN_ENABLED);

  // Initial load
  useEffect(() => {
    async function load() {
      if (!remote) {
        try { const v = localStorage.getItem("admin.incidents"); if (v) setItems(JSON.parse(v)); } catch {}
        return;
      }
      const r = await fetchJson<Incident[]>("/v1/admin/incidents", { base: gateway });
      setLastResult(r);
      if (r.ok && Array.isArray(r.data)) setItems(r.data);
      else if (r.status === 404) {
        // Fallback to local
        setRemote(false);
        try { const v = localStorage.getItem("admin.incidents"); if (v) setItems(JSON.parse(v)); } catch {}
      }
    }
    load();
  }, [gateway, remote]);

  function saveLocal(next: Incident[]) { setItems(next); localStorage.setItem("admin.incidents", JSON.stringify(next)); }

  async function add() {
    const i: Incident = { id: Math.random().toString(36).slice(2,8), when: new Date().toISOString(), severity, message };
    setMessage("");
    if (remote) {
      const r = await fetchJson<Incident>("/v1/admin/incidents", { base: gateway, method: "POST", body: i });
      setLastResult(r);
      if (r.ok) setItems([r.data as Incident, ...items]);
      else if (r.status === 404) { setRemote(false); saveLocal([i, ...items]); }
    } else {
      saveLocal([i, ...items]);
    }
  }

  async function toggle(id: string) {
    if (remote) {
      const r = await fetchJson<Incident>(`/v1/admin/incidents/${id}/toggle`, { base: gateway, method: "POST" });
      setLastResult(r);
      if (r.ok && r.data) {
        setItems(items.map((x) => (x.id === id ? (r.data as Incident) : x)));
      } else if (r.status === 404) {
        setRemote(false);
        saveLocal(items.map(x => x.id===id ? {...x, resolved: !x.resolved} : x));
      }
    } else {
      saveLocal(items.map(x => x.id===id ? {...x, resolved: !x.resolved} : x));
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Incidents</h1>
          <p className="mt-2 text-sm text-neutral-400">
            {remote ? "Backed by Gateway dev endpoints (falls back to local if unavailable)." : "Local-only incident log (enable NEXT_PUBLIC_ENABLE_DEV_ADMIN=1 for Gateway dev endpoints)."}
          </p>

          <div className="mt-4 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-4 md:grid-cols-[1fr_160px]">
            <label className="text-sm">
              <div className="mb-1 text-neutral-300">Gateway base URL</div>
              <input value={gateway} onChange={(e)=>setGateway(e.target.value)} placeholder="http://127.0.0.1:8787" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            </label>
            <label className="flex items-end gap-2 text-xs text-neutral-400">
              <input type="checkbox" checked={remote} onChange={(e)=>setRemote(e.target.checked)} className="h-4 w-4" />
              <span>Enable remote (DEV)</span>
            </label>
          </div>

          <form onSubmit={(e)=>{e.preventDefault(); add();}} className="mt-4 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-[140px,1fr,120px]">
            <select value={severity} onChange={(e)=>setSeverity(e.target.value as any)} className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
              <option value="low">low</option><option value="med">med</option><option value="high">high</option>
            </select>
            <input required value={message} onChange={(e)=>setMessage(e.target.value)} placeholder="what happened?" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Add</button>
          </form>

          <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["When","Severity","Message","",""].map((h, index) => (
                  <th key={`${index}-${h || "empty"}`} className="px-3 py-2 font-medium">{h}</th>
                ))}</tr>
              </thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.id} className="border-t border-neutral-800">
                    <td className="px-3 py-2">{new Date(i.when).toLocaleString()}</td>
                    <td className="px-3 py-2">{i.severity}</td>
                    <td className="px-3 py-2">{i.message}</td>
                    <td className="px-3 py-2 text-right"><button onClick={()=>toggle(i.id)} className="text-sm">{i.resolved ? "Reopen" : "Resolve"}</button></td>
                    <td className="px-3 py-2 text-right text-xs text-neutral-500">{i.resolved ? "resolved" : "open"}</td>
                  </tr>
                ))}
                {!items.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-neutral-500">No incidents yet.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="mt-3">
            <ResultPanel title="Result" result={lastResult} />
          </div>
        </div>
      </section>
    </main>
  );
}
