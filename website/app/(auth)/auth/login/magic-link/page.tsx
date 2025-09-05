"use client";

import { FormEvent, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Toast from "../../../../components/Toast";

function MagicLinkInner() {
  const router = useRouter();
  const sp = useSearchParams();

  const [email, setEmail] = useState<string>("");
  const [sent, setSent] = useState<boolean>(false);
  const [status, setStatus] = useState<"idle" | "verifying" | "verified" | "error">("idle");
  const [toast, setToast] = useState<{ message: string; variant: "error" | "success" } | null>(null);

  // Two modes:
  // 1) ?token=...  -> verify and sign in
  // 2) request form -> send link
  const token = useMemo(() => sp.get("token"), [sp]);
  const nextRef = useRef(sp.get("next") ?? "/provider");
  useEffect(() => {
    if (token) {
      (async () => {
        setStatus("verifying");
        try {
          // TODO: call /api/auth/magic-link/verify?token=...
          // const res = await fetch(`/api/auth/magic-link/verify?token=${encodeURIComponent(token)}`);
          // if (!res.ok) throw new Error(await res.text());
          await new Promise((r) => setTimeout(r, 600)); // mock
          setStatus("verified");
          router.replace(nextRef.current);
        } catch (err) {
          setStatus("error");
          setToast({
            message: (err as Error).message || "Invalid or expired magic link.",
            variant: "error",
          });
        }
      })();
    }
  }, [router, token]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      // TODO: POST /api/auth/magic-link { email }
      // await fetch("/api/auth/magic-link", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ email })});
      await new Promise((r) => setTimeout(r, 600)); // mock
      setSent(true);
      setToast({
        message: "Check your email — your sign-in link is on the way.",
        variant: "success",
      });
    } catch (err) {
      setToast({
        message: (err as Error).message || "Failed to send magic link.",
        variant: "error",
      });
    }
  }

  const tokenPresent = Boolean(token);

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <Toast
        message={toast?.message ?? ""}
        variant={toast?.variant}
        onDismiss={() => setToast(null)}
      />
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
                    disabled={sent}
                    className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60"
                  >
                    Send magic link
                  </button>
                </form>
              </>
            ) : (
              <>
                <h1 className="text-2xl font-semibold tracking-tight">Verifying magic link…</h1>
                <p className="mt-1 text-sm text-neutral-400">One moment while we sign you in.</p>
                <div className="mt-6 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
                  Status: {status === "verifying" ? "Verifying…" : status === "verified" ? "Success! Redirecting…" : "Error"}
                </div>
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

