import { NextResponse } from "next/server";
import { getForwardedAuthHeaders, proxyToFastApi } from "@/lib/backend-proxy";

export async function POST(request: Request) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ detail: "Invalid request body." }, { status: 400 });
  }

  const headers = await getForwardedAuthHeaders({ "Content-Type": "application/json" });
  return proxyToFastApi("/api/auth/profile", {
    method: "POST",
    headers,
    body: rawBody,
  });
}
