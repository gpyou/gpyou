"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { GATEWAY_BASE, DEV_API_KEY } from "@/lib/env";
import { fetchJson } from "@/lib/http";
import Toast from "@/app/components/Toast";

const AUTO_MODEL_ID = "gpy/auto";
const AUTO_MODEL_LABEL = "Auto (Best value)";

type Folder = { id: string; name: string };
type Thread = { id: string; title: string; folder_id?: string | null; archived: boolean; created_at: string; last_message_at?: string | null };
type Message = { id: string; role: string; content: string; created_at: string };
type SearchHit = { thread_id: string; message_id: string; snippet: string; rank: number };
type BestValueInfo = { providerId?: string; modelId?: string };

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderMarkdown(md: string): string {
  // Escape first, then apply minimal markdown transforms.
  let text = escapeHtml(md || "");
  // Fenced code blocks ```lang\ncode\n```
  text = text.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (_m, lang, code) => {
    const language = String(lang || "").trim();
    return `<pre class=\"md-code-block rounded border border-neutral-800 bg-neutral-950 p-3 overflow-auto\"><code class=\"language-${language}\">${code}</code></pre>`;
  });
  // Inline code `code`
  text = text.replace(/`([^`]+)`/g, (_m, g1) => `<code class=\"md-inline-code rounded bg-neutral-900 px-1 py-0.5\">${g1}</code>`);
  // Bold **text**
  text = text.replace(/\*\*([^*]+)\*\*/g, (_m, g1) => `<strong>${g1}</strong>`);
  // Links [text](url)
  text = text.replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, (_m, label, url) => `<a href=\"${url}\" target=\"_blank\" rel=\"noopener noreferrer\" class=\"text-emerald-400 underline\">${label}</a>`);
  // Paragraphs: split by blank lines; within paragraphs, single newlines => <br/>
  const parts = text.split(/\n{2,}/);
  const html = parts
    .map((p) => `<p class=\"mb-3 leading-relaxed\">${p.replace(/\n/g, "<br/>")}</p>`)
    .join("");
  return html;
}

export default function ChatPage() {
  const [gatewayBase, setGatewayBase] = useState<string>(GATEWAY_BASE);
  const [apiKey, setApiKey] = useState<string>("");
  const [toast, setToast] = useState<{ message: string; variant?: "error" | "success" } | null>(null);

  const [balanceUsd, setBalanceUsd] = useState<number | null>(null);
  const [balanceBannerDismissed, setBalanceBannerDismissed] = useState(false);

  const [folders, setFolders] = useState<Folder[]>([]);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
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
  const composeRef = useRef<HTMLTextAreaElement | null>(null);
  const [model, setModel] = useState("");
  const [models, setModels] = useState<string[]>([]);
  const [modelsRemote, setModelsRemote] = useState<string[]>([]);
  const [modelsLocal, setModelsLocal] = useState<string[]>([]);
  const [hasAutoModel, setHasAutoModel] = useState(false);
  const [bestValueProviders, setBestValueProviders] = useState<Record<string, BestValueInfo>>({});
  const bestValueInfo = selectedThread ? bestValueProviders[selectedThread.id] : null;
  const currentSource = useMemo(() => {
    if (!model) return "";
    if (model === AUTO_MODEL_ID && hasAutoModel) return "Remote";
    if (modelsRemote.includes(model)) return "Remote";
    if (modelsLocal.includes(model)) return "Local";
    return "";
  }, [model, modelsRemote, modelsLocal, hasAutoModel]);
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  function updateBestValueForThread(threadId: string, info: BestValueInfo | null) {
    setBestValueProviders((prev) => {
      const existing = prev[threadId];
      if (!info || (!info.providerId && !info.modelId)) {
        if (!existing) return prev;
        const { [threadId]: _omit, ...rest } = prev;
        return rest;
      }
      if (
        existing &&
        existing.providerId === info.providerId &&
        existing.modelId === info.modelId
      ) {
        return prev;
      }
      return { ...prev, [threadId]: info };
    });
  }

  function persistModelSelection(value: string, opts?: { persistGlobal?: boolean; persistThread?: boolean; threadId?: string }) {
    setModel((prev) => (prev === value ? prev : value));
    if (typeof window === "undefined") return;
    try {
      if (opts?.persistGlobal !== false) {
        localStorage.setItem("chat.model", JSON.stringify(value));
      }
      const threadId = opts?.threadId || selectedThread?.id;
      if (threadId && opts?.persistThread !== false) {
        localStorage.setItem(`chat.thread:${threadId}:model`, JSON.stringify(value));
      }
    } catch {}
  }

  const showToast = useCallback((message: string, variant: "error" | "success" = "error") => {
    setToast({ message, variant });
  }, []);

  const balanceDepleted = balanceUsd !== null && balanceUsd <= 0;
  const showBalanceBanner = balanceDepleted && !balanceBannerDismissed;
  useEffect(() => {
    if (!balanceDepleted) {
      setBalanceBannerDismissed(false);
    }
  }, [balanceDepleted]);

  const handleAuthStatus = useCallback(
    (status: number) => {
      if (status === 401) {
        showToast("Your API key is missing or invalid. Open Admin settings to add a key.");
        return true;
      }
      if (status === 403) {
        showToast("Your API key is not authorized for chat. Check your Admin settings.");
        return true;
      }
      if (status === 402) {
        showToast("You're out of credits. Add funds in Admin settings to continue.");
        setBalanceUsd(0);
        setBalanceBannerDismissed(false);
        return true;
      }
      return false;
    },
    [showToast]
  );

  const hasApiKey = !!apiKey?.trim();

  const handleJsonError = useCallback(
    (res: { ok: boolean; status: number; error?: any }, fallback: string) => {
      if (res.ok) return true;
      if (handleAuthStatus(res.status)) return false;
      const message =
        typeof res.error === "string"
          ? res.error
          : res.error?.message || res.error?.error || fallback;
      showToast(message || fallback);
      return false;
    },
    [handleAuthStatus, showToast]
  );

  const openAdminSettings = useCallback(() => {
    if (typeof window === "undefined") return;
    const w = window as typeof window & { openAdminSettings?: () => void };
    let handled = false;
    if (typeof w.openAdminSettings === "function") {
      try {
        w.openAdminSettings();
        handled = true;
      } catch {}
    }
    const event = new CustomEvent("gpy:admin-settings:open", { cancelable: true });
    if (window.dispatchEvent(event) === false) {
      handled = true;
    }
    if (!handled) {
      try {
        window.open("/admin", "_blank");
      } catch {
        window.location.href = "/admin";
      }
    }
  }, []);

  const refreshBalance = useCallback(async () => {
    if (!hasApiKey || !gatewayBase) {
      setBalanceUsd(null);
      return;
    }
    const res = await fetchJson<{ balance_usd?: number; balanceUsd?: number; balance_credits?: number }>("/v1/billing/balance", {
      base: gatewayBase,
      // Balance endpoint requires session cookie; include credentials if present and avoid API header
      credentials: "include",
    });
    if (!res.ok) {
      // If not signed in (401/403), silently ignore and keep balance null.
      if (res.status === 401 || res.status === 403) {
        setBalanceUsd(null);
        return;
      }
      handleAuthStatus(res.status);
      return;
    }
    if (res.data) {
      const rawUsd =
        res.data.balance_usd ?? res.data.balanceUsd ?? (typeof res.data === "number" ? res.data : undefined) ?? 0;
      const usd = Number.isFinite(Number(rawUsd)) ? Number(rawUsd) : 0;
      setBalanceUsd(usd);
      if (usd > 0) {
        setBalanceBannerDismissed(false);
      }
    }
  }, [apiKey, gatewayBase, handleAuthStatus, hasApiKey]);

  const syncAdminSettings = useCallback(() => {
    if (typeof window === "undefined") return;
    try {
      const rawKey = window.localStorage.getItem("admin.apiKey");
      const parsedKey = rawKey ? JSON.parse(rawKey) : "";
      const fallbackKey = DEV_API_KEY || "";
      const nextKey = (parsedKey || fallbackKey || "").toString();
      setApiKey((prev) => (prev === nextKey ? prev : nextKey));
    } catch {
      const fallbackKey = (DEV_API_KEY || "").toString();
      setApiKey((prev) => (prev === fallbackKey ? prev : fallbackKey));
    }
    try {
      const rawGateway = window.localStorage.getItem("admin.gateway");
      const parsedGateway = rawGateway ? JSON.parse(rawGateway) : "";
      const fallbackGateway = (GATEWAY_BASE || "").toString();
      const nextGateway = (parsedGateway || fallbackGateway || "").toString();
      setGatewayBase((prev) => (prev === nextGateway ? prev : nextGateway));
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const storage = window.localStorage;
    const originalSetItem = storage.setItem.bind(storage);
    const originalRemoveItem = storage.removeItem.bind(storage);

    const sync = () => {
      syncAdminSettings();
    };

    sync();

    const onStorage = (e: StorageEvent) => {
      if (!e.key || e.key === "admin.apiKey" || e.key === "admin.gateway") {
        sync();
      }
    };
    const onFocus = () => sync();
    const onVisibility = () => {
      if (document.visibilityState === "visible") sync();
    };
    const onAdminSettingsUpdated = () => sync();

    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("gpy:admin-settings:updated", onAdminSettingsUpdated as EventListener);

    storage.setItem = ((key: string, value: string) => {
      originalSetItem(key, value);
      if (key === "admin.apiKey" || key === "admin.gateway") {
        sync();
        window.dispatchEvent(new CustomEvent("gpy:admin-settings:updated", { detail: { key, value } }));
      }
    }) as typeof storage.setItem;

    storage.removeItem = ((key: string) => {
      originalRemoveItem(key);
      if (key === "admin.apiKey" || key === "admin.gateway") {
        sync();
        window.dispatchEvent(new CustomEvent("gpy:admin-settings:updated", { detail: { key } }));
      }
    }) as typeof storage.removeItem;

    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("gpy:admin-settings:updated", onAdminSettingsUpdated as EventListener);
      storage.setItem = originalSetItem;
      storage.removeItem = originalRemoveItem;
    };
  }, [syncAdminSettings]);

  useEffect(() => {
    if (!hasApiKey) {
      setBalanceUsd(null);
      setBalanceBannerDismissed(false);
      return;
    }
    refreshBalance();
  }, [hasApiKey, refreshBalance]);

  // Load remote + local models for dropdown
  async function refreshModels() {
    const base = gatewayBase.replace(/\/$/, "");
    let remote: string[] = [];
    try {
      const url = `${base}/v1/pricing/models`;
      const r = await fetch(url, { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined });
      if (!r.ok) {
        if (handleAuthStatus(r.status)) {
          remote = [];
        } else {
          const text = await r.text().catch(() => "");
          if (text) showToast(text);
        }
      } else {
        const j = await r.json();
        const entries: any[] = Array.isArray(j?.models) ? j.models : [];
        const live = entries.filter((e) => e && typeof e.modelId === "string" && typeof e.ttlSecs === "number" && e.ttlSecs > 0);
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
    const uniqueRemote = Array.from(new Set(remote));
    const uniqueLocal = Array.from(new Set(local));
    const autoPresent = uniqueRemote.includes(AUTO_MODEL_ID) || uniqueLocal.includes(AUTO_MODEL_ID);
    const filteredRemote = uniqueRemote.filter((id) => id !== AUTO_MODEL_ID).sort();
    const filteredLocal = uniqueLocal.filter((id) => id !== AUTO_MODEL_ID).sort();
    setHasAutoModel(autoPresent);
    setModelsRemote(filteredRemote);
    setModelsLocal(filteredLocal);
    const mergedOrder: string[] = [];
    const seen = new Set<string>();
    if (autoPresent) {
      mergedOrder.push(AUTO_MODEL_ID);
      seen.add(AUTO_MODEL_ID);
    }
    for (const list of [filteredRemote, filteredLocal]) {
      for (const id of list) {
        if (!seen.has(id)) {
          mergedOrder.push(id);
          seen.add(id);
        }
      }
    }
    setModels(mergedOrder);
    // Restore persisted model if present
    try {
      const raw = localStorage.getItem("chat.model");
      const saved = raw ? JSON.parse(raw) : "";
      const candidate = saved && mergedOrder.includes(saved)
        ? saved
        : mergedOrder.includes(model)
          ? model
          : mergedOrder[0] || "";
      if (candidate) {
        persistModelSelection(candidate, { persistThread: false });
      } else {
        setModel("");
      }
    } catch {
      if (!model && mergedOrder.length) {
        persistModelSelection(mergedOrder[0], { persistThread: false });
      }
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
      if (saved && models.includes(saved)) {
        setModel((prev) => (prev === saved ? prev : saved));
        return;
      }
      const globalRaw = localStorage.getItem("chat.model");
      const globalSaved = globalRaw ? JSON.parse(globalRaw) : "";
      if (globalSaved && models.includes(globalSaved)) {
        persistModelSelection(globalSaved, { persistGlobal: false, threadId: selectedThread.id });
        return;
      }
    } catch {}
    if (models.length) {
      persistModelSelection(models[0], { persistGlobal: false, threadId: selectedThread.id });
    }
  }, [selectedThread, models]);

  useEffect(() => {
    if (model !== AUTO_MODEL_ID && selectedThread) {
      updateBestValueForThread(selectedThread.id, null);
    }
  }, [model, selectedThread]);

  async function loadFolders() {
    if (!hasApiKey) return;
    const res = await fetchJson<Folder[]>("/v1/chat/folders", { base: gatewayBase, headers: { Authorization: `Bearer ${apiKey}` } });
    if (!handleJsonError(res, "Failed to load folders.")) return;
    if (res.data) setFolders(res.data);
  }
  async function newFolder() {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to manage folders.");
      return;
    }
    const name = prompt("Folder name");
    if (!name || !name.trim()) return;
    const res = await fetchJson<Folder>("/v1/chat/folders", { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { name } });
    if (!handleJsonError(res, "Failed to create folder.")) return;
    if (res.data) {
      const folder = res.data;
      setFolders([...folders, folder]);
    }
  }
  async function renameFolder(f: Folder) {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to rename folders.");
      return;
    }
    const name = prompt("Rename folder", f.name);
    if (!name || !name.trim()) return;
    const res = await fetchJson<Folder>(`/v1/chat/folders/${f.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { name } });
    if (!handleJsonError(res, "Failed to rename folder.")) return;
    if (res.data) {
      const folder = res.data;
      setFolders(folders.map((x) => (x.id === f.id ? folder : x)));
    }
  }
  async function deleteFolder(f: Folder) {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to manage folders.");
      return;
    }
    if (!confirm(`Delete folder "${f.name}"? Threads will be moved to All.`)) return;
    const res = await fetchJson(`/v1/chat/folders/${f.id}`, { base: gatewayBase, method: "DELETE", headers: { Authorization: `Bearer ${apiKey}` } });
    if (!handleJsonError(res, "Failed to delete folder.")) return;
    setFolders(folders.filter((x) => x.id !== f.id));
    if (selectedFolder === f.id) setSelectedFolder(null);
  }
  async function loadThreads(folder?: string | null) {
    if (!hasApiKey) return;
    const q = new URLSearchParams();
    if (folder) q.set("folder_id", folder);
    const path = `/v1/chat/threads${q.toString() ? `?${q}` : ""}`;
    const res = await fetchJson<Thread[]>(path, { base: gatewayBase, headers: { Authorization: `Bearer ${apiKey}` } });
    if (!handleJsonError(res, "Failed to load threads.")) return;
    if (res.data) setThreads(res.data);
  }
  async function loadMessages(t: Thread) {
    if (!hasApiKey) return;
    const res = await fetchJson<Message[]>(`/v1/chat/threads/${t.id}/messages`, { base: gatewayBase, headers: { Authorization: `Bearer ${apiKey}` } });
    if (!handleJsonError(res, "Failed to load messages.")) return;
    if (res.data) setMessages(res.data);
  }

  useEffect(() => {
    if (!hasApiKey) {
      setFolders([]);
      setThreads([]);
      setMessages([]);
      setSelectedThread(null);
      setBestValueProviders({});
      return;
    }
    loadFolders();
    loadThreads(selectedFolder);
  }, [hasApiKey, gatewayBase, selectedFolder]);

  async function createThread(): Promise<Thread | null> {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to start a chat.");
      return null;
    }
    const res = await fetchJson<Thread>("/v1/chat/threads", { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: {} });
    if (!handleJsonError(res, "Failed to create thread.")) return null;
    if (res.data) {
      const thread = res.data;
      setThreads([thread, ...threads]);
      setSelectedThread(thread);
      setMessages([]);
      if (models.length) {
        const defaultModel = models.includes(AUTO_MODEL_ID) ? AUTO_MODEL_ID : models[0];
        persistModelSelection(defaultModel, { threadId: thread.id });
      }
      return thread;
    }
    return null;
  }

  async function startWithPrompt(prompt: string) {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to start chatting.");
      return;
    }
    const thread = await createThread();
    if (!thread) return;
    // Wait a tick for state to propagate; then set compose
    setTimeout(() => {
      setCompose(prompt);
      if (composeRef.current) {
        composeRef.current.style.height = "auto";
        composeRef.current.style.height = Math.min(200, composeRef.current.scrollHeight) + "px";
      }
    }, 0);
  }

  async function renameThread(t: Thread, title: string) {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to rename threads.");
      return;
    }
    const res = await fetchJson<Thread>(`/v1/chat/threads/${t.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { title } });
    if (!handleJsonError(res, "Failed to rename thread.")) return;
    if (res.data) {
      const thread = res.data;
      setThreads(threads.map((x) => (x.id === t.id ? thread : x)));
      setSelectedThread(thread);
    }
  }

  async function toggleArchive(t: Thread, archived: boolean) {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to manage threads.");
      return;
    }
    const res = await fetchJson<Thread>(`/v1/chat/threads/${t.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { archived } });
    if (!handleJsonError(res, archived ? "Failed to archive thread." : "Failed to unarchive thread.")) return;
    loadThreads(selectedFolder);
  }

  async function moveToFolder(t: Thread, folder_id: string | null) {
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to move threads.");
      return;
    }
    const res = await fetchJson<Thread>(`/v1/chat/threads/${t.id}`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { folder_id } });
    if (!handleJsonError(res, "Failed to move thread.")) return;
    loadThreads(selectedFolder);
  }

  function scrollToBottomSoon() {
    requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    });
  }

  useEffect(() => { scrollToBottomSoon(); }, [messages]);

  function onComposeInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    setCompose(e.target.value);
    const el = composeRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(200, el.scrollHeight) + "px";
    }
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  async function sendMessage() {
    if (!selectedThread || !compose.trim()) return;
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to send messages.");
      return;
    }
    if (!model.trim()) {
      showToast("Select a model before sending.");
      return;
    }
    if (balanceDepleted && currentSource !== "Local") {
      showToast("Add credits or switch to a local model to send messages.");
      setBalanceBannerDismissed(false);
      return;
    }
    const activeThread = selectedThread;
    const userContent = compose;
    const priorMessages = messages;
    const userRes = await fetchJson(`/v1/chat/threads/${activeThread.id}/messages`, {
      base: gatewayBase,
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: { role: "user", content: userContent },
    });
    if (!handleJsonError(userRes, "Failed to send message.")) return;
    setCompose("");
    if (composeRef.current) { composeRef.current.style.height = "auto"; }
    await loadMessages(activeThread);
    const msgs = priorMessages
      .concat([{ id: "", role: "user", content: userContent, created_at: new Date().toISOString() }])
      .map((m) => ({ role: m.role, content: m.content }));
    setIsStreaming(true);
    try {
      const url = `${gatewayBase.replace(/\/$/, "")}/v1/chat/completions`;
      const controller = new AbortController();
      abortRef.current = controller;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, Accept: "text/event-stream, application/json" },
        body: JSON.stringify({ model, stream: true, messages: msgs, max_tokens: 512 }),
        signal: controller.signal,
      });
      // Helper: fallback to non-stream + concrete model when Auto isn't available or scheduler is missing
      const tryFallbackOnce = async (): Promise<string> => {
        // Choose a concrete model if Auto is selected
        const fallback = model !== AUTO_MODEL_ID
          ? model
          : (modelsLocal[0] || modelsRemote[0] || model);
        const resp2 = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
          body: JSON.stringify({ model: fallback, stream: false, messages: msgs, max_tokens: 512 }),
          signal: controller.signal,
        });
        if (!resp2.ok) {
          const text2 = await resp2.text().catch(() => "");
          throw new Error(text2 || `Fallback failed (${resp2.status})`);
        }
        // Non-stream JSON success
        const j = await resp2.json().catch(() => null);
        const assistantText = j?.choices?.[0]?.message?.content || "";
        // Update resolved info if provided
        const providerId2 = resp2.headers.get("GPY-Provider-ID") || undefined;
        const providerModelId2 = resp2.headers.get("GPY-Model-ID") || undefined;
        if (model === AUTO_MODEL_ID && (providerId2 || providerModelId2)) {
          updateBestValueForThread(activeThread.id, { providerId: providerId2, modelId: providerModelId2 });
        }
        if (assistantText) {
          const persistAssistant2 = await fetchJson(`/v1/chat/threads/${activeThread.id}/messages`, {
            base: gatewayBase,
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}` },
            body: { role: "assistant", content: assistantText },
          });
          handleJsonError(persistAssistant2, "Failed to save assistant reply.");
          await loadMessages(activeThread);
        }
        return assistantText;
      };

      if (!resp.ok) {
        if (handleAuthStatus(resp.status)) {
          return;
        }
        const text = await resp.text().catch(() => "");
        // Auto fallback for common scheduler/model errors
        if (
          model === AUTO_MODEL_ID &&
          (resp.status === 404 || /does not exist|scheduler required/i.test(text))
        ) {
          try {
            await tryFallbackOnce();
          } catch (e: any) {
            showToast(e?.message || String(e) || "Failed to generate a response.");
          }
          return;
        }
        showToast(text || "Failed to generate a response.");
        return;
      }
      updateBestValueForThread(activeThread.id, null);
      const providerId = resp.headers.get("GPY-Provider-ID") || undefined;
      const providerModelId = resp.headers.get("GPY-Model-ID") || undefined;
      if (model === AUTO_MODEL_ID && (providerId || providerModelId)) {
        updateBestValueForThread(activeThread.id, { providerId, modelId: providerModelId });
      }
      // Decide streaming vs JSON based on content-type
      const ct = resp.headers.get("content-type") || "";
      const isSSE = /text\/event-stream/i.test(ct);
      // Accumulate assistant text and persist when done; update UI incrementally
      let assistant = "";
      const tempId = `__temp__${Date.now()}`;
      let savedAssistant = false;
      if (!isSSE) {
        const j = await resp.json().catch(() => null);
        assistant = j?.choices?.[0]?.message?.content || "";
      } else {
        // Show a temporary assistant bubble while streaming
        setMessages((prev) => (
          prev.concat([{ id: tempId, role: "assistant", content: "", created_at: new Date().toISOString() }])
        ));
        if (!resp.body) {
          showToast("Streaming response missing body.");
          return;
        }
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
            // Update the temporary assistant message incrementally
            setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, content: assistant } : m)));
          }
          scrollToBottomSoon();
        }
      }
      if (assistant) {
        const persistAssistant = await fetchJson(`/v1/chat/threads/${activeThread.id}/messages`, {
          base: gatewayBase,
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}` },
          body: { role: "assistant", content: assistant },
        });
        if (!handleJsonError(persistAssistant, "Failed to save assistant reply.")) return;
        savedAssistant = true;
        await loadMessages(activeThread);
      }
      await refreshBalance();
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
      // If streaming was canceled or failed before saving, remove the temporary bubble
      setMessages((prev) => prev.filter((m) => !m.id.startsWith("__temp__")));
    }
  }

  async function runSearch() {
    if (!searchQ.trim()) { setHits(null); return; }
    if (!hasApiKey) {
      showToast("Add an API key in Admin settings to search messages.");
      return;
    }
    const res = await fetchJson<SearchHit[]>(`/v1/chat/search`, { base: gatewayBase, method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: { q: searchQ, limit: 50 } });
    if (!handleJsonError(res, "Search failed.")) return;
    if (res.data) setHits(res.data);
  }

  const visibleThreads = useMemo(() => threads, [threads]);
  const sendDisabled = !compose.trim() || !model.trim() || !hasApiKey || (balanceDepleted && currentSource !== "Local");

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-8 md:py-12">
        <div className="mx-auto max-w-6xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  className="md:hidden rounded border border-neutral-800 px-2 py-1 text-xs"
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open sidebar"
                >
                  Menu
                </button>
                <h1 className="text-3xl font-semibold tracking-tight">Chat</h1>
              </div>
              <div className="flex items-center gap-2 text-xs text-neutral-400">
                <span>Gateway:</span>
                <code className="rounded bg-neutral-900 px-2 py-1 text-[11px] text-neutral-300">{gatewayBase || ""}</code>
              </div>
            </div>
          {showBalanceBanner && (
            <div className="mt-4 flex flex-col gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100 md:flex-row md:items-center md:justify-between">
              <div>
                <div className="font-semibold text-amber-200">You’re out of credits</div>
                <p className="mt-1 max-w-2xl text-amber-100/90">
                  Add funds in Admin settings or switch to a local model to continue using paid chat models.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  onClick={openAdminSettings}
                  className="rounded bg-amber-500 px-3 py-1.5 text-sm font-medium text-amber-950 transition hover:bg-amber-400"
                >
                  Open admin settings
                </button>
                <button
                  onClick={() => setBalanceBannerDismissed(true)}
                  className="rounded border border-amber-500/60 px-3 py-1.5 text-sm text-amber-100 transition hover:bg-amber-500/20"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Folders</div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={newFolder}
                    disabled={!hasApiKey}
                    className="rounded border border-neutral-700 px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    New folder
                  </button>
                  <button
                    onClick={createThread}
                    disabled={!hasApiKey}
                    className="rounded border border-neutral-700 px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    New chat
                  </button>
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
                <button
                  onClick={runSearch}
                  disabled={!hasApiKey}
                  className="mt-2 w-full rounded border border-neutral-700 px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Search
                </button>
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
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="break-all text-sm font-medium text-neutral-100">{t.title}</div>
                        <div className="truncate text-[12px] text-neutral-500">{t.last_message_at ? new Date(t.last_message_at).toLocaleString() : new Date(t.created_at).toLocaleString()}</div>
                      </div>
                      {t.archived && <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300">Archived</span>}
                    </div>
                  </button>
                ))}
                {!visibleThreads.length && <div className="p-3 text-sm text-neutral-400">No threads</div>}
              </div>
            </div>
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              {!selectedThread && (
                <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 text-center">
                  {hasApiKey ? (
                    <>
                      <div>
                        <div className="text-xl font-semibold">Start a new chat</div>
                        <div className="mt-1 text-sm text-neutral-400">Pick a model and ask anything.</div>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        {["Summarize this text", "Explain a concept", "Write a SQL query", "Help me debug code"].map((s) => (
                          <button
                            key={s}
                            onClick={() => startWithPrompt(s + ": ")}
                            className="rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-sm hover:bg-neutral-800"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                      <button
                        onClick={createThread}
                        className="rounded bg-emerald-600 px-3 py-2 text-sm text-white"
                      >
                        New chat
                      </button>
                    </>
                  ) : (
                    <div className="flex flex-col items-center gap-3">
                      <div className="text-xl font-semibold">Connect your API key</div>
                      <p className="max-w-sm text-sm text-neutral-400">
                        Add a GPYou API key in Admin settings to unlock chat, save threads, and use remote models.
                      </p>
                      <button
                        onClick={openAdminSettings}
                        className="rounded bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-500"
                      >
                        Open admin settings
                      </button>
                    </div>
                  )}
                </div>
              )}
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
                  <div className="h-[calc(100vh-260px)] md:h-[calc(100vh-320px)] overflow-auto rounded border border-neutral-800 bg-neutral-950 p-2">
                    {messages.map((m) => {
                      const isUser = m.role === "user";
                      const isAssistant = m.role === "assistant";
                      return (
                        <div key={m.id} className={`mb-3 flex ${isUser ? "justify-end" : "justify-start"}`}>
                          <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${isUser ? "bg-emerald-700/25 text-emerald-100" : "bg-neutral-800 text-neutral-100"}`}>
                            <div className="mb-1 text-[11px] uppercase tracking-wide text-neutral-400">{m.role}</div>
                            {isAssistant ? (
                              <div
                                className="prose prose-invert max-w-none prose-pre:my-2 prose-pre:bg-neutral-950 prose-pre:border prose-pre:border-neutral-800 prose-pre:rounded"
                                dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(renderMarkdown(m.content), { ADD_ATTR: ["class"] }) }}
                              />
                            ) : (
                              <div className="whitespace-pre-wrap">{m.content}</div>
                            )}
                            {isAssistant && (
                              <div className="mt-2 text-right">
                                <button
                                  aria-label="Copy message"
                                  onClick={() => navigator.clipboard?.writeText(m.content)}
                                  className="rounded border border-neutral-700 px-2 py-0.5 text-[11px] text-neutral-300 hover:bg-neutral-900"
                                >
                                  Copy
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>
                  <div className="flex flex-col gap-2">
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
                            persistModelSelection(v);
                            if (selectedThread) updateBestValueForThread(selectedThread.id, null);
                          }}
                          className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs"
                        >
                          {hasAutoModel && (
                            <optgroup label="Auto">
                              <option value={AUTO_MODEL_ID} className="bg-neutral-950">
                                {AUTO_MODEL_LABEL}
                              </option>
                            </optgroup>
                          )}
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
                      {model === AUTO_MODEL_ID && bestValueInfo && (bestValueInfo.modelId || bestValueInfo.providerId) && (
                        <div className="text-[11px] text-neutral-400">
                          <span className="text-neutral-300">Best value provider:</span>{" "}
                          <span className="text-neutral-200">
                            {[bestValueInfo.modelId, bestValueInfo.providerId ? `Provider ${bestValueInfo.providerId.length > 8 ? `${bestValueInfo.providerId.slice(0, 8)}…` : bestValueInfo.providerId}` : null]
                              .filter(Boolean)
                              .join(" • ")}
                          </span>
                        </div>
                      )}
                    </div>
                    {/* Resolved model hint near composer for clarity */}
                    {model === AUTO_MODEL_ID && bestValueInfo?.modelId && (
                      <div className="text-[11px] text-neutral-400">
                        Using model: <span className="text-neutral-200">{bestValueInfo.modelId}</span>
                      </div>
                    )}
                    <div className="flex items-end gap-2">
                      <textarea
                        ref={composeRef}
                        value={compose}
                        onChange={onComposeInput}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            if (!sendDisabled) sendMessage();
                          }
                        }}
                        rows={1}
                        placeholder="Message… (Shift+Enter for newline)"
                        className="max-h-48 w-full resize-none rounded border border-neutral-800 bg-neutral-950 px-2 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-emerald-600/40"
                      />
                      {isStreaming ? (
                        <button onClick={stopStreaming} className="rounded bg-rose-700 px-3 py-2 text-sm text-white">Stop</button>
                      ) : (
                        <button
                          onClick={sendMessage}
                          disabled={sendDisabled}
                          className="rounded bg-emerald-600 px-3 py-2 text-sm text-white disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          Send
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
      {/* Mobile: floating new chat button */}
      <button
        onClick={createThread}
        className="fixed bottom-6 right-6 z-30 md:hidden rounded-full bg-emerald-600 px-4 py-3 text-sm font-medium text-white shadow-lg"
      >
        New
      </button>
      {toast && (
        <Toast message={toast.message} variant={toast.variant} onDismiss={() => setToast(null)} />
      )}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[86%] max-w-sm overflow-auto border-r border-neutral-800 bg-neutral-950 p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-semibold">Navigation</div>
              <button onClick={() => setSidebarOpen(false)} className="rounded border border-neutral-700 px-2 py-1 text-xs">Close</button>
            </div>
            {/* Folders */}
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Folders</div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={newFolder}
                    disabled={!hasApiKey}
                    className="rounded border border-neutral-700 px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    New folder
                  </button>
                  <button
                    onClick={createThread}
                    disabled={!hasApiKey}
                    className="rounded border border-neutral-700 px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    New chat
                  </button>
                </div>
              </div>
              <div className="mt-2 space-y-1 text-sm">
                <button onClick={() => { setSelectedFolder(null); setSidebarOpen(false); }} className={`block w-full text-left rounded px-2 py-1 ${selectedFolder ? "text-neutral-300" : "bg-neutral-800"}`}>All</button>
                {folders.map((f) => (
                  <div key={f.id} className="flex items-center gap-2">
                    <button onClick={() => { setSelectedFolder(f.id); setSidebarOpen(false); }} className={`block w-full text-left rounded px-2 py-1 ${selectedFolder === f.id ? "bg-neutral-800" : "text-neutral-300"}`}>{f.name}</button>
                    <button onClick={() => renameFolder(f)} className="rounded border border-neutral-700 px-1.5 py-0.5 text-[10px]">Rename</button>
                    <button onClick={() => deleteFolder(f)} className="rounded border border-rose-900 bg-rose-900/20 px-1.5 py-0.5 text-[10px] text-rose-200">Delete</button>
                  </div>
                ))}
              </div>
              <div className="mt-3">
                <input value={searchQ} onChange={(e) => setSearchQ(e.target.value)} placeholder="Search messages…" className="w-full rounded border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs" />
                <button
                  onClick={runSearch}
                  disabled={!hasApiKey}
                  className="mt-2 w-full rounded border border-neutral-700 px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Search
                </button>
              </div>
            </div>
            {/* Threads */}
            <div className="mt-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold">Threads</div>
              </div>
              <div className="mt-2 divide-y divide-neutral-800 rounded-lg border border-neutral-800">
                {visibleThreads.map((t) => (
                  <button key={t.id} onClick={async () => { setSelectedThread(t); await loadMessages(t); setSidebarOpen(false); }} className={`w-full px-3 py-2 text-left hover:bg-neutral-900 ${selectedThread?.id === t.id ? "bg-neutral-900" : ""}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="break-all text-sm font-medium text-neutral-100">{t.title}</div>
                        <div className="truncate text-[12px] text-neutral-500">{t.last_message_at ? new Date(t.last_message_at).toLocaleString() : new Date(t.created_at).toLocaleString()}</div>
                      </div>
                      {t.archived && <span className="rounded-full bg-neutral-800 px-2 py-0.5 text-[10px] text-neutral-300">Archived</span>}
                    </div>
                  </button>
                ))}
                {!visibleThreads.length && <div className="p-3 text-sm text-neutral-400">No threads</div>}
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
