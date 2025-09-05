"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function VerifyInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">("idle");
  const [message, setMessage] = useState("");

  const token = useMemo(() => sp.get("token"), [sp]);
  const nextRef = useRef(sp.get("next") ?? "/provider");
  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("Missing token.");
      return;
    }
    (async () => {
      setStatus("verifying");
      try {
        const res = await fetch(`/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`);
        if (!res.ok) throw new Error(await res.text());
        setStatus("verified");
        router.replace(nextRef.current);
      } catch (err) {
        setStatus("error");
        setMessage((err as Error).message || "Invalid or expired magic link.");
      }
    })();
  }, [router, token]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Verifying magic link…</h1>
            <p className="mt-1 text-sm text-neutral-400">One moment while we sign you in.</p>
            <div className="mt-6 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
              Status:{" "}
              {status === "verifying" ? "Verifying…" : status === "verified" ? "Success! Redirecting…" : "Error"}
            </div>
            {message && (
              <div className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">
                {message}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

export default function MagicLinkVerifyPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-neutral-950 text-neutral-100"><section className="px-6 py-10 md:py-16"><div className="mx-auto w-full max-w-md"><div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6"><h1 className="text-2xl font-semibold tracking-tight">Verifying magic link…</h1><div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">Loading…</div></div></div></section></main>}>
      <VerifyInner />
    </Suspense>
  );
}

