"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../../components/AuthContext";
import { GATEWAY_BASE } from "@/lib/env";
import Toast from "../../../components/Toast";

export default function DevLoginPage() {
  const router = useRouter();
  const { refreshUser } = useAuth();
  const [key, setKey] = useState("");
  const [state, setState] = useState<"idle" | "loading">("idle");
  const [toast, setToast] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState("loading");
    try {
      const res = await fetch(`${GATEWAY_BASE}/api/auth/dev-login`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        credentials: "include",
      });
      if (!res.ok) throw new Error(await res.text());
      try { document.cookie = "dev_ok=1; Max-Age=604800; Path=/"; } catch {}
      await refreshUser();
      router.replace("/dashboard");
    } catch (err) {
      setToast((err as Error).message || "Sign in failed.");
    } finally {
      setState("idle");
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Dev login</h1>
            <form className="mt-4 space-y-4" onSubmit={onSubmit}>
              <div>
                <label className="text-sm text-neutral-300">Master key</label>
                <input
                  type="password"
                  required
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                />
              </div>
              <button
                type="submit"
                disabled={state === "loading"}
                className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60"
              >
                {state === "loading" ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </div>
        </div>
      </section>
      <Toast message={toast} onDismiss={() => setToast("")} />
    </main>
  );
}
