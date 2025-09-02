"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type Member = { id: string; email: string; role: Role; joinedAt: string };
type Invite = { id: string; email: string; role: Role; invitedAt: string };
type Role = "Owner" | "Admin" | "Developer" | "Viewer";

const ROLES: Role[] = ["Owner", "Admin", "Developer", "Viewer"];

export default function ProjectTeamPage({ params }: { params: { projectId: string } }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("Developer");

  useEffect(() => {
    // TODO: GET /api/projects/:id/team
    setMembers([
      { id: "u1", email: "owner@example.com", role: "Owner", joinedAt: "2025-07-01" },
      { id: "u2", email: "dev@example.com", role: "Developer", joinedAt: "2025-08-04" },
    ]);
    setInvites([{ id: "i1", email: "new@company.com", role: "Viewer", invitedAt: "2025-08-20" }]);
  }, [params.projectId]);

  const counts = useMemo(() => {
    const byRole = ROLES.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r]: 0 }), {});
    for (const m of members) byRole[m.role] += 1;
    return byRole;
  }, [members]);

  function invite(e: FormEvent) {
    e.preventDefault();
    // TODO: POST /api/projects/:id/invites
    setInvites((v) => [{ id: Math.random().toString(36), email, role, invitedAt: new Date().toISOString() }, ...v]);
    setEmail("");
    setRole("Viewer");
  }

  function revokeInvite(id: string) {
    // TODO: DELETE /api/projects/:id/invites/:inviteId
    setInvites((v) => v.filter((i) => i.id !== id));
  }

  function changeRole(id: string, r: Role) {
    // TODO: POST /api/projects/:id/team/:userId/role
    setMembers((m) => m.map((x) => (x.id === id ? { ...x, role: r } : x)));
  }

  function removeMember(id: string) {
    // TODO: DELETE /api/projects/:id/team/:userId
    setMembers((m) => m.filter((x) => x.id !== id));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ dashboard: "Dashboard", projects: "Projects", [params.projectId]: "Project", team: "Team" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Team</h1>
          <p className="mt-2 text-sm text-neutral-400">Invite collaborators and manage roles for this project.</p>

          {/* Quick stats */}
          <div className="mt-6 grid gap-3 sm:grid-cols-4">
            {ROLES.map((r) => (
              <div key={r} className="rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
                <div className="text-2xl font-semibold">{counts[r]}</div>
                <div className="mt-1 text-sm text-neutral-400">{r}</div>
              </div>
            ))}
          </div>

          {/* Invite */}
          <form onSubmit={invite} className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="text-sm text-neutral-300">Invite by email</div>
            <div className="mt-2 grid gap-3 sm:grid-cols-[1fr,200px,120px]">
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" required placeholder="teammate@company.com" className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm">
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <button className="rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Send invite</button>
            </div>
            <p className="mt-2 text-xs text-neutral-500">Invited users will receive an email to join this project.</p>
          </form>

          {/* Members */}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>
                  {["Email", "Role", "Joined", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
                </tr>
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
            <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>
                  {["Pending invite", "Role", "Invited", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}
                </tr>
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
