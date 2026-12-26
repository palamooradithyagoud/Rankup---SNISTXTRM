import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { FASTAPI_URL, getRequestOrigin, OAUTH_STATE_COOKIE_NAME } from "@/lib/backend-proxy";

export async function GET(request: Request) {
  const origin = getRequestOrigin(request);
  const parsedOrigin = new URL(origin);
  if (parsedOrigin.protocol === "http:" && parsedOrigin.hostname !== "localhost") {
    const portSuffix = parsedOrigin.port ? `:${parsedOrigin.port}` : "";
    return NextResponse.redirect(`http://localhost${portSuffix}/api/auth/google/login`);
  }

  const redirectUri = `${origin}/api/auth/google/callback`;

  try {
    const upstream = await fetch(
      `${FASTAPI_URL}/api/auth/google/url?${new URLSearchParams({ redirect_uri: redirectUri }).toString()}`,
      { cache: "no-store" }
    );

    if (!upstream.ok) {
      return NextResponse.redirect(`${origin}/login?google_error=not_configured`);
    }

    const data = (await upstream.json()) as { auth_url?: string };
    if (!data.auth_url) {
      return NextResponse.redirect(`${origin}/login?google_error=not_configured`);
    }

    const state = crypto.randomBytes(24).toString("hex");
    const targetUrl = new URL(data.auth_url);
    targetUrl.searchParams.set("state", state);

    const response = NextResponse.redirect(targetUrl.toString());
    response.cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/",
      maxAge: 600,
    });
    return response;
  } catch {
    return NextResponse.redirect(`${origin}/login?google_error=backend_offline`);
  }
}
