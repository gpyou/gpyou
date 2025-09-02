// app/(admin)/admin/abuse/page.tsx
"use client";

import { useEffect, useState } from "react";

type Report = { id: string; when: string; project?: string; kind: string; detail: string; closed?: boolean };

export default function AdminAbusePage() {
  const [items, setItems] = useState<Report[]>([]);
  const [kind, setKind] = useState("rate-limit");
  const [project, setProject] = useState("");
  const [detail, setDetail] = useState("");

  useEffect(() => { try { const v = localStorage.getItem("admin.abuse"); if (v) setItems(JSON.parse(v)); } catch {} }, []);
  function saveAll(next: Report[]) { setItems(next); localStorage.setItem("admin.abuse", JSON.stringify(next)); }
  function add() { const i: Report = { id: Math.random().toString(36).slice(2,8), when: new Date().toISOString(), project, kind, detail }; saveAll([i, ...items]); setDetail(""); }
  function toggle(id: string) { saveAll(items.map(x => x.id===id ? {...x, closed: !x.closed} : x)); }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Abuse</h1>
          <p className="mt-2 text-sm text-neutral-400">Track potential abuse flags (local). TODO: wire to Gateway signals and rate limits.</p>

          <form onSubmit={(e)=>{e.preventDefault(); add();}} className="mt-6 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-[1fr,1fr,2fr,120px]">
            <input value={project} onChange={(e)=>setProject(e.target.value)} placeholder="project id or prefix" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <select value={kind} onChange={(e)=>setKind(e.target.value)} className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
              <option>rate-limit</option><option>content</option><option>fraud</option><option>model-misuse</option>
            </select>
            <input required value={detail} onChange={(e)=>setDetail(e.target.value)} placeholder="details" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Add</button>
          </form>

          <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["When","Project","Kind","Detail",""].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.id} className="border-t border-neutral-800">
                    <td className="px-3 py-2">{new Date(i.when).toLocaleString()}</td>
                    <td className="px-3 py-2">{i.project || "—"}</td>
                    <td className="px-3 py-2">{i.kind}</td>
                    <td className="px-3 py-2">{i.detail}</td>
                    <td className="px-3 py-2 text-right"><button onClick={()=>toggle(i.id)} className="text-sm">{i.closed ? "Reopen" : "Close"}</button></td>
                  </tr>
                ))}
                {!items.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-neutral-500">No reports.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
