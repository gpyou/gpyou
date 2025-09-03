// app/(admin)/admin/packs/page.tsx
"use client";

import { useEffect, useState } from "react";
import { DEV_ADMIN_ENABLED, GATEWAY_BASE, setToLS } from "@/lib/env";
import { fetchJson, type JsonResult } from "@/lib/http";
import ResultPanel from "@/app/components/ResultPanel";

type Pack = { id: string; name: string; cid: string; bytes?: number; url?: string };

export default function AdminPacksPage() {
  const [gateway, setGateway] = useState<string>(GATEWAY_BASE);
  useEffect(() => { setToLS("admin.gateway", gateway); }, [gateway]);

  const [packs, setPacks] = useState<Pack[]>([]);
  const [name, setName] = useState("");
  const [cid, setCid] = useState("");
  const [url, setUrl] = useState("");
  const [remote, setRemote] = useState<boolean>(DEV_ADMIN_ENABLED);
  const [lastResult, setLastResult] = useState<JsonResult | null>(null);

  function saveLocal(next: Pack[]) { setPacks(next); localStorage.setItem("admin.packs", JSON.stringify(next)); }

  useEffect(() => {
    async function load() {
      if (!remote) {
        try { const v = localStorage.getItem("admin.packs"); if (v) setPacks(JSON.parse(v)); } catch {}
        return;
      }
      const r = await fetchJson<Pack[]>("/v1/admin/packs", { base: gateway });
      setLastResult(r);
      if (r.ok && Array.isArray(r.data)) setPacks(r.data);
      else if (r.status === 404) { setRemote(false); try { const v = localStorage.getItem("admin.packs"); if (v) setPacks(JSON.parse(v)); } catch {} }
    }
    load();
  }, [gateway, remote]);

  async function add() {
    const rec: Pack = { id: Math.random().toString(36).slice(2,8), name, cid, url: url || undefined };
    setName(""); setCid(""); setUrl("");
    if (remote) {
      const r = await fetchJson<Pack>("/v1/admin/packs", { base: gateway, method: "POST", body: rec });
      setLastResult(r);
      if (r.ok && r.data) setPacks([r.data, ...packs]);
      else if (r.status === 404) { setRemote(false); saveLocal([rec, ...packs]); }
    } else {
      saveLocal([rec, ...packs]);
    }
  }

  async function remove(id: string) {
    if (remote) {
      const r = await fetchJson(`/v1/admin/packs/${id}`, { base: gateway, method: "DELETE" });
      setLastResult(r);
      if ((r.ok && (r.status===200 || r.status===204)) || r.status === 404) {
        // On 404, assume dev endpoint missing and switch to local
        if (r.status === 404) setRemote(false);
        setPacks(packs.filter((p) => p.id !== id));
        if (!remote || r.status === 404) saveLocal(packs.filter((p) => p.id !== id));
      }
    } else {
      saveLocal(packs.filter((p) => p.id !== id));
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Model Packs</h1>
          <p className="mt-2 text-sm text-neutral-400">{remote ? "Backed by Gateway dev endpoints (CRUD)." : "Local-only for now; enable NEXT_PUBLIC_ENABLE_DEV_ADMIN=1 to try Gateway dev endpoints."}</p>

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

          <form onSubmit={(e)=>{e.preventDefault();add();}} className="mt-4 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-[1fr,1fr,1fr,120px]">
            <input required value={name} onChange={(e)=>setName(e.target.value)} placeholder="Name (e.g., llama3.1-8b-instruct)" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <input required value={cid} onChange={(e)=>setCid(e.target.value)} placeholder="Content hash / CID" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <input value={url} onChange={(e)=>setUrl(e.target.value)} placeholder="Optional URL" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Add</button>
          </form>

          <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-800">
            <table className="w-full min-w-[700px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Name","CID","URL",""].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {packs.map(p => (
                  <tr key={p.id} className="border-t border-neutral-800">
                    <td className="px-3 py-2">{p.name}</td>
                    <td className="px-3 py-2 break-all">{p.cid}</td>
                    <td className="px-3 py-2 break-all">{p.url || "—"}</td>
                    <td className="px-3 py-2 text-right"><button onClick={()=>remove(p.id)} className="text-red-300 hover:text-red-100">Remove</button></td>
                  </tr>
                ))}
                {!packs.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-neutral-500">No packs yet.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="mt-3">
            <ResultPanel title="Result" result={lastResult} />
          </div>

          <div className="mt-4 text-xs text-neutral-400">
            NOTE: Gateway dev endpoints can be backed by a simple table: model_packs(id, name, cid, url, bytes).
          </div>
        </div>
      </section>
    </main>
  );
}
