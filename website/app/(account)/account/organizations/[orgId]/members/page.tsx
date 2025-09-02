"use client";

import { FormEvent, useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Role = "Owner" | "Admin" | "Developer" | "Viewer";
type Member = { id: string; email: string; role: Role; joinedAt: string };
type Invite = { id: string; email: string; role: Role; invitedAt: string };

const ROLES: Role[] = ["Owner", "Admin", "Developer", "Viewer"];

export default function OrgMembersPage({ params }: { params: { orgId: string } }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("Viewer");

  useEffect(() => {
    // TODO: GET /api/orgs/:id/members & /invites
    setMembers([
      { id: "u1", email: "owner@example.com", role: "Owner", joinedAt: "2025-07-01" },
      { id: "u2", email: "dev@example.com", role: "Developer", joinedAt: "2025-08-04" },
    ]);
    setInvites([{ id: "i1", email: "new@acme.com", role: "Viewer", invitedAt: "2025-08-20" }]);
  }, [params.orgId]);

  function invite(e: FormEvent) {
    e.preventDefault();
    // TODO: POST /api/orgs/:id/invites
    setInvites((v) => [{ id: Math.random().toString(36).slice(2, 8), email, role, invitedAt: new Date().toISOString() }, ...v]);
    setEmail("");
    setRole("Viewer");
  }

  function changeRole(id: string, r: Role) {
    // TODO: POST /api/orgs/:id/members/:userId/role
    setMembers((m) => m.map((x) => (x.id === id ? { ...x, role: r } : x)));
  }

  function removeMember(id: string) {
    // TODO: DELETE /api/orgs/:id/members/:userId
    setMembers((m) => m.filter((x) => x.id !== id));
  }

  function revokeInvite(id: string) {
    // TODO: DELETE /api/orgs/:id/invites/:inviteId
    setInvites((v) => v.filter((i) => i.id !== id));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account", organizations: "Organizations", [params.orgId]: "Org", members: "Members" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Members</h1>
          <p className="mt-2 text-sm text-neutral-400">Invite teammates and manage roles.</p>

          {/* Invite */}
          <form onSubmit={invite} className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-3 sm:grid-cols-[1fr,160px,120px]">
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required placeholder="name@company.com" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Send invite</button>
            </div>
          </form>

          {/* Members */}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Email", "Role", "Joined", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{m.email}</td>
                    <td className="px-4 py-3">
                      <select value={m.role} onChange={(e) => changeRole(m.id, e.target.value as Role)} className="rounded-md border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs">
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3">{new Date(m.joinedAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => removeMember(m.id)} className="text-sm text-red-300 hover:text-red-200">Remove</button>
                    </td>
                  </tr>
                ))}
                {!members.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-neutral-400">No members yet.</td></tr>}
              </tbody>
            </table>
          </div>

          {/* Invites */}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[760px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Pending invite", "Role", "Invited", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {invites.map((i) => (
                  <tr key={i.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3">{i.email}</td>
                    <td className="px-4 py-3">{i.role}</td>
                    <td className="px-4 py-3">{new Date(i.invitedAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => revokeInvite(i.id)} className="text-sm text-red-300 hover:text-red-200">Revoke</button>
                    </td>
                  </tr>
                ))}
                {!invites.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-neutral-400">No pending invites.</td></tr>}
              </tbody>
            </table>
          </div>

        </div>
      </section>
    </main>
  );
}
