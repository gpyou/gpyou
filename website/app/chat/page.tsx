"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { GATEWAY_BASE, DEV_API_KEY } from "@/lib/env";
import { fetchJson } from "@/lib/http";

type Folder = { id: string; name: string };
type Thread = { id: string; title: string; folder_id?: string | null; archived: boolean; created_at: string };
type Message = { id: string; role: string; content: string; created_at: string };
type SearchHit = { thread_id: string; message_id: string; snippet: string; rank: number };

export default function ChatPage() {
  const [gatewayBase, setGatewayBase] = useState<string>(GATEWAY_BASE);
  const [apiKey, setApiKey] = useState<string>("");

  const [folders, setFolders] = useState<Folder[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [selectedThread, setSelectedThread] = useState<Thread | null>(null);
  const [searchQ, setSearchQ] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);

  const sanitizeSnippet = (html: string) =>
    DOMPurify.sanitize(html, {
      ALLOWED_TAGS: ["mark"],
      ALLOWED_ATTR: ["class"],
    });

  const [compose, setCompose] = useState("");
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsRemote, setModelsRemote] = useState<string[]>([]);
  const [modelsLocal, setModelsLocal] = useState<string[]>([]);
  const currentSource = useMemo(() => {
    if (!model) return "";
    if (modelsRemote.includes(model)) return "Remote";
    if (modelsLocal.includes(model)) return "Local";
    return "";
  }, [model, modelsRemote, modelsLocal]);
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem("admin.apiKey") : null;
      const parsed = raw ? JSON.parse(raw) : "";
      const fromEnv = DEV_API_KEY || "";
      setApiKey((parsed || fromEnv || "").toString());
    } catch {}
  }, []);

  // Load remote + local models for dropdown
  async function refreshModels() {
    const base = gatewayBase.replace(/\/$/, "");
    let remote: string[] = [];
    try {
      const url = `${base}/v1/pricing/models`;
      const r = await fetch(url, { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined });
      if (r.ok) {
        const j = await r.json();
        const entries: any[] = Array.isArray(j?.models) ? j.models : [];
        const live = entries.filter((e) => e && typeof e.modelId === 'string' && typeof e.ttlSecs === 'number' && e.ttlSecs > 0);
        remote = Array.from(new Set(live.map((e) => e.modelId)));
      }
    } catch {}
    let local: string[] = [];
    try {
      const url = `${base}/v1/models`;
      const r = await fetch(url);
      if (r.ok) {
        const j = await r.json();
        local = Array.isArray(j?.data) ? j.data.map((m: any) => m.id).filter(Boolean) : [];
      }
    } catch {}
    // Update state and merge for selection
    remote = Array.from(new Set(remote)).sort();
    local = Array.from(new Set(local)).sort();
    setModelsRemote(remote);
    setModelsLocal(local);
    const merged = Array.from(new Set([...remote, ...local])).sort();
    setModels(merged);
    // Restore persisted model if present
    try {
      const raw = localStorage.getItem("chat.model");
      const saved = raw ? JSON.parse(raw) : "";
      if (saved && merged.includes(saved)) setModel(saved);
      else if (!model && merged.length) setModel(merged[0]);
    } catch {
      if (!model && merged.length) setModel(merged[0]);
    }
  }

  useEffect(() => { if (gatewayBase) refreshModels(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [gatewayBase, apiKey]);

  // Auto-refresh models periodically and when tab gains focus
  useEffect(() => {
    if (!gatewayBase) return;
    const id = setInterval(() => { refreshModels(); }, 30000);
    const onVis = () => { if (document.visibilityState === 'visible') refreshModels(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [gatewayBase, apiKey]);

  // Load per-thread preferred model when switching threads
  useEffect(() => {
    if (!selectedThread || models.length === 0) return;
    try {
      const key = `chat.thread:${selectedThread.id}:model`;
      const raw = localStorage.getItem(key);
      const saved = raw ? JSON.parse(raw) : "";
      if (saved && models.includes(saved)) setModel(saved);
    } catch {}
  }, [selectedThread, models]);

  async function loadFolders() {
    const res = await fetchJson<Folder[]>("/v1/chat/folders", { base: gatewayBase, headers: { Authorization: `Bearer ${apiKey}` } });
    if (res.ok && res.data) setFolders(res.data);
  }
  async function newFolder() {
    const name = prompt("Folder name");
    if (!name || !name.trim()) return;
    const res = await fetchJson<Folder>("/v1/chat/folders", { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { name } });
    if (res.ok && res.data) {
      const folder = res.data;
      setFolders([...folders, folder]);
    }
  }
  async function renameFolder(f: Folder) {
    const name = prompt("Rename folder", f.name);
    if (!name || !name.trim()) return;
    const res = await fetchJson<Folder>(`/v1/chat/folders/${f.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { name } });
    if (res.ok && res.data) {
      const folder = res.data;
      setFolders(folders.map((x) => (x.id === f.id ? folder : x)));
    }
  }
  async function deleteFolder(f: Folder) {
    if (!confirm(`Delete folder "${f.name}"? Threads will be moved to All.`)) return;
    const res = await fetchJson(`/v1/chat/folders/${f.id}`, { base: gatewayBase, method: "DELETE", headers: { Authorization: `Bearer ${apiKey}` } });
    if (res.ok) { setFolders(folders.filter((x) => x.id !== f.id)); if (selectedFolder === f.id) setSelectedFolder(null); }
  }
  async function loadThreads(folder?: string | null) {
    const q = new URLSearchParams();
    if (folder) q.set("folder_id", folder);
    const path = `/v1/chat/threads${q.toString() ? `?${q}` : ""}`;
    const res = await fetchJson<Thread[]>(path, { base: gatewayBase, headers: { Authorization: `Bearer ${apiKey}` } });
    if (res.ok && res.data) setThreads(res.data);
  }
  async function loadMessages(t: Thread) {
    const res = await fetchJson<Message[]>(`/v1/chat/threads/${t.id}/messages`, { base: gatewayBase, headers: { Authorization: `Bearer ${apiKey}` } });
    if (res.ok && res.data) setMessages(res.data);
  }

  useEffect(() => { if (apiKey) { loadFolders(); loadThreads(selectedFolder); } }, [apiKey, gatewayBase, selectedFolder]);

  async function createThread() {
    const res = await fetchJson<Thread>("/v1/chat/threads", { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` } });
    if (res.ok && res.data) {
      const thread = res.data;
      setThreads([thread, ...threads]);
      setSelectedThread(thread);
      setMessages([]);
    }
  }

  async function renameThread(t: Thread, title: string) {
    const res = await fetchJson<Thread>(`/v1/chat/threads/${t.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { title } });
    if (res.ok && res.data) {
      const thread = res.data;
      setThreads(threads.map((x) => (x.id === t.id ? thread : x)));
      setSelectedThread(thread);
    }
  }

  async function toggleArchive(t: Thread, archived: boolean) {
    const res = await fetchJson<Thread>(`/v1/chat/threads/${t.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { archived } });
    if (res.ok) loadThreads(selectedFolder);
  }

  async function moveToFolder(t: Thread, folder_id: string | null) {
    const res = await fetchJson<Thread>(`/v1/chat/threads/${t.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { folder_id } });
    if (res.ok) loadThreads(selectedFolder);
  }

  async function sendMessage() {
    if (!selectedThread || !compose.trim()) return;
    // Persist user message first
    await fetchJson(`/v1/chat/threads/${selectedThread.id}/messages`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { role: "user", content: compose } });
    setCompose("");
    await loadMessages(selectedThread);
    // Build messages array and call OpenAI-compatible API with stream
    const msgs = messages.concat([{ id: "", role: "user", content: compose, created_at: new Date().toISOString() }]).map((m) => ({ role: m.role, content: m.content }));
    setIsStreaming(true);
    try {
      const url = `${gatewayBase.replace(/\/$/, "")}/v1/chat/completions`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, Accept: "text/event-stream, application/json" },
        body: JSON.stringify({ model, stream: true, messages: msgs, max_tokens: 512 }),
      });
      // Accumulate assistant text and persist when done
      let assistant = "";
      if (!resp.body) {
        const j = await resp.json().catch(() => null);
        assistant = j?.choices?.[0]?.message?.content || "";
      } else {
        const reader = resp.body.getReader();
        const td = new TextDecoder();
        let buffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += td.decode(value);
          const chunks = buffer.split(/\n\n/);
          buffer = chunks.pop() || "";
          for (const part of chunks) {
            const line = part.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") break;
            try {
              const j = JSON.parse(payload);
              const delta = j?.choices?.[0]?.delta?.content || "";
              assistant += delta;
            } catch {
              assistant += payload;
            }
          }
        }
      }
      if (assistant) {
        await fetchJson(`/v1/chat/threads/${selectedThread.id}/messages`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { role: "assistant", content: assistant } });
        await loadMessages(selectedThread);
      }
    } finally {
      setIsStreaming(false);
    }
  }

  async function runSearch() {
    if (!searchQ.trim()) { setHits(null); return; }
    const res = await fetchJson<SearchHit[]>(`/v1/chat/search`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { q: searchQ, limit: 50 } });
    if (res.ok && res.data) setHits(res.data);
  }

  const visibleThreads = useMemo(() => threads, [threads]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-3xl font-semibold tracking-tight">Chat</h1>
          <div className="mt-2 grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Folders</div>
                <div className="flex items-center gap-2">
                  <button onClick={newFolder} className="rounded border border-neutral-700 px-2 py-1 text-xs">New folder</button>
                  <button onClick={createThread} className="rounded border border-neutral-700 px-2 py-1 text-xs">New chat</button>
                </div>
              </div>
              <div className="mt-2 space-y-1 text-sm">
                <button onClick={() => setSelectedFolder(null)} className={`block w-full text-left rounded px-2 py-1 ${selectedFolder ? "text-neutral-300" : "bg-neutral-800"}`}>All</button>
                {folders.map((f) => (
                  <div key={f.id} className="flex items-center gap-2">
                    <button onClick={() => setSelectedFolder(f.id)} className={`block w-full text-left rounded px-2 py-1 ${selectedFolder === f.id ? "bg-neutral-800" : "text-neutral-300"}`}>{f.name}</button>
                    <button onClick={() => renameFolder(f)} className="rounded border border-neutral-700 px-1.5 py-0.5 text-[10px]">Rename</button>
                    <button onClick={() => deleteFolder(f)} className="rounded border border-rose-900 bg-rose-900/20 px-1.5 py-0.5 text-[10px] text-rose-200">Delete</button>
                  </div>
                ))}
              </div>
              <div className="mt-3">
                <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search messages…" className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs" />
                <button onClick={runSearch} className="mt-2 w-full rounded border border-neutral-700 px-2 py-1 text-xs">Search</button>
                {hits && (
                  <div className="mt-2 max-h-40 overflow-auto text-xs">
                    {hits.map((h) => (
                      <button
                        key={h.message_id}
                        onClick={async () => {
                          const t = threads.find((x) => x.id === h.thread_id);
                          if (t) { setSelectedThread(t); await loadMessages(t); setHits(null); }
                        }}
                        className="block w-full text-left rounded px-2 py-1 hover:bg-neutral-900"
                        dangerouslySetInnerHTML={{ __html: sanitizeSnippet(h.snippet) }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Threads</div>
              </div>
              <div className="mt-2 divide-y divide-neutral-800 rounded-lg border border-neutral-800">
                {visibleThreads.map((t) => (
                  <button key={t.id} onClick={async () => { setSelectedThread(t); await loadMessages(t); }} className={`w-full px-3 py-2 text-left hover:bg-neutral-900 ${selectedThread?.id === t.id ? "bg-neutral-900" : ""}`}>
                    <div className="text-sm font-medium text-neutral-100 break-all">{t.title}</div>
                    <div className="text-xs text-neutral-500">{new Date(t.created_at).toLocaleString()}</div>
                  </button>
                ))}
                {!visibleThreads.length && <div className="p-3 text-sm text-neutral-400">No threads</div>}
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              {!selectedThread && <div className="text-sm text-neutral-400">Select a thread.</div>}
              {selectedThread && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <input defaultValue={selectedThread.title} onBlur={(e) => renameThread(selectedThread, e.target.value)} className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-sm" />
                    <select defaultValue={selectedThread.folder_id || ""} onChange={(e) => moveToFolder(selectedThread, e.target.value || null)} className="rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs">
                      <option value="">All</option>
                      {folders.map((f) => (<option key={f.id} value={f.id}>{f.name}</option>))}
                    </select>
                    <button onClick={() => toggleArchive(selectedThread, !selectedThread.archived)} className="rounded border border-neutral-700 px-2 py-1 text-xs">{selectedThread.archived ? "Unarchive" : "Archive"}</button>
                  </div>
                  <div className="max-h-[45vh] overflow-auto rounded border border-neutral-800 bg-neutral-950 p-2">
                    {messages.map((m) => (
                      <div key={m.id} className="mb-2">
                        <div className="text-xs text-neutral-500">{m.role}</div>
                        <div className="whitespace-pre-wrap text-sm text-neutral-200">{m.content}</div>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <div className="flex w-1/2 flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] text-neutral-400">Model</label>
                        {currentSource && (
                          <span className={`rounded-full px-2 py-0.5 text-[10px] ${currentSource === 'Remote' ? 'bg-cyan-600/20 text-cyan-300' : 'bg-emerald-600/20 text-emerald-300'}`}>
                            {currentSource === 'Remote' ? 'Remote' : 'Local'}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={model}
                          onChange={(e) => {
                            const v = e.target.value;
                            setModel(v);
                            try {
                              localStorage.setItem("chat.model", JSON.stringify(v));
                              if (selectedThread) localStorage.setItem(`chat.thread:${selectedThread.id}:model`, JSON.stringify(v));
                            } catch {}
                          }}
                          className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs"
                        >
                          {modelsRemote.length > 0 && (
                            <optgroup label="Remote (Paid)">
                              {modelsRemote.map((m) => (
                                <option key={`r-${m}`} value={m} className="bg-neutral-950">{m}</option>
                              ))}
                            </optgroup>
                          )}
                          {modelsLocal.length > 0 && (
                            <optgroup label="Local (Free)">
                              {modelsLocal.map((m) => (
                                <option key={`l-${m}`} value={m} className="bg-neutral-950">{m}</option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                        <button onClick={refreshModels} className="rounded border border-neutral-700 px-2 py-1 text-xs">Refresh</button>
                      </div>
                    </div>
                    <input value={compose} onChange={(e) => setCompose(e.target.value)} placeholder="Message…" className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-2 text-sm" />
                    <button onClick={sendMessage} disabled={isStreaming || !compose.trim() || !model.trim()} className="rounded bg-emerald-600 px-3 py-2 text-sm text-white disabled:opacity-60">Send</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
