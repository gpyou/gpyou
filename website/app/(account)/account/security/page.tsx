"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import QRCode from "qrcode";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import { fetchJson } from "@/lib/http";

type Session = { id: string; device: string; ip: string; lastSeen: string; current: boolean };
type Passkey = { id: string; label: string; addedAt: string };

export default function AccountSecurityPage() {
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpUri, setTotpUri] = useState<string | null>(null);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);

  useEffect(() => {
    type ApiPasskey = { id: string; label: string; added_at: string };
    type ApiSession = {
      id: string;
      device: string;
      ip: string;
      last_seen: string;
      current: boolean;
    };

    fetchJson<{ totp_enabled: boolean; passkeys: ApiPasskey[]; sessions: ApiSession[] }>(
      "/api/account/security"
    ).then(({ ok, data }) => {
      if (!ok || !data) return;
      setTotpEnabled(data.totp_enabled);
      setPasskeys(
        data.passkeys.map((p) => ({ id: p.id, label: p.label, addedAt: p.added_at }))
      );
      setSessions(
        data.sessions.map((s) => ({
          id: s.id,
          device: s.device,
          ip: s.ip,
          lastSeen: s.last_seen,
          current: s.current,
        }))
      );
    });
  }, []);

  async function enableTotp() {
    const { ok, data } = await fetchJson<{ secret: string; uri: string }>(
      "/api/account/security/totp/setup",
      { method: "POST" }
    );
    if (!ok || !data) {
      alert("Failed to start TOTP setup");
      return;
    }
    setTotpSecret(data.secret);
    setTotpUri(data.uri);
    setBackupCodes(null);
  }

  useEffect(() => {
    if (!totpUri) {
      setQrCodeDataUrl(null);
      return;
    }
    QRCode.toDataURL(totpUri, { width: 200 })
      .then((url) => setQrCodeDataUrl(url))
      .catch(() => setQrCodeDataUrl(null));
  }, [totpUri]);
  async function confirmTotp() {
    const code = window
      .prompt("Enter the 6-digit code from your authenticator")
      ?.trim();
    if (!code) return;
    const { ok, data } = await fetchJson<{ backup_codes: string[] }>(
      "/api/account/security/totp/confirm",
      { method: "POST", body: { code } }
    );
    if (!ok || !data) {
      alert("Invalid code");
      return;
    }
    setTotpEnabled(true);
    setTotpSecret(null);
    setTotpUri(null);
    setBackupCodes(data.backup_codes);
  }
  async function disableTotp() {
    const res = await fetchJson("/api/account/security/totp/disable", {
      method: "POST",
    });
    if (!res.ok) {
      alert("Failed to disable TOTP");
      return;
    }
    setTotpEnabled(false);
    setTotpSecret(null);
    setTotpUri(null);
    setBackupCodes(null);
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
    const { ok, data } = await fetchJson<{
      challenge: string;
      rp: { name: string };
      user: { id: string; name: string };
    }>("/api/account/security/passkeys/register/options");
    if (!ok || !data) {
      alert("Failed to get registration options");
      return;
    }

    const publicKey: PublicKeyCredentialCreationOptions = {
      challenge: b64urlToArrayBuffer(data.challenge),
      rp: { name: data.rp.name, id: window.location.hostname },
      user: {
        id: b64urlToArrayBuffer(data.user.id),
        name: data.user.name,
        displayName: data.user.name,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      timeout: 60000,
      attestation: "none",
    };

    const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
    if (!cred) return;

    const attestation = cred.response as any;
    const rawId = arrayBufferToB64url(cred.rawId);
    const public_key = arrayBufferToB64url(attestation.getPublicKey());
    const authData = new DataView(attestation.getAuthenticatorData());
    const sign_count = authData.getUint32(33, false);

    const verify = await fetchJson("/api/account/security/passkeys/register/verify", {
      method: "POST",
      body: {
        credential_id: rawId,
        public_key,
        challenge: data.challenge,
        sign_count,
      },
    });
    if (!verify.ok) {
      alert("Failed to register passkey");
      return;
    }

    const label = window.prompt("Label this passkey", "My device")?.trim() || "New passkey";
    setPasskeys((p) => [
      { id: rawId, label, addedAt: new Date().toISOString() },
      ...p,
    ]);
  }

  function removePasskey(id: string) {
    fetchJson(`/api/account/security/passkeys/${id}`, { method: "DELETE" }).then(() => {
      setPasskeys((p) => p.filter((x) => x.id !== id));
    });
  }

  function revokeSession(id: string) {
    fetchJson(`/api/account/security/sessions/${id}/revoke`, { method: "POST" }).then((res) => {
      if (res.ok) setSessions((s) => s.filter((x) => x.id !== id));
    });
  }

  function revokeOthers() {
    fetchJson("/api/account/security/sessions/revoke-others", { method: "POST" }).then((res) => {
      if (res.ok) setSessions((s) => s.filter((x) => x.current));
    });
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
                {qrCodeDataUrl && (
                  <Image
                    src={qrCodeDataUrl}
                    alt="TOTP QR"
                    width={160}
                    height={160}
                    className="mx-auto h-40 w-40"
                    unoptimized
                  />
                )}
                <div className="mt-3 text-neutral-300">
                  Setup code: <span className="font-mono">{totpSecret}</span>
                </div>
                <div className="mt-2 text-xs text-neutral-500">
                  Scan QR in your Authenticator app, then enter a 6-digit code to confirm.
                </div>
                <button
                  onClick={confirmTotp}
                  className="mt-3 rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-1.5 text-sm hover:border-neutral-500 hover:bg-neutral-100/10"
                >
                  I’ve entered the code
                </button>
              </div>
            )}
            {backupCodes && (
              <div className="mt-4 rounded-lg border border-neutral-800 bg-neutral-950 p-4 text-sm">
                <div className="font-semibold text-neutral-200">Backup codes</div>
                <ul className="mt-2 grid grid-cols-2 gap-2 font-mono text-base">
                  {backupCodes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
                <div className="mt-2 text-xs text-neutral-500">
                  Each code can be used once. Store them somewhere safe.
                </div>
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
