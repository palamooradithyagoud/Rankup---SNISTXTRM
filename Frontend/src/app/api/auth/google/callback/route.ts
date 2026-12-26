import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  attachSessionCookie,
  FASTAPI_URL,
  getRequestOrigin,
  OAUTH_STATE_COOKIE_NAME,
} from "@/lib/backend-proxy";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = getRequestOrigin(request);
  const error = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  if (error) {
    return NextResponse.redirect(`${origin}/login?google_error=cancelled`);
  }

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(OAUTH_STATE_COOKIE_NAME)?.value;
  if (!code || !state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(`${origin}/login?google_error=invalid_state`);
  }

  try {
    const redirectUri = `${origin}/api/auth/google/callback`;
    const upstream = await fetch(`${FASTAPI_URL}/api/auth/google/callback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, redirect_uri: redirectUri }),
      cache: "no-store",
    });

    if (!upstream.ok) {
      return NextResponse.redirect(`${origin}/login?google_error=auth_failed`);
    }

    const data = (await upstream.json()) as {
      session_token?: string;
      user?: {
        phone_verified?: boolean;
        onboarding_completed?: boolean;
      };
    };
    if (!data.session_token) {
      return NextResponse.redirect(`${origin}/login?google_error=auth_failed`);
    }

    const isReturningUser = Boolean(data.user?.phone_verified && data.user?.onboarding_completed);
    const destination = isReturningUser ? `${origin}/practice` : `${origin}/login?auth=google`;
    const response = NextResponse.redirect(destination);
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    attachSessionCookie(response, data.session_token, origin);
    if (isReturningUser) {
      response.cookies.set("rankup_welcome_fx", "1", {
        httpOnly: false,
        sameSite: "lax",
        secure: origin.startsWith("https://"),
        path: "/",
        maxAge: 60,
      });
    }
    return response;
  } catch {
    return NextResponse.redirect(`${origin}/login?google_error=backend_offline`);
  }
}
