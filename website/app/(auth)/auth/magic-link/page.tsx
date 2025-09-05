"use client";

import { FormEvent, useState } from "react";

export default function MagicLinkPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage("");
    try {
      const res = await fetch("/api/auth/magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) throw new Error(await res.text());
      setSent(true);
    } catch (err) {
      setMessage((err as Error).message || "Failed to send magic link.");
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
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
              {message && (
                <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">
                  {message}
                </div>
              )}
            </form>
          </div>
        </div>
      </section>
    </main>
  );
}

