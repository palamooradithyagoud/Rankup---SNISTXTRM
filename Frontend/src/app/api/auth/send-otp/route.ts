import { NextResponse } from "next/server";
import { proxyToFastApi } from "@/lib/backend-proxy";

export async function POST(request: Request) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ detail: "Invalid request body." }, { status: 400 });
  }

  return proxyToFastApi("/api/auth/send-otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: rawBody,
  });
}
