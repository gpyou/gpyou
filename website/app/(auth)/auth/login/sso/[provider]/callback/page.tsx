"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";

export default function SsoCallbackPage() {
  const { provider } = useParams<{ provider: string }>();
  const router = useRouter();
  const sp = useSearchParams();

  const [status, setStatus] = useState<"checking" | "ok" | "error">("checking");
  const [error, setError] = useState<string>("");

  useEffect(() => {
    (async () => {
      try {
        const code = sp.get("code");
        const state = sp.get("state");
        if (!code || !state) throw new Error("Missing parameters.");

        // TODO: Exchange code for user session
        // const res = await fetch(`/api/auth/sso/callback?provider=${provider}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, state }) });
        // if (!res.ok) throw new Error(await res.text());
        await new Promise((r) => setTimeout(r, 600)); // mock

        setStatus("ok");
        const next = sp.get("next") ?? "/provider";
        router.replace(next);
      } catch (err) {
        setError((err as Error).message || "SSO sign-in failed.");
        setStatus("error");
      }
    })();
  }, [provider, router, sp]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Connecting {String(provider).toUpperCase()}…</h1>
            <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
              {status === "checking" ? "Finalizing sign-in…" : status === "ok" ? "Success! Redirecting…" : "There was a problem."}
            </div>
            {error && <div className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">{error}</div>}
          </div>
        </div>
      </section>
    </main>
  );
}
