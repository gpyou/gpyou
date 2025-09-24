import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { GATEWAY_BASE } from "@/lib/env";

const AUTH_ME_PATH = "/api/auth/me";

function joinBase(base: string, path: string) {
  const trimmedBase = base.trim().replace(/\/$/, "");
  if (!trimmedBase) {
    throw new Error("Gateway base URL is not configured");
  }
  return `${trimmedBase}${path}`;
}

export async function GET(request: Request) {
  let target: string;
  try {
    target = joinBase(GATEWAY_BASE, AUTH_ME_PATH);
  } catch (error) {
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 500 }
    );
  }

  const cookieStore = await cookies();
  const cookieHeader = cookieStore.toString();

  try {
    const upstream = await fetch(target, {
      headers: {
        Cookie: cookieHeader,
        Accept: request.headers.get("accept") ?? "application/json",
      },
      cache: "no-store",
      credentials: "include",
    });

    const headers = new Headers();

    const setCookieValues = (
      upstream.headers as Headers & {
        getSetCookie?: () => string[];
      }
    ).getSetCookie?.();
    if (setCookieValues && setCookieValues.length > 0) {
      setCookieValues.forEach((cookie) => {
        headers.append("set-cookie", cookie);
      });
    }

    upstream.headers.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (lowerKey === "content-length") return;
      if (lowerKey === "set-cookie") {
        if (!setCookieValues) {
          headers.append(key, value);
        }
        return;
      }
      headers.append(key, value);
    });

    return new NextResponse(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Failed to reach auth service" },
      { status: 502 }
    );
  }
}

export const dynamic = "force-dynamic";
