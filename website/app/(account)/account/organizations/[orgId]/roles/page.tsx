"use client";

import { FormEvent, useEffect, useState } from "react";
import Breadcrumbs from "@/app/components/Breadcrumbs";

type RoleId = string;
type Permission =
  | "projects.read"
  | "projects.write"
  | "keys.manage"
  | "billing.read"
  | "billing.manage"
  | "members.manage"
  | "webhooks.manage";

type Role = { id: RoleId; name: string; description: string; permissions: Permission[] };

const ALL_PERMS: Permission[] = [
  "projects.read", "projects.write", "keys.manage",
  "billing.read", "billing.manage", "members.manage", "webhooks.manage",
];

export default function OrgRolesPage({ params }: { params: { orgId: string } }) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [perms, setPerms] = useState<Permission[]>(["projects.read"]);

  useEffect(() => {
    // TODO: GET /api/orgs/:id/roles
    setRoles([
      { id: "r_owner", name: "Owner", description: "Full control", permissions: ALL_PERMS },
      { id: "r_admin", name: "Admin", description: "Manage most settings", permissions: ["projects.read", "projects.write", "keys.manage", "billing.read", "billing.manage", "members.manage", "webhooks.manage"] },
      { id: "r_dev", name: "Developer", description: "Work on projects & keys", permissions: ["projects.read", "projects.write", "keys.manage", "webhooks.manage"] },
      { id: "r_view", name: "Viewer", description: "Read-only access", permissions: ["projects.read", "billing.read"] },
    ]);
  }, [params.orgId]);

  function toggle(p: Permission) {
    setPerms((ps) => (ps.includes(p) ? ps.filter((x) => x !== p) : [...ps, p]));
  }

  function create(e: FormEvent) {
    e.preventDefault();
    // TODO: POST /api/orgs/:id/roles
    const id = `r_${Math.random().toString(36).slice(2, 8)}`;
    setRoles([{ id, name, description: desc, permissions: perms }, ...roles]);
    setName("");
    setDesc("");
    setPerms(["projects.read"]);
  }

  function remove(id: RoleId) {
    // TODO: DELETE /api/orgs/:id/roles/:roleId
    setRoles((r) => r.filter((x) => x.id !== id));
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100">
      <section className="px-6 py-10 md:py-14">
        <div className="mx-auto max-w-6xl">
          <Breadcrumbs overrides={{ account: "Account", organizations: "Organizations", [params.orgId]: "Org", roles: "Roles" }} />
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Roles & permissions</h1>
          <p className="mt-2 text-sm text-neutral-400">Define custom roles or use the built-ins.</p>

          {/* Create role */}
          <form onSubmit={create} className="mt-6 rounded-2xl border border-neutral-800 bg-neutral-900/40 p-5">
            <div className="grid gap-3 lg:grid-cols-2">
              <div>
                <label className="text-sm text-neutral-300">Role name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Analyst" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
                <label className="mt-3 block text-sm text-neutral-300">Description</label>
                <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Read usage and invoices" className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm" />
              </div>
              <div>
                <div className="text-sm text-neutral-300">Permissions</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {ALL_PERMS.map((p) => (
                    <label key={p} className="flex items-center gap-2 rounded-md border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs">
                      <input type="checkbox" checked={perms.includes(p)} onChange={() => toggle(p)} />
                      {p}
                    </label>
                  ))}
                </div>
              </div>
            </div>
            <button className="mt-4 rounded-lg border border-neutral-700 bg-neutral-100/5 px-3 py-2 text-sm hover:border-neutral-500 hover:bg-neutral-100/10">Create role</button>
          </form>

          {/* Roles table */}
          <div className="mt-6 overflow-x-auto rounded-2xl border border-neutral-800">
            <table className="w-full min-w-[860px] table-fixed border-collapse text-sm">
              <thead className="bg-neutral-900/60 text-left text-neutral-300">
                <tr>{["Role", "Description", "Permissions", ""].map((h) => <th key={h} className="px-4 py-3 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-800">
                    <td className="px-4 py-3 font-medium">{r.name}</td>
                    <td className="px-4 py-3">{r.description}</td>
                    <td className="px-4 py-3">{r.permissions.join(", ")}</td>
                    <td className="px-4 py-3 text-right">
                      {r.id.startsWith("r_") ? (
                        <button onClick={() => remove(r.id)} className="text-sm text-red-300 hover:text-red-200">Delete</button>
                      ) : (
                        <span className="text-xs text-neutral-500">Built-in</span>
                      )}
                    </td>
                  </tr>
                ))}
                {!roles.length && <tr><td colSpan={4} className="px-4 py-6 text-center text-neutral-400">No roles yet.</td></tr>}
              </tbody>
            </table>
          </div>

        </div>
      </section>
    </main>
  );
}
