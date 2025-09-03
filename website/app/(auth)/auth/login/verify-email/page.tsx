"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function VerifyEmailInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const [status, setStatus] = useState<"checking" | "ok" | "error">("checking");
  const [message, setMessage] = useState<string>("");

  useEffect(() => {
    (async () => {
      try {
        const token = sp.get("token");
        if (!token) throw new Error("Missing token.");
        // TODO: GET /api/auth/verify-email?token=...
        // const res = await fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`);
        // if (!res.ok) throw new Error(await res.text());
        await new Promise((r) => setTimeout(r, 600)); // mock
        setStatus("ok");
        router.replace("/auth/login?verified=1");
      } catch (err) {
        setStatus("error");
        setMessage((err as Error).message || "Verification failed or link expired.");
      }
    })();
  }, [router, sp]);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Verifying your email…</h1>
            <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
              {status === "checking" ? "Hang tight — validating your link." : status === "ok" ? "Success! Redirecting…" : "There was a problem."}
            </div>
            {message && <div className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">{message}</div>}
          </div>
        </div>
      </section>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-neutral-950 text-neutral-100"><section className="px-6 py-10 md:py-16"><div className="mx-auto w-full max-w-md"><div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6"><h1 className="text-2xl font-semibold tracking-tight">Verifying your email…</h1><div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">Loading…</div></div></div></section></main>}>
      <VerifyEmailInner />
    </Suspense>
  );
}
