// app/(provider-dashboard)/provider/models/page.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { fetchJson, withProviderAuth } from "@/lib/http";
import { GATEWAY_BASE } from "@/lib/env";

type ProviderSettings = { local_llm_dir: string | null };
type StorageInfo = { base: string; mount: string; total_bytes: number; free_bytes: number };
type ModelInstallResp = { ok: boolean; repo_id: string; target_dir: string; bytes: number };
type ModelTask = "generate" | "embed";
type ModelFormat = "hf" | "gguf";

type InstalledModelMeta = {
  repo_id?: string | null;
  task?: string | null;
  revision?: string | null;
  format?: string | null;
  installed_at?: string | null;
};

type InstalledModelItem = {
  name: string;
  path: string;
  bytes: number;
  meta?: InstalledModelMeta | null;
};

const LS_GATEWAY = "provider.models.gateway";
const LS_PROVIDER_KEY = "provider.models.providerKey";

function readStorage(key: string): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // ignore quota errors
  }
}

function normalizeBase(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return GATEWAY_BASE;
  return trimmed.replace(/\/$/, "");
}

export default function ProviderModelsPage() {
  const [gateway, setGateway] = useState<string>(() => readStorage(LS_GATEWAY) || GATEWAY_BASE);
  const [providerKey, setProviderKey] = useState<string>(
    () => readStorage(LS_PROVIDER_KEY)
      || (process.env.NEXT_PUBLIC_PROVIDER_KEY as string | undefined)
      || (process.env.NEXT_PUBLIC_DEV_PROVIDER_KEY as string | undefined)
      || "",
  );

  const [settings, setSettings] = useState<ProviderSettings>({ local_llm_dir: null });
  const [dirInput, setDirInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [storageLoading, setStorageLoading] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);

  // Installed models
  const [models, setModels] = useState<InstalledModelItem[] | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<InstalledModelItem | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchMsg, setLaunchMsg] = useState<string | null>(null);

  // Install form
  const [repoId, setRepoId] = useState("Qwen/Qwen3-Embedding-0.6B");
  const [revision, setRevision] = useState("");
  const [task, setTask] = useState<ModelTask>("embed");
  const [format, setFormat] = useState<ModelFormat>("hf");
  const [installing, setInstalling] = useState(false);
  const [installOut, setInstallOut] = useState<ModelInstallResp | null>(null);

  const normalizedGateway = normalizeBase(gateway);
  const hasProviderKey = Boolean(providerKey.trim());

  useEffect(() => {
    writeStorage(LS_GATEWAY, normalizedGateway);
  }, [normalizedGateway]);

  useEffect(() => {
    writeStorage(LS_PROVIDER_KEY, providerKey);
  }, [providerKey]);

  useEffect(() => {
    if (!hasProviderKey) {
      setSettings({ local_llm_dir: null });
      setDirInput("");
      setSettingsError("Add a provider key (X-Provider-Key) to load settings.");
      setSettingsLoading(false);
      return;
    }
    let cancelled = false;
    setSettingsLoading(true);
    setSettingsError(null);
    (async () => {
      const res = await fetchJson<ProviderSettings>("/v1/providers/settings", {
        base: normalizedGateway,
        headers: withProviderAuth({}, providerKey),
      });
      if (cancelled) return;
      if (res.ok && res.data) {
        setSettings(res.data);
        setDirInput(res.data.local_llm_dir ?? "");
      } else {
        setSettings({ local_llm_dir: null });
        const err = res.error?.message || res.rawText || `HTTP ${res.status}`;
        setSettingsError(err);
      }
      setSettingsLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [normalizedGateway, providerKey, hasProviderKey]);

  const loadStorage = useCallback(async (basePath: string) => {
    if (!basePath || !hasProviderKey) {
      setStorage(null);
      setStorageError(null);
      return;
    }
    setStorageLoading(true);
    setStorageError(null);
    const res = await fetchJson<StorageInfo>(`/v1/providers/storage?base=${encodeURIComponent(basePath)}`, {
      base: normalizedGateway,
      headers: withProviderAuth({}, providerKey),
    });
    if (res.ok && res.data) {
      setStorage(res.data);
    } else {
      setStorage(null);
      const err = res.error?.message || res.rawText || `HTTP ${res.status}`;
      setStorageError(err);
    }
    setStorageLoading(false);
  }, [normalizedGateway, providerKey, hasProviderKey]);

  useEffect(() => {
    if (!settings.local_llm_dir) {
      setStorage(null);
      setStorageError(null);
      setStorageLoading(false);
      setModels(null);
      setModelsError(null);
      setModelsLoading(false);
      return;
    }
    loadStorage(settings.local_llm_dir);
  }, [settings.local_llm_dir, loadStorage]);

  const loadModels = useCallback(async () => {
    if (!hasProviderKey) return;
    setModelsLoading(true);
    setModelsError(null);
    const res = await fetchJson<InstalledModelItem[]>(`/v1/providers/models`, {
      base: normalizedGateway,
      headers: withProviderAuth({}, providerKey),
    });
    if (res.ok && res.data) {
      setModels(res.data);
    } else {
      setModels(null);
      const err = res.error?.message || res.rawText || `HTTP ${res.status}`;
      setModelsError(err);
    }
    setModelsLoading(false);
  }, [normalizedGateway, providerKey, hasProviderKey]);

  useEffect(() => {
    if (!settings.local_llm_dir) return;
    loadModels();
  }, [settings.local_llm_dir, loadModels]);

  const curated = useMemo(() => ([
    { id: "Qwen/Qwen2.5-7B-Instruct", task: "generate" as ModelTask },
    { id: "Qwen/Qwen3-Embedding-0.6B", task: "embed" as ModelTask },
    { id: "BAAI/bge-m3", task: "embed" as ModelTask },
    { id: "Snowflake/snowflake-arctic-embed-l", task: "embed" as ModelTask },
    { id: "intfloat/e5-mistral-7b-instruct", task: "embed" as ModelTask },
  ]), []);

  function repoBasename(id: string) {
    const name = id.split("/").pop() || id;
    return name.replace(/[^A-Za-z0-9._-]+/g, "-");
  }

  async function saveDir() {
    if (!hasProviderKey) {
      setActionError("Enter a provider key first.");
      return;
    }
    const desired = dirInput.trim();
    if (!desired.startsWith("/")) {
      setActionError("Enter an absolute path (e.g. /models).");
      return;
    }
    setSaving(true);
    setActionError(null);
    const res = await fetchJson<ProviderSettings>("/v1/providers/settings", {
      base: normalizedGateway,
      method: "POST",
      headers: withProviderAuth({}, providerKey),
      body: { local_llm_dir: desired },
    });
    if (res.ok && res.data) {
      setSettings(res.data);
      setDirInput(res.data.local_llm_dir ?? desired);
    } else {
      const err = res.error?.message || res.rawText || `HTTP ${res.status}`;
      setActionError(err);
    }
    setSaving(false);
  }

  async function install() {
    if (!hasProviderKey) {
      setActionError("Enter a provider key first.");
      return;
    }
    const baseDir = settings.local_llm_dir?.trim();
    if (!baseDir) {
      setActionError("Save a default model folder before installing.");
      return;
    }
    setInstalling(true);
    setInstallOut(null);
    setActionError(null);
    const targetDir = `${baseDir.replace(/\/$/, "")}/${repoBasename(repoId)}`;
    const res = await fetchJson<ModelInstallResp>("/v1/providers/models/install", {
      base: normalizedGateway,
      method: "POST",
      headers: withProviderAuth({}, providerKey),
      body: {
        repo_id: repoId,
        task,
        revision: revision.trim() || undefined,
        format,
        target_dir: targetDir,
      },
    });
    if (res.ok && res.data) {
      setInstallOut(res.data);
      await loadStorage(baseDir);
      await loadModels();
    } else {
      const err = res.error?.message || res.rawText || `HTTP ${res.status}`;
      setActionError(err);
    }
    setInstalling(false);
  }

  const freeGB = storage ? (storage.free_bytes / 1e9).toFixed(1) : null;
  const totalGB = storage ? (storage.total_bytes / 1e9).toFixed(1) : null;

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ provider: "Provider Dashboard", models: "Models" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Models</h1>
          <p className="mt-2 max-w-3xl text-neutral-300">Set a default model folder, then install curated Hugging Face models to keep provider nodes aligned.</p>

          {/* Gateway connection */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Gateway connection</h2>
            <p className="mt-1 text-sm text-neutral-400">Requests are sent to the Gateway with your provider key. Defaults to the local dev Gateway.</p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-sm">Gateway base URL
                <input
                  value={gateway}
                  onChange={(e) => setGateway(e.target.value)}
                  placeholder="http://127.0.0.1:8787"
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
                />
              </label>
              <label className="text-sm">Provider key (X-Provider-Key)
                <input
                  value={providerKey}
                  onChange={(e) => setProviderKey(e.target.value)}
                  placeholder="sk_provider_dev_..."
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="mt-2 text-xs text-neutral-500">Values persist locally in this browser.</div>
          </div>

          {/* Default model folder */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-base font-semibold text-neutral-200">Default model folder</h2>
            <p className="mt-1 text-sm text-neutral-400">Persisted as LOCAL_LLM_DIR in provider settings.</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                value={dirInput}
                onChange={(e) => setDirInput(e.target.value)}
                placeholder="/models"
                className="flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-sm"
                disabled={!hasProviderKey || settingsLoading}
              />
              <button
                onClick={saveDir}
                disabled={!hasProviderKey || saving || settingsLoading}
                className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm text-neutral-100 transition hover:border-neutral-500 hover:bg-neutral-100/10 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
            {settingsLoading && <div className="mt-2 text-xs text-neutral-500">Loading settings…</div>}
            {settingsError && <div className="mt-2 rounded-md border border-amber-900 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">{settingsError}</div>}
            {storageLoading && !storage && !storageError && <div className="mt-2 text-xs text-neutral-500">Checking disk space…</div>}
            {storage && (
              <div className="mt-2 text-xs text-neutral-500">Disk {storage.mount}: free {freeGB} GB / {totalGB} GB</div>
            )}
            {storageError && <div className="mt-2 rounded-md border border-rose-900 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">{storageError}</div>}
          </div>

          {/* Install from Hugging Face */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <h2 className="text-base font-semibold text-neutral-200">Install from Hugging Face</h2>
              <select
                className="h-9 rounded-md border border-neutral-700 bg-neutral-950 px-2 text-sm"
                value={repoId}
                onChange={(e) => {
                  setRepoId(e.target.value);
                  const item = curated.find((c) => c.id === e.target.value);
                  if (item) setTask(item.task);
                }}
              >
                {curated.map((c) => (
                  <option key={c.id} value={c.id}>{c.id}</option>
                ))}
              </select>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="text-sm">Repo ID
                <input
                  value={repoId}
                  onChange={(e) => setRepoId(e.target.value)}
                  placeholder="org/name"
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="text-sm">Revision (optional)
                <input
                  value={revision}
                  onChange={(e) => setRevision(e.target.value)}
                  placeholder="main"
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 font-mono text-sm"
                />
              </label>
              <label className="text-sm">Task
                <select
                  value={task}
                  onChange={(e) => setTask(e.target.value as ModelTask)}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
                >
                  <option value="generate">Generate (LLM)</option>
                  <option value="embed">Embed (Embeddings)</option>
                </select>
              </label>
              <label className="text-sm">Format
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as ModelFormat)}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm"
                >
                  <option value="hf">HF repo</option>
                  <option value="gguf">GGUF</option>
                </select>
              </label>
            </div>
            <div className="mt-4 flex items-center gap-3">
              <button
                onClick={install}
                disabled={!hasProviderKey || installing || settingsLoading || !settings.local_llm_dir}
                className="rounded-lg border border-neutral-700 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-200 transition hover:border-cyan-600 hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {installing ? "Installing…" : "+ Install"}
              </button>
              {settings.local_llm_dir && (
                <button
                  onClick={() => settings.local_llm_dir && loadStorage(settings.local_llm_dir)}
                  disabled={!hasProviderKey || storageLoading}
                  className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-xs text-neutral-200 transition hover:border-neutral-500 hover:bg-neutral-100/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Refresh disk usage
                </button>
              )}
            </div>
            {installOut && (
              <div className="mt-3 rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-sm text-neutral-300">
                Installed <span className="font-medium">{installOut.repo_id}</span>
                <span> → </span>
                <code className="rounded bg-neutral-900 px-1.5 py-0.5 font-mono text-xs">{installOut.target_dir}</code>
                <span className="ml-2 text-xs text-neutral-500">{(installOut.bytes / 1e6).toFixed(1)} MB</span>
              </div>
            )}
            {actionError && (
              <div className="mt-3 rounded-lg border border-rose-900 bg-rose-950/30 p-3 text-sm text-rose-200">{actionError}</div>
            )}
            <div className="mt-2 text-xs text-neutral-500">Requires huggingface-cli in your node environment. Export HUGGINGFACE_HUB_TOKEN if the repo needs authentication.</div>
          </div>

          {/* Installed models list */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-neutral-200">Installed models</h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={loadModels}
                  disabled={!hasProviderKey || modelsLoading}
                  className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-xs text-neutral-200 transition hover:border-neutral-500 hover:bg-neutral-100/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Refresh
                </button>
                <button
                  onClick={async () => {
                    setLaunchMsg(null);
                    if (!selected) { setLaunchMsg("Select a model first."); return; }
                    if (!hasProviderKey) { setLaunchMsg("Enter a provider key first."); return; }
                    setLaunching(true);
                    const res = await fetchJson<{ ok: boolean; applied: boolean; command: string; base_url: string }>("/v1/providers/vllm/launch", {
                      base: normalizedGateway,
                      method: "POST",
                      headers: withProviderAuth({}, providerKey),
                      body: { model_path: selected.path },
                    });
                    if (res.ok && res.data) {
                      if (res.data.applied) {
                        setLaunchMsg(`vLLM relaunched with ${selected.name}. Base: ${res.data.base_url}`);
                      } else {
                        setLaunchMsg(`Run locally: ${res.data.command}`);
                      }
                    } else {
                      const err = res.error?.message || res.rawText || `HTTP ${res.status}`;
                      setLaunchMsg(err);
                    }
                    setLaunching(false);
                  }}
                  disabled={!hasProviderKey || modelsLoading || !selected || launching}
                  className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-xs text-neutral-200 transition hover:border-neutral-500 hover:bg-neutral-100/10 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {launching ? "Launching…" : "Launch in vLLM"}
                </button>
              </div>
            </div>
            {!settings.local_llm_dir && (
              <div className="mt-2 text-xs text-neutral-500">Set and save a default model folder to view installed models.</div>
            )}
            {modelsLoading && <div className="mt-3 text-sm text-neutral-400">Loading installed models…</div>}
            {modelsError && <div className="mt-3 rounded-md border border-rose-900 bg-rose-950/30 px-3 py-2 text-sm text-rose-200">{modelsError}</div>}
            {models && models.length === 0 && (
              <div className="mt-3 text-sm text-neutral-400">No models found in the folder.</div>
            )}
            {models && models.length > 0 && (
              <div className="mt-3 grid gap-2 md:grid-cols-2">
                <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
                  {models.map((m) => (
                    <button
                      key={m.path}
                      onClick={() => setSelected(m)}
                      className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-neutral-900 ${selected?.path === m.path ? "bg-neutral-900" : ""}`}
                    >
                      <div>
                        <div className="text-sm font-medium text-neutral-100">{m.name}</div>
                        <div className="text-xs text-neutral-500">{(m.bytes / 1e9).toFixed(2)} GB</div>
                      </div>
                      <div className="text-xs text-neutral-400">Details</div>
                    </button>
                  ))}
                </div>
                <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3">
                  {!selected && <div className="text-sm text-neutral-400">Select a model to view details.</div>}
                  {selected && (
                    <div className="space-y-2">
                      <div className="text-sm font-semibold text-neutral-100">{selected.name}</div>
                      <div className="text-xs text-neutral-400">{selected.path}</div>
                      <div className="text-xs text-neutral-500">Size: {(selected.bytes / 1e9).toFixed(2)} GB</div>
                      {selected.meta && (
                        <div className="mt-2 space-y-1 text-sm text-neutral-300">
                          {selected.meta.repo_id && (
                            <div>
                              Repo: <a className="underline text-cyan-300 hover:text-cyan-200" href={`https://huggingface.co/${selected.meta.repo_id}`} target="_blank" rel="noreferrer">{selected.meta.repo_id}</a>
                            </div>
                          )}
                          {selected.meta.task && <div>Task: <span className="text-neutral-200">{selected.meta.task}</span></div>}
                          {selected.meta.format && <div>Format: <span className="text-neutral-200">{selected.meta.format}</span></div>}
                          {selected.meta.revision && <div>Revision: <span className="text-neutral-200">{selected.meta.revision}</span></div>}
                          {selected.meta.installed_at && <div>Installed: <span className="text-neutral-200">{new Date(selected.meta.installed_at).toLocaleString()}</span></div>}
                        </div>
                      )}
                      {!selected.meta && (
                        <div className="mt-2 text-sm text-neutral-400">No metadata found for this model.</div>
                      )}
                      {launchMsg && (
                        <div className="mt-2 rounded-md border border-neutral-800 bg-neutral-900 px-3 py-2 text-xs text-neutral-300 break-all">{launchMsg}</div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* TEI note */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5 text-sm text-neutral-300">
            Serve embeddings with <span className="font-medium text-neutral-100">Text-Embeddings-Inference (TEI)</span> for peak throughput. The Gateway stays OpenAI-compatible regardless of your backend.
          </div>
        </div>
      </section>
    </main>
  );
}
