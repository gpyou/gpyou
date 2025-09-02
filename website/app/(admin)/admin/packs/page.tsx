// app/(admin)/admin/packs/page.tsx
"use client";

import { useEffect, useState } from "react";

type Pack = { id: string; name: string; cid: string; bytes?: number; url?: string };

export default function AdminPacksPage() {
  const [packs, setPacks] = useState<Pack[]>([]);
  const [name, setName] = useState("");
  const [cid, setCid] = useState("");
  const [url, setUrl] = useState("");

  useEffect(() => { try { const v = localStorage.getItem("admin.packs"); if (v) setPacks(JSON.parse(v)); } catch {} }, []);
  function saveAll(next: Pack[]) { setPacks(next); localStorage.setItem("admin.packs", JSON.stringify(next)); }
  function add() {
    const id = Math.random().toString(36).slice(2,8);
    saveAll([{ id, name, cid, url }, ...packs]);
    setName(""); setCid(""); setUrl("");
  }
  function remove(id: string) { saveAll(packs.filter(p => p.id !== id)); }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Model Packs</h1>
          <p className="mt-2 text-sm text-neutral-400">Track model packs (local only for now). TODO: add Gateway endpoints to register, pin, and cache-warm packs on providers.</p>

          <form onSubmit={(e)=>{e.preventDefault();add();}} className="mt-6 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-[1fr,1fr,1fr,120px]">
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

          <div className="mt-4 text-xs text-neutral-400">
            NOTE: Gateway will need pack endpoints; Relay scheduling already filters by capabilities/models.
          </div>
        </div>
      </section>
    </main>
  );
}
