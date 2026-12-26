import { NextResponse } from "next/server";
import { attachSessionCookie, FASTAPI_URL, getForwardedAuthHeaders } from "@/lib/backend-proxy";

export async function POST(request: Request) {
  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ detail: "Invalid request body." }, { status: 400 });
  }

  try {
    const headers = await getForwardedAuthHeaders({ "Content-Type": "application/json" });
    const upstream = await fetch(`${FASTAPI_URL}/api/auth/verify-otp`, {
      method: "POST",
      headers,
      body: rawBody,
      cache: "no-store",
    });

    const data = (await upstream.json().catch(() => ({}))) as {
      verified?: boolean;
      phone?: string;
      session_token?: string;
      user?: unknown;
      detail?: string;
    };

    const sessionToken = data.session_token;
    const safePayload = { ...data };
    delete safePayload.session_token;
    const response = NextResponse.json(safePayload, { status: upstream.status });
    if (upstream.ok && sessionToken) {
      attachSessionCookie(response, sessionToken, request.url);
    }
    return response;
  } catch {
    return NextResponse.json(
      { detail: "Backend FastAPI server is not reachable on port 8000." },
      { status: 503 }
    );
  }
}
