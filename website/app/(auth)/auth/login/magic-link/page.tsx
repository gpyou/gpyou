"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function MagicLinkInner() {
  const router = useRouter();
  const sp = useSearchParams();

  const [email, setEmail] = useState<string>("");
  const [sent, setSent] = useState<boolean>(false);
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">("idle");
  const [message, setMessage] = useState<string>("");

  // Two modes:
  // 1) ?token=...  -> verify and sign in
  // 2) request form -> send link
  useEffect(() => {
    const token = sp.get("token");
    if (token) {
      (async () => {
        setStatus("verifying");
        try {
          // TODO: call /api/auth/magic-link/verify?token=...
          // const res = await fetch(`/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`);
          // if (!res.ok) throw new Error(await res.text());
          await new Promise((r) => setTimeout(r, 600)); // mock
          setStatus("verified");
          const next = sp.get("next") ?? "/provider";
          router.replace(next);
        } catch (err) {
          setStatus("error");
          setMessage((err as Error).message || "Invalid or expired magic link.");
        }
      })();
    }
  }, [router, sp]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      // TODO: POST /api/auth/magic-link { email }
      // await fetch("/api/auth/magic-link", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ email })});
      await new Promise((r) => setTimeout(r, 600)); // mock
      setSent(true);
    } catch (err) {
      setMessage((err as Error).message || "Failed to send magic link.");
    }
  }

  const tokenPresent = Boolean(sp.get("token"));

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            {!tokenPresent ? (
              <>
                <h1 className="text-2xl font-semibold tracking-tight">Get a magic link</h1>
                <p className="mt-1 text-sm text-neutral-400">We’ll email you a link to sign in instantly.</p>
                <form className="mt-6 space-y-4" onSubmit={onSubmit}>
                  <div>
                    <label className="text-sm text-neutral-300">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10"
                  >
                    Send magic link
                  </button>
                  {sent && (
                    <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/30 px-3 py-2 text-sm text-emerald-300">
                      Check your email — your sign-in link is on the way.
                    </div>
                  )}
                  {message && <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">{message}</div>}
                </form>
              </>
            ) : (
              <>
                <h1 className="text-2xl font-semibold tracking-tight">Verifying magic link…</h1>
                <p className="mt-1 text-sm text-neutral-400">One moment while we sign you in.</p>
                <div className="mt-6 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
                  Status:{" "}
                  {status === "verifying" ? "Verifying…" : status === "verified" ? "Success! Redirecting…" : "Error"}
                </div>
                {message && <div className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">{message}</div>}
              </>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

export default function MagicLinkPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-neutral-950 text-neutral-100"><section className="px-6 py-10 md:py-16"><div className="mx-auto w-full max-w-md"><div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6"><h1 className="text-2xl font-semibold tracking-tight">Magic link</h1><div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">Loading…</div></div></div></section></main>}>
      <MagicLinkInner />
    </Suspense>
  );
}
