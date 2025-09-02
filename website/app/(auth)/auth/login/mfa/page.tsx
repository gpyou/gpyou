"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

export default function MfaPage() {
  const router = useRouter();
  const [code, setCode] = useState<string>("");
  const [useBackup, setUseBackup] = useState<boolean>(false);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string>("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setState("loading");
    try {
      // TODO: POST /api/auth/mfa/verify { code, type: "totp" | "backup" }
      // const res = await fetch("/api/auth/mfa/verify", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ code, type: useBackup ? "backup" : "totp" })});
      // if (!res.ok) throw new Error(await res.text());
      await new Promise((r) => setTimeout(r, 600)); // mock
      router.replace("/provider");
    } catch (err) {
      setError((err as Error).message || "Invalid code.");
      setState("error");
    } finally {
      setState("idle");
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Two-factor verification</h1>
            <p className="mt-1 text-sm text-neutral-400">
              Enter the 6-digit code from your authenticator app{useBackup ? " (or a backup code)" : ""}.
            </p>

            <form className="mt-6 space-y-4" onSubmit={onSubmit}>
              <div>
                <label className="text-sm text-neutral-300">{useBackup ? "Backup code" : "Authenticator code"}</label>
                <input
                  inputMode={useBackup ? "text" : "numeric"}
                  autoComplete="one-time-code"
                  pattern={useBackup ? "^[A-Za-z0-9-]{6,}$" : "^[0-9]{6}$"}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder={useBackup ? "e.g. apple-rose-violin" : "123456"}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                />
              </div>

              {error && <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">{error}</div>}

              <button
                type="submit"
                disabled={state === "loading"}
                className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60"
              >
                {state === "loading" ? "Verifying…" : "Verify"}
              </button>

              <button
                type="button"
                onClick={() => setUseBackup((s) => !s)}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-xs text-neutral-300 hover:border-neutral-700"
              >
                {useBackup ? "Use authenticator code instead" : "Use a backup code"}
              </button>
            </form>

            <p className="mt-4 text-center text-xs text-neutral-500">
              Lost access? Contact support to reset MFA (identity checks apply).
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
