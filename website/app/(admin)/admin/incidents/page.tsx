// app/(admin)/admin/incidents/page.tsx
"use client";

import { useEffect, useState } from "react";

type Incident = { id: string; when: string; severity: "low"|"med"|"high"; message: string; resolved?: boolean };

export default function AdminIncidentsPage() {
  const [items, setItems] = useState<Incident[]>([]);
  const [severity, setSeverity] = useState<"low"|"med"|"high">("low");
  const [message, setMessage] = useState("");

  useEffect(() => { try { const v = localStorage.getItem("admin.incidents"); if (v) setItems(JSON.parse(v)); } catch {} }, []);
  function saveAll(next: Incident[]) { setItems(next); localStorage.setItem("admin.incidents", JSON.stringify(next)); }
  function add() { const i: Incident = { id: Math.random().toString(36).slice(2,8), when: new Date().toISOString(), severity, message }; saveAll([i, ...items]); setMessage(""); }
  function toggle(id: string) { saveAll(items.map(x => x.id===id ? {...x, resolved: !x.resolved} : x)); }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Admin • Incidents</h1>
          <p className="mt-2 text-sm text-neutral-400">Local-only incident log for now. TODO: save to backend for auditability.</p>

          <form onSubmit={(e)=>{e.preventDefault(); add();}} className="mt-6 grid gap-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 md:grid-cols-[140px,1fr,120px]">
            <select value={severity} onChange={(e)=>setSeverity(e.target.value as any)} className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
              <option value="low">low</option><option value="med">med</option><option value="high">high</option>
            </select>
            <input required value={message} onChange={(e)=>setMessage(e.target.value)} placeholder="what happened?" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"/>
            <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:bg-neutral-100/10">Add</button>
          </form>

          <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["When","Severity","Message",""].map(h => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {items.map(i => (
                  <tr key={i.id} className="border-t border-neutral-800">
                    <td className="px-3 py-2">{new Date(i.when).toLocaleString()}</td>
                    <td className="px-3 py-2">{i.severity}</td>
                    <td className="px-3 py-2">{i.message}</td>
                    <td className="px-3 py-2 text-right"><button onClick={()=>toggle(i.id)} className="text-sm">{i.resolved ? "Reopen" : "Resolve"}</button></td>
                  </tr>
                ))}
                {!items.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-neutral-500">No incidents yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
