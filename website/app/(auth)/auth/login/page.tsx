"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  FormEvent,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
} from "react";
import Toast from "../../../components/Toast";
import { useAuth } from "../../../components/AuthContext";

type LoginState = "idle" | "loading";
type SsoProvider = "google" | "github" | "microsoft";
type LoginMethod = "password" | "magic" | "passkey" | "sso";

function LoginInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const { refreshUser } = useAuth();

  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [state, setState] = useState<LoginState>("idle");
  const [toast, setToast] = useState<string>("");
  const [method, setMethod] = useState<LoginMethod>("password");

  const next = useMemo(() => sp.get("next") ?? "/provider", [sp]);

  // initialize method from query param or localStorage
  useEffect(() => {
    const param = sp.get("method") as LoginMethod | null;
    let stored: LoginMethod | null = null;
    if (typeof window !== "undefined") {
      try {
        stored = localStorage.getItem("lastLoginMethod") as LoginMethod | null;
      } catch {
        // Storage may be disabled (Safari Private, embedded WebViews). Ignore.
        stored = null;
      }
    }
    setMethod(param || stored || "password");
  }, [sp]);

  // remember last used method
  useEffect(() => {
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("lastLoginMethod", method);
      } catch {
        // Ignore when storage is unavailable
      }
    }
  }, [method]);

  const changeMethod = (m: LoginMethod) => {
    setMethod(m);
    const q = new URLSearchParams(sp.toString());
    q.set("method", m);
    router.replace(`?${q.toString()}`);
  };

  const tabHref = (m: LoginMethod) => {
    const q = new URLSearchParams(sp.toString());
    q.set("method", m);
    return `?${q.toString()}`;
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setState("loading");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) throw new Error(await res.text());
      await refreshUser();
      router.replace(next);
    } catch (err) {
      setToast((err as Error).message || "Sign in failed.");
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

  const signInWithPasskey = useCallback(async (conditional = false) => {
    try {
      setToast("");
      setState("loading");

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

      const result = await navigator.credentials.get(
        conditional ? ({ publicKey, mediation: "conditional" as any } as any) : { publicKey }
      );

      // When using conditional mediation, browsers may resolve to null if no credential is available
      if (!result) {
        if (!conditional) {
          setToast("No passkey was provided.");
        }
        return; // abort without navigating
      }

      const _cred = result as PublicKeyCredential;

      // mock server verification
      await new Promise((r) => setTimeout(r, 600));
      await refreshUser();
      router.replace(next);
    } catch (err) {
      setToast((err as Error).message || "Passkey sign-in failed.");
    } finally {
      setState("idle");
    }
  }, [next, refreshUser]);

  const autoSignInTried = useRef(false);
  useEffect(() => {
    if (method !== "passkey" || autoSignInTried.current) return;
    if (
      typeof window !== "undefined" &&
      window.PublicKeyCredential &&
      "isConditionalMediationAvailable" in PublicKeyCredential
    ) {
      PublicKeyCredential.isConditionalMediationAvailable()
        .then((available) => {
          if (available) {
            autoSignInTried.current = true;
            signInWithPasskey(true);
          }
        })
        .catch(() => {
          /* ignore */
        });
    }
  }, [method, signInWithPasskey]);

  // ---- SSO ----
  const ssoHref = (provider: SsoProvider) =>
    `/api/auth/sso/initiate?provider=${provider}&next=${encodeURIComponent(next)}`;

  const magicHref = `/auth/login/magic-link?next=${encodeURIComponent(next)}${email ? `&email=${encodeURIComponent(email)}` : ''}`;

  const tabs = [
    { key: "password", label: "Password" },
    { key: "magic", label: "Magic link" },
    { key: "passkey", label: "Passkey" },
    { key: "sso", label: "SSO" },
  ];

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <Toast message={toast} onDismiss={() => setToast("")} />
      <section className="px-6 py-10 md:py-16">
        <div className="mx-auto w-full max-w-md">
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
            <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
            <p className="mt-1 text-sm text-neutral-400">
              Welcome back. Choose your preferred method — email & password is the default.
            </p>

            <nav className="mt-6 flex border-b border-neutral-800">
              {tabs.map((t) => (
                <a
                  key={t.key}
                  href={tabHref(t.key as LoginMethod)}
                  onClick={(e) => {
                    e.preventDefault();
                    changeMethod(t.key as LoginMethod);
                  }}
                  className={`flex-1 py-2 text-center text-sm ${
                    method === t.key
                      ? "border-b-2 border-neutral-500 text-neutral-200"
                      : "text-neutral-400 hover:text-neutral-200"
                  }`}
                >
                  {t.label}
                </a>
              ))}
            </nav>

            <div className="mt-4 space-y-4">
              {method === "passkey" && (
                <button
                  onClick={() => signInWithPasskey()}
                  className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm hover:border-neutral-700"
                >
                  Use passkey
                </button>
              )}

              {method === "sso" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <a
                    href={ssoHref("google")}
                    className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-center text-sm hover:border-neutral-700"
                  >
                    Google
                  </a>
                  <a
                    href={ssoHref("github")}
                    className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-center text-sm hover:border-neutral-700"
                  >
                    GitHub
                  </a>
                  <a
                    href={ssoHref("microsoft")}
                    className="rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-center text-sm hover:border-neutral-700"
                  >
                    Microsoft
                  </a>
                </div>
              )}

              {method === "magic" && (
                <a
                  href={magicHref}
                  className="block w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-center text-sm hover:border-neutral-700"
                >
                  Send magic link
                </a>
              )}

              {method === "password" && (
                <form
                  className="space-y-4"
                  onSubmit={onSubmit}
                  action="/api/auth/login"
                  method="post"
                >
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
              )}
            </div>

            <p className="mt-6 text-center text-xs text-neutral-500">
              Protected by passkeys, WebAuthn, TOTP MFA & SSO.
            </p>
          </div>
        </div>
      </section>
      <noscript>
        <div className="px-6 pb-8">
          <div className="mx-auto w-full max-w-md rounded-lg border border-neutral-800 bg-neutral-900/40 p-3 text-sm text-neutral-300">
            JavaScript is disabled. <Link className="underline" href="/auth/login/magic-link">Use an email link to sign in.</Link>
          </div>
        </div>
      </noscript>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-neutral-950 text-neutral-100">
          <section className="px-6 py-10 md:py-16">
            <div className="mx-auto w-full max-w-md">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-6">
                <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
                <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm">
                  Loading…
                </div>
              </div>
            </div>
          </section>
        </main>
      }
    >
      <LoginInner />
    </Suspense>
  );
}
