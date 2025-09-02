"use client";

import { useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Session = { id: string; device: string; ip: string; lastSeen: string; current: boolean };
type Passkey = { id: string; label: string; addedAt: string };

export default function AccountSecurityPage() {
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);

  useEffect(() => {
    // TODO: GET /api/account/security
    setTotpEnabled(true);
    setPasskeys([
      { id: "pk1", label: "Laptop Chrome", addedAt: "2025-07-10" },
      { id: "pk2", label: "Phone", addedAt: "2025-08-03" },
    ]);
    setSessions([
      { id: "s1", device: "Linux Chrome", ip: "203.0.113.10", lastSeen: new Date().toISOString(), current: true },
      { id: "s2", device: "Android", ip: "203.0.113.42", lastSeen: new Date(Date.now() - 86400000).toISOString(), current: false },
    ]);
  }, []);

  function enableTotp() {
    // TODO: POST /api/account/security/totp/setup -> returns secret & QR
    setTotpSecret("JBSWY3DPEHPK3PXP");
  }
  function confirmTotp() {
    // TODO: POST /api/account/security/totp/confirm { code }
    setTotpEnabled(true);
    setTotpSecret(null);
  }
  function disableTotp() {
    // TODO: POST /api/account/security/totp/disable
    setTotpEnabled(false);
  }

  // Helpers for WebAuthn (passkeys)
  const b64urlToArrayBuffer = (input: string): ArrayBuffer => {
    const pad = "===".slice((input.length + 3) % 4);
    const base64 = (input + pad).replace(/-/g, "+").replace(/_/g, "/");
    const str = atob(base64);
    const bytes = new Uint8Array(str.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = str.charCodeAt(i);
    return bytes.buffer;
  };
  const arrayBufferToB64url = (buf: ArrayBuffer): string => {
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    // (not used here beyond a noop to keep TS happy in the mock)
  };

  async function addPasskey() {
    // TODO: GET options: /api/account/security/passkeys/register/options
    // Type this object so `type` is the literal "public-key"
    const options: {
      challenge: string;
      rp: { name: string; id: string };
      user: { id: string; name: string; displayName: string };
      pubKeyCredParams: PublicKeyCredentialParameters[];
      timeout?: number;
    } = {
      challenge: "MockChallenge",
      rp: { name: "GPYou", id: window.location.hostname },
      user: { id: "USER_ID_B64URL", name: "alex@example.com", displayName: "Alex" },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },   // ES256
        { type: "public-key", alg: -257 }, // RS256 (optional, but common)
      ],
      timeout: 60000,
    };

    const publicKey: PublicKeyCredentialCreationOptions = {
      challenge: b64urlToArrayBuffer(options.challenge),
      rp: { name: options.rp.name, id: options.rp.id },
      user: {
        id: b64urlToArrayBuffer(options.user.id),
        name: options.user.name,
        displayName: options.user.displayName,
      },
      // Ensure it's a mutable array (in case server returns readonly)
      pubKeyCredParams: options.pubKeyCredParams.map((p) => ({ ...p })),
      timeout: options.timeout,
      attestation: "none",
    };

    const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!cred) return;

    // TODO: POST result to /api/account/security/passkeys/register/verify
    void arrayBufferToB64url(cred.rawId);

    setPasskeys((p) => [
      { id: `pk_${Math.random().toString(36).slice(2, 8)}`, label: "New passkey", addedAt: new Date().toISOString() },
      ...p,
    ]);
  }

  function removePasskey(id: string) {
    // TODO: DELETE /api/account/security/passkeys/:id
    setPasskeys((p) => p.filter((x) => x.id !== id));
  }

  function revokeSession(id: string) {
    // TODO: POST /api/account/security/sessions/:id/revoke
    setSessions((s) => s.filter((x) => x.id !== id));
  }

  function revokeOthers() {
    // TODO: POST /api/account/security/sessions/revoke-others
    setSessions((s) => s.filter((x) => x.current));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account", security: "Security" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Security</h1>
          <p className="mt-2 text-sm text-neutral-400">Two-factor authentication, passkeys, and active sessions.</p>

          {/* 2FA */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-base font-semibold text-neutral-200">Two-factor authentication (TOTP)</div>
                <div className="text-sm text-neutral-400">{totpEnabled ? "Enabled" : "Disabled"}</div>
              </div>
              <div className="flex gap-2">
                {!totpEnabled && !totpSecret && (
                  <button onClick={enableTotp} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Enable</button>
                )}
                {totpEnabled && (
                  <button onClick={disableTotp} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Disable</button>
                )}
              </div>
            </div>
            {totpSecret && (
              <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm">
                <div className="text-neutral-300">Setup code: <span className="font-mono">{totpSecret}</span></div>
                <div className="mt-2 text-xs text-neutral-500">Scan QR in your Authenticator app, then enter a 6-digit code to confirm.</div>
                <button onClick={confirmTotp} className="mt-3 rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-1.5 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">I’ve entered the code</button>
              </div>
            )}
          </div>

          {/* Passkeys */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <div className="text-base font-semibold text-neutral-200">Passkeys</div>
              <button onClick={addPasskey} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Add passkey</button>
            </div>
            <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-800">
              <table className="w-full min-w-[560px] table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>{["Label", "Added", ""].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {passkeys.map((pk) => (
                    <tr key={pk.id} className="border-t border-neutral-800">
                      <td className="px-4 py-2">{pk.label}</td>
                      <td className="px-4 py-2">{new Date(pk.addedAt).toLocaleDateString()}</td>
                      <td className="px-4 py-2 text-right">
                        <button onClick={() => removePasskey(pk.id)} className="text-sm text-red-300 hover:text-red-200">Remove</button>
                      </td>
                    </tr>
                  ))}
                  {!passkeys.length && <tr><td colSpan={3} className="px-4 py-4 text-center text-neutral-400">No passkeys yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sessions */}
          <div className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="flex items-center justify-between">
              <div className="text-base font-semibold text-neutral-200">Active sessions</div>
              <button onClick={revokeOthers} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Sign out others</button>
            </div>
            <div className="mt-3 overflow-x-auto rounded-lg border border-neutral-800">
              <table className="w-full min-w-[680px] table-fixed border-collapse text-sm">
                <thead className="bg-neutral-900/60 text-left text-neutral-300">
                  <tr>{["Device", "IP", "Last seen", "Current", ""].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr key={s.id} className="border-t border-neutral-800">
                      <td className="px-4 py-2">{s.device}</td>
                      <td className="px-4 py-2">{s.ip}</td>
                      <td className="px-4 py-2">{new Date(s.lastSeen).toLocaleString()}</td>
                      <td className="px-4 py-2">{s.current ? "Yes" : "No"}</td>
                      <td className="px-4 py-2 text-right">{!s.current && <button onClick={() => revokeSession(s.id)} className="text-sm text-red-300 hover:text-red-200">Sign out</button>}</td>
                    </tr>
                  ))}
                  {!sessions.length && <tr><td colSpan={5} className="px-4 py-4 text-center text-neutral-400">No active sessions.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </section>
    </main>
  );
}
