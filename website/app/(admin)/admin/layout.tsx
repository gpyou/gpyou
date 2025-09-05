import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import AdminLayoutClient from "./layout.client";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieHeader = cookies().toString();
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
  return <AdminLayoutClient>{children}</AdminLayoutClient>;
}
