"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useCallback, useEffect, useMemo, useState } from "react";

type LoginState = "idle" | "loading" | "error";
type SsoProvider = "google" | "github" | "microsoft";

function LoginInner() {
  const router = useRouter();
  const sp = useSearchParams();

  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [state, setState] = useState<LoginState>("idle");
  const [error, setError] = useState<string>("");

  const next = useMemo(() => sp.get("next") ?? "/provider", [sp]);

  useEffect(() => {
    // If redirected after register/verify, we may carry success messages via query
    if (sp.get("verified") === "1") {
      // no-op: you may show a banner here if desired
    }
  }, [sp]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setState("loading");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error(await res.text());
      router.replace(next);
    } catch (err) {
      setError((err as Error).message || "Sign in failed.");
      setState("error");
    } finally {
      setState("idle");
    }
  }

  // ---- Passkey (WebAuthn) ----
  const b64urlToArrayBuffer = (input: string): ArrayBuffer => {
    const pad = "===".slice((input.length + 3) % 4);
    const base64 = (input + pad).replace(/-/g, "+").replace(/_/g, "/");
    const str = atob(base64);
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i);
    return bytes.buffer;
  };

  const arrayBufferToB64url = (buf: ArrayBuffer): string => {
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    const base64 = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return base64;
  };

  const signInWithPasskey = useCallback(async () => {
    try {
      setError("");
      setState("loading");

      // 1) Get challenge/options from server
      // const resp = await fetch("/api/auth/passkey/challenge?email=" + encodeURIComponent(email || ""), { method: "GET" });
      // const options = await resp.json() as PublicKeyCredentialRequestOptionsJSON;
      const options = {
        challenge: "MockChallengeBase64Url",
        timeout: 60000,
        rpId: window.location.hostname,
        allowCredentials: [] as Array<{
          id: string;
          transports?: AuthenticatorTransport[];
          type: "public-key";
        }>,
        userVerification: "preferred" as const,
      };

      const publicKey: PublicKeyCredentialRequestOptions = {
        challenge: b64urlToArrayBuffer(options.challenge),
        rpId: options.rpId,
        userVerification: options.userVerification,
        timeout: options.timeout,
        allowCredentials: options.allowCredentials.map((c) => ({
          id: b64urlToArrayBuffer(c.id),
          type: c.type,
          transports: c.transports,
        })),
      };

      // 2) Browser gets assertion
      const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential;

      // 3) Send assertion back to server to verify
      // const result = await fetch("/api/auth/passkey/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      //   id: cred.id,
      //   rawId: arrayBufferToB64url(cred.rawId),
      //   type: cred.type,
      //   response: {
      //     clientDataJSON: arrayBufferToB64url((cred.response as AuthenticatorAssertionResponse).clientDataJSON),
      //     authenticatorData: arrayBufferToB64url((cred.response as AuthenticatorAssertionResponse).authenticatorData),
      //     signature: arrayBufferToB64url((cred.response as AuthenticatorAssertionResponse).signature),
      //     userHandle: (cred.response as AuthenticatorAssertionResponse).userHandle ? arrayBufferToB64url((cred.response as AuthenticatorAssertionResponse).userHandle as ArrayBuffer) : null
      //   }
      // })});
      // if (!result.ok) throw new Error(await result.text());

      await new Promise((r) => setTimeout(r, 600)); // mock
      router.replace(next);
    } catch (err) {
      setError((err as Error).message || "Passkey sign-in failed.");
      setState("error");
    } finally {
      setState("idle");
    }
  }, [next]);

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.PublicKeyCredential &&
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
    ) {
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        .then((available) => {
          if (available) signInWithPasskey();
        })
        .catch(() => {
          /* ignore */
        });
    }
  }, [signInWithPasskey]);

  // ---- Magic link ----
  const goMagic = () =>
    router.push(
      `/auth/magic-link?next=${encodeURIComponent(next)}${
        email ? `&email=${encodeURIComponent(email)}` : ""
      }`
    );

  // ---- SSO ----
  const sso = (provider: SsoProvider) => {
    // Typically redirect to an initiate endpoint (server sets state/nonce)
    window.location.href = `/api/auth/sso/initiate?provider=${provider}&next=${encodeURIComponent(next)}`;
  };

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
            <p className="mt-1 text-sm text-neutral-400">
              Welcome back. Choose your preferred method — email & password is the default.
            </p>

            <div className="mt-6 space-y-3">
              <button
                onClick={signInWithPasskey}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm hover:border-neutral-700"
              >
                Use passkey
              </button>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <button
                  onClick={() => sso("google")}
                  className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm hover:border-neutral-700"
                >
                  Google
                </button>
                <button
                  onClick={() => sso("github")}
                  className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm hover:border-neutral-700"
                >
                  GitHub
                </button>
                <button
                  onClick={() => sso("microsoft")}
                  className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm hover:border-neutral-700"
                >
                  Microsoft
                </button>
              </div>

              <button
                onClick={goMagic}
                className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm hover:border-neutral-700"
              >
                Send magic link
              </button>
            </div>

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

              <div>
                <label className="text-sm text-neutral-300">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm outline-none focus:border-neutral-500"
                />
              </div>

              {error && <div className="rounded-lg border border-red-900/50 bg-red-950/30 px-3 py-2 text-sm text-red-300">{error}</div>}

              <button
                type="submit"
                disabled={state === "loading"}
                className="w-full rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60"
              >
                {state === "loading" ? "Signing in…" : "Sign in"}
              </button>

              <div className="flex items-center justify-end text-xs text-neutral-400">
                <Link className="hover:text-neutral-200" href="/auth/register">
                  Create account
                </Link>
              </div>
            </form>

            <p className="mt-6 text-center text-xs text-neutral-500">
              Protected by passkeys, WebAuthn, TOTP MFA & SSO.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-neutral-950 text-neutral-100"><section className="px-6 py-10 md:py-16"><div className="mx-auto w-full max-w-md"><div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6"><h1 className="text-2xl font-semibold tracking-tight">Sign in</h1><div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">Loading…</div></div></div></section></main>}>
      <LoginInner />
    </Suspense>
  );
}
