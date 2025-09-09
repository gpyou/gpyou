import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminLayoutClient from "./layout.client";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // Dev bypass: allow opening Admin UI without a session when explicitly enabled
  const isDev = process.env.NODE_ENV !== "production";
  // In development, open admin by default. Env var still supported for explicit control.
  const openAdmin = isDev || String(process.env.NEXT_PUBLIC_ENABLE_DEV_ADMIN || "") === "1";
  if (!openAdmin) {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();
    const base = process.env.NEXT_PUBLIC_API_BASE || "";
    try {
      const res = await fetch(`${base}/api/auth/me`, {
        headers: { Cookie: cookieHeader },
        cache: "no-store",
        credentials: "include",
      });
      if (!res.ok) {
        redirect("/");
      }
      const user = await res.json();
      if (user?.is_admin !== true) {
        redirect("/");
      }
    } catch {
      redirect("/");
    }
  }
  return <AdminLayoutClient>{children}</AdminLayoutClient>;
}
