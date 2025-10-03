"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { fetchJson } from "@/lib/http";
import { GATEWAY_BASE } from "@/lib/env";

type StartResp = { provider_id: string; email_sent: boolean; phone_sent: boolean; dev?: { email_code?: string; phone_code?: string } };
type VerifyResp = { ok: boolean; onboarding_token?: string };
type WalletResp = { payout_address: string; checksummed: string };
type BenchInitResp = { nonce_b64: string; spec: any };
type BenchSubmitResp = { accepted: boolean; score_overall: number; constraints: any };

export default function ProvidersJoinPage() {
  const [step, setStep] = useState<1|2|3|4>(1);
  const [providerId, setProviderId] = useState<string>("");
  const [onbToken, setOnbToken] = useState<string>("");

  // Step 1: basic info + verifications
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [codeEmail, setCodeEmail] = useState("");
  const [codePhone, setCodePhone] = useState("");
  const [devEmailCode, setDevEmailCode] = useState<string | undefined>();
  const [devPhoneCode, setDevPhoneCode] = useState<string | undefined>();
  const emailOk = useMemo(()=> codeEmail.length === 6, [codeEmail]);
  const phoneOk = useMemo(()=> codePhone.length === 6, [codePhone]);

  async function start() {
    const r = await fetchJson<StartResp>("/v1/providers/onboard/start", { base: GATEWAY_BASE, body: { email, phone_e164: phone, display_name: displayName } });
    if (!r.ok) { alert("Failed to start: " + (r.error?.message || r.rawText || r.status)); return; }
    setProviderId((r.data as any).provider_id);
    if (r.data?.dev) { setDevEmailCode(r.data.dev.email_code); setDevPhoneCode(r.data.dev.phone_code); }
  }
  async function verifyEmail() {
    const r = await fetchJson<VerifyResp>("/v1/providers/onboard/verify-email", { base: GATEWAY_BASE, body: { email, code: codeEmail } });
    if (!r.ok) { alert("Invalid code or expired (email)"); return; }
    if (r.data?.onboarding_token) { setOnbToken(r.data.onboarding_token); try { localStorage.setItem("provider.onboardToken", r.data.onboarding_token); } catch {} setStep(2); }
  }
  async function verifyPhone() {
    const r = await fetchJson<VerifyResp>("/v1/providers/onboard/verify-phone", { base: GATEWAY_BASE, body: { phone_e164: phone, code: codePhone } });
    if (!r.ok) { alert("Invalid code or expired (phone)"); return; }
    if (r.data?.onboarding_token) { setOnbToken(r.data.onboarding_token); try { localStorage.setItem("provider.onboardToken", r.data.onboarding_token); } catch {} setStep(2); }
  }

  // Step 2: wallet
  const [wallet, setWallet] = useState("");
  async function submitWallet() {
    const r = await fetchJson<WalletResp>("/v1/providers/onboard/wallet", { base: GATEWAY_BASE, headers: { Authorization: `Bearer ${onbToken}` }, body: { payout_address: wallet } });
    if (!r.ok) { alert("Wallet invalid: " + (r.error?.message || r.rawText || r.status)); return; }
    setWallet(r.data!.checksummed);
    setStep(3);
  }

  // Step 3: benchmark
  const [agentPubkey, setAgentPubkey] = useState("");
  const [nonce, setNonce] = useState("");
  const [spec, setSpec] = useState<any>(null);
  const [benchAccepted, setBenchAccepted] = useState<boolean | null>(null);
  const [benchScore, setBenchScore] = useState<number | null>(null);
  async function benchInit() {
    const r = await fetchJson<BenchInitResp>("/v1/providers/onboard/benchmark/init", { base: GATEWAY_BASE, headers: { Authorization: `Bearer ${onbToken}` }, body: { agent_pubkey: agentPubkey } });
    if (!r.ok) { alert("Init failed"); return; }
    setNonce(r.data!.nonce_b64); setSpec(r.data!.spec);
  }
  async function benchSubmit(file: File) {
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      const payload = { agent_pubkey: agentPubkey, report_json: parsed, report_sig: parsed.report_sig || "" };
      const r = await fetchJson<BenchSubmitResp>("/v1/providers/onboard/benchmark/submit", { base: GATEWAY_BASE, headers: { Authorization: `Bearer ${onbToken}` }, body: payload });
      if (!r.ok) { alert("Submit failed: " + (r.error?.message || r.rawText || r.status)); return; }
      setBenchAccepted(r.data!.accepted); setBenchScore(r.data!.score_overall); setStep(4);
    } catch {
      alert("Invalid JSON file");
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="mx-auto max-w-3xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Join as a Provider</h1>
        <p className="mt-2 text-neutral-400">Verify contact, set your payout wallet, and submit a GPU benchmark. Approval follows quickly.</p>

        {/* Step 1 */}
        {step === 1 && (
          <div className="mt-6 space-y-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-xl font-semibold">1. Contact Verification</h2>
            <label className="block text-sm">Display name<input className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2" value={displayName} onChange={e=>setDisplayName(e.target.value)} /></label>
            <label className="block text-sm">Email<input className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2" value={email} onChange={e=>setEmail(e.target.value)} /></label>
            <label className="block text-sm">Phone (E.164)<input className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2" placeholder="+14155551234" value={phone} onChange={e=>setPhone(e.target.value)} /></label>
            <div className="flex gap-2">
              <button onClick={start} className="rounded-lg bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900">Send codes</button>
              {(devEmailCode || devPhoneCode) && (<span className="text-xs text-neutral-500">DEV codes → email: {devEmailCode} phone: {devPhoneCode}</span>)}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">Email code<input maxLength={6} className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2" value={codeEmail} onChange={e=>setCodeEmail(e.target.value)} /><button onClick={verifyEmail} disabled={!emailOk} className="mt-2 rounded-lg border border-neutral-800 px-3 py-1.5 text-xs hover:bg-neutral-900/60 disabled:opacity-50">Verify email</button></label>
              <label className="block text-sm">Phone code<input maxLength={6} className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2" value={codePhone} onChange={e=>setCodePhone(e.target.value)} /><button onClick={verifyPhone} disabled={!phoneOk} className="mt-2 rounded-lg border border-neutral-800 px-3 py-1.5 text-xs hover:bg-neutral-900/60 disabled:opacity-50">Verify phone</button></label>
            </div>
          </div>
        )}

        {/* Step 2 */}
        {step === 2 && (
          <div className="mt-6 space-y-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-xl font-semibold">2. Set Payout Wallet</h2>
            <p className="text-sm text-neutral-400">Arbitrum-compatible EVM address (0x…). We’ll checksum and validate on save.</p>
            <div className="flex gap-2">
              <input className="w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-sm" value={wallet} onChange={e=>setWallet(e.target.value)} placeholder="0x…" />
              <button onClick={submitWallet} className="rounded-lg bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900">Save</button>
            </div>
          </div>
        )}

        {/* Step 3 */}
        {step === 3 && (
          <div className="mt-6 space-y-4 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-xl font-semibold">3. Benchmark</h2>
            <label className="block text-sm">Agent public key (hex)<input className="mt-1 w-full rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2" value={agentPubkey} onChange={e=>setAgentPubkey(e.target.value)} /></label>
            <div className="flex items-center gap-2">
              <button onClick={benchInit} className="rounded-lg border border-neutral-800 px-3 py-1.5 text-sm hover:bg-neutral-900/60">Generate nonce & spec</button>
              {nonce && <span className="text-xs text-neutral-400">nonce: {nonce}</span>}
            </div>
            {spec && (
              <div className="rounded-lg border border-neutral-800 bg-neutral-950 p-3 text-xs">
                <div className="mb-1 text-neutral-400">Benchmark spec</div>
                <pre className="overflow-x-auto">{JSON.stringify(spec, null, 2)}</pre>
              </div>
            )}
            <div className="text-sm text-neutral-300">
              Upload your Agent’s benchmark JSON (contains report_json & report_sig):
              <input type="file" accept="application/json" className="ml-2" onChange={e => { const f = e.target.files?.[0]; if (f) benchSubmit(f); }} />
            </div>
          </div>
        )}

        {/* Step 4 */}
        {step === 4 && (
          <div className="mt-6 space-y-3 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <h2 className="text-xl font-semibold">4. Under Review</h2>
            <p className="text-neutral-300">Thanks! Your submission is queued for a quick review. You’ll be approved once your contact is verified, wallet set, and benchmark accepted.</p>
            <div className="text-sm text-neutral-400">Benchmark accepted: {String(benchAccepted)} • score: {benchScore ?? "-"}</div>
            <Link href="/providers/dashboard" className="inline-block rounded-lg border border-neutral-800 px-4 py-2 text-sm hover:bg-neutral-900/60">Go to Dashboard</Link>
          </div>
        )}
      </section>
    </main>
  );
}
