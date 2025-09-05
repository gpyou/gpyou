"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../../components/AuthContext";

function RegisterInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const { refreshUser } = useAuth();

  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [confirm, setConfirm] = useState<string>("");
  const [agree, setAgree] = useState<boolean>(false);

  const [state, setState] = useState<"idle" | "loading" | "error" | "success">(
    "idle",
  );
  const [error, setError] = useState<string>("");
  const [step, setStep] = useState<"email" | "form" | "verify">("email");

  const token = useMemo(() => sp.get("token"), [sp]);
  useEffect(() => {
    if (token) {
      setStep("verify");
      setState("loading");
      (async () => {
        try {
          const res = await fetch(
            `/api/auth/verify-email?token=${encodeURIComponent(token)}`,
          );
          if (!res.ok) throw new Error(await res.text());
          setState("success");
          await refreshUser();
          router.replace("/auth/login?verified=1");
        } catch (err) {
          setError(
            (err as Error).message ||
              "Verification failed or link expired.",
          );
          setState("error");
        }
      })();
    }
  }, [router, token, refreshUser]);

  async function checkEmail(e: FormEvent) {
    e.preventDefault();
    setError("");
    setState("loading");
    try {
      const res = await fetch(
        `/api/auth/register?email=${encodeURIComponent(email)}`,
      );
      if (res.ok) {
        await refreshUser();
        router.push(`/auth/login?email=${encodeURIComponent(email)}`);
        return;
      }
      setStep("form");
      setState("idle");
    } catch (err) {
      setError((err as Error).message || "Failed to check email.");
      setState("error");
    }
  }

  function validate(): string | null {
    if (password.length < 8) return "Password must be at least 8 characters.";
    if (password !== confirm) return "Passwords do not match.";
    if (!agree) return "You must agree to the terms.";
    return null;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const v = validate();
    if (v) {
      setError(v);
      setState("error");
      return;
    }
    setError("");
    setState("loading");
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error(await res.text());
      await refreshUser();
      setStep("verify");
      setState("idle");
    } catch (err) {
      setError((err as Error).message || "Registration failed.");
      setState("error");
    }
  }

  if (step === "verify" && token) {
    return (
      <main className="min-h-screen bg-neutral-950 text-neutral-100">
        <section className="px-6 py-10 md:py-16">
          <div className="mx-auto w-full max-w-md">
            <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
              <h1 className="text-2xl font-semibold tracking-tight">
                Verifying your email…
              </h1>
              <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
                {state === "loading"
                  ? "Hang tight — validating your link."
                  : state === "success"
                    ? "Success! Redirecting…"
                    : "There was a problem."}
              </div>
              {error && (
                <div className="mt-3 rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">
                  {error}
                </div>
              )}
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">
              Create your account
            </h1>
            <p className="mt-1 text-sm text-neutral-400">
              Use email & password. We’ll send a verification link to activate your
              account.
            </p>

            {step === "email" && (
              <form className="mt-6 space-y-4" onSubmit={checkEmail}>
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
                {error && (
                  <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={state === "loading"}
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60"
                >
                  {state === "loading" ? "Checking…" : "Continue"}
                </button>
                <div className="text-center text-xs text-neutral-500">
                  Already have an account? <Link className="text-cyan-300 hover:text-cyan-200" href="/auth/login">Sign in</Link>
                </div>
              </form>
            )}

            {step === "form" && (
              <form className="mt-6 space-y-4" onSubmit={onSubmit}>
                <div>
                  <label className="text-sm text-neutral-300">Email</label>
                  <input
                    type="email"
                    value={email}
                    readOnly
                    className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-neutral-400"
                  />
                </div>
                <div>
                  <label className="text-sm text-neutral-300">Password</label>
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                  />
                </div>
                <div>
                  <label className="text-sm text-neutral-300">Confirm password</label>
                  <input
                    type="password"
                    required
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    placeholder="Repeat password"
                    className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                  />
                </div>
                <label className="mt-2 flex items-center gap-2 text-sm text-neutral-400">
                  <input
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => setAgree(e.target.checked)}
                  />
                  I agree to the <Link href="/legal/terms" className="text-cyan-300 hover:text-cyan-200">Terms</Link>.
                </label>
                {error && (
                  <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={state === "loading"}
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60"
                >
                  {state === "loading" ? "Creating…" : "Create account"}
                </button>
              </form>
            )}

            {step === "verify" && !token && (
              <div className="mt-6 space-y-3 text-sm">
                <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/30 px-3 py-2 text-emerald-300">
                  Check your email for a verification link to finish setup.
                </div>
                <div className="text-xs text-neutral-500">
                  Didn’t receive it? Check spam or{" "}
                  <button
                    className="underline underline-offset-2 hover:text-neutral-300"
                    onClick={() => router.refresh()}
                  >
                    resend
                  </button>
                  .
                </div>
                <div className="pt-2 text-xs text-neutral-500">
                  After verifying, you’ll be redirected to sign in.
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-neutral-950 text-neutral-100">
          <section className="px-6 py-10 md:py-16">
            <div className="mx-auto w-full max-w-md">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
                <h1 className="text-2xl font-semibold tracking-tight">
                  Create your account
                </h1>
                <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
                  Loading…
                </div>
              </div>
            </div>
          </section>
        </main>
      }
    >
      <RegisterInner />
    </Suspense>
  );
}
