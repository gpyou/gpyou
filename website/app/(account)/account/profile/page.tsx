"use client";

import { FormEvent, useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

export default function AccountProfilePage() {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // TODO: GET /api/account/profile
    setDisplayName("Alex Provider");
    setEmail("alex@example.com");
    setAvatarUrl("");
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      // TODO: POST /api/account/profile
      await new Promise((r) => setTimeout(r, 600));
      alert("Saved (mock).");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-3xl">
          <Breadcrumbs overrides={{ account: "Account", profile: "Profile" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Profile</h1>
          <p className="mt-2 text-sm text-neutral-400">Update your display name and email.</p>

          <form onSubmit={save} className="mt-6 space-y-5 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div>
              <label className="text-sm text-neutral-300">Display name</label>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="text-sm text-neutral-300">Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-neutral-500">Changing your email may require re-verification.</p>
            </div>
            <div>
              <label className="text-sm text-neutral-300">Avatar URL</label>
              <input value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
            </div>
            <button disabled={saving} className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-4 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10 disabled:opacity-60">
              {saving ? "Saving…" : "Save changes"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
