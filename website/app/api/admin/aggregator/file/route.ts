import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

function artifactsDir() {
  return path.join(process.cwd(), "..", "gateway", "crates", "epoch-aggregator", "artifacts");
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const name = url.searchParams.get("name") || "";
  const ok = /^(epoch|merkle|root)-\d+\.(json|txt)$/.test(name);
  if (!ok) return NextResponse.json({ error: "invalid name" }, { status: 400 });
  const full = path.join(artifactsDir(), name);
  try {
    const data = await fs.readFile(full);
    const isJson = name.endsWith(".json");
    return new Response(data, {
      headers: {
        "content-type": isJson ? "application/json" : "text/plain; charset=utf-8",
        "content-disposition": `attachment; filename=${JSON.stringify(name)}`,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
}

