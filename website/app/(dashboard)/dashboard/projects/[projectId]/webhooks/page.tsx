"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Hook = { id: string; url: string; events: string[]; createdAt: string };
const ALL_EVENTS = ["request.created", "request.completed", "request.errored"];

export default function ProjectWebhooksPage({ params }: { params: { projectId: string } }) {
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([ALL_EVENTS[1]]);
  const [secret, setSecret] = useState<string>("whsec_************************");

  useEffect(() => {
    // TODO: GET /api/projects/:id/webhooks (+ signing secret)
    setHooks([{ id: "h1", url: "https://example.com/webhook", events: ["request.completed"], createdAt: "2025-08-01" }]);
    // TODO: GET /api/projects/:id/webhooks/secret
  }, [params.projectId]);

  function toggle(ev: string) {
    setEvents((e) => (e.includes(ev) ? e.filter((x) => x !== ev) : [...e, ev]));
  }

  function create() {
    // TODO: POST /api/projects/:id/webhooks
    alert("Webhook created (mock)");
  }

  function rotate() {
    // TODO: POST /api/projects/:id/webhooks/secret/rotate
    setSecret("whsec_*********************************");
  }

  function remove(id: string) {
    // TODO: DELETE /api/projects/:id/webhooks/:hookId
    setHooks((h) => h.filter((x) => x.id !== id));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", webhooks: "Webhooks" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Webhooks</h1>
          <p className="mt-2 text-sm text-neutral-400">Receive signed events about requests and receipts.</p>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm text-neutral-300">Endpoint URL</div>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://yourapp.com/webhooks/gpyou" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            <div className="mt-3 text-sm text-neutral-300">Events</div>
            <div className="mt-1 flex flex-wrap gap-2">
              {ALL_EVENTS.map((ev) => (
                <label key={ev} className="flex items-center gap-2 rounded-md border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs">
                  <input type="checkbox" checked={events.includes(ev)} onChange={() => toggle(ev)} />
                  {ev}
                </label>
              ))}
            </div>
            <button onClick={create} className="mt-3 rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
              Create webhook
            </button>
          </div>

          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm text-neutral-300">Signing secret</div>
                <div className="mt-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-sm">
                  {secret}
                </div>
              </div>
              <button onClick={rotate} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">
                Rotate secret
              </button>
            </div>
            <p className="mt-2 text-xs text-neutral-500">Use this secret to verify webhook signatures (HMAC-SHA256).</p>
          </div>

          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>
                  {["URL", "Events", "Created", ""].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {hooks.map((h) => (
                  <tr key={h.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{h.url}</td>
                    <td className="px-4 py-3">{h.events.join(", ")}</td>
                    <td className="px-4 py-3">{new Date(h.createdAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => remove(h.id)} className="text-sm text-red-300 hover:text-red-200">Delete</button>
                    </td>
                  </tr>
                ))}
                {!hooks.length && (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-neutral-400">No webhooks yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </main>
  );
}
