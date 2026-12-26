import { cookies } from "next/headers";
import { NextResponse } from "next/server";

export const SESSION_COOKIE_NAME = "rankup_session";
export const OAUTH_STATE_COOKIE_NAME = "rankup_oauth_state";
export const GUEST_COOKIE_NAME = "rankup_guest_id";

export const FASTAPI_URL = (
  process.env.FASTAPI_URL ??
  process.env.NEXT_PUBLIC_API_URL ??
  "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export async function getForwardedAuthHeaders(
  extraHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return {
    ...(extraHeaders ?? {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export function getRequestOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.split(",")[0]?.trim();
  if (!host) {
    return url.origin;
  }
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwardedProto ? `${forwardedProto.replace(/:$/, "")}:` : url.protocol;
  return `${protocol}//${host}`;
}

export function attachSessionCookie(
  response: NextResponse,
  token: string,
  originOrUrl: string
): void {
  const isHttps = originOrUrl.startsWith("https://");
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function proxyToFastApi(path: string, init?: RequestInit): Promise<NextResponse> {
  try {
    const upstream = await fetch(`${FASTAPI_URL}${path}`, {
      ...init,
      cache: "no-store",
    });

    const text = await upstream.text();
    let payload: unknown = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { detail: text };
      }
    }

    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { detail: "Backend FastAPI server is not reachable on port 8000." },
      { status: 503 }
    );
  }
}

export async function proxyProgressToFastApi(
  request: Request,
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET"
): Promise<NextResponse> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  let guestId = cookieStore.get(GUEST_COOKIE_NAME)?.value;
  let createdGuestId: string | null = null;

  if (!guestId) {
    guestId = crypto.randomUUID();
    createdGuestId = guestId;
  }

  const headers: Record<string, string> = {
    "X-RankUp-Guest-Id": guestId,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let body: string | undefined;
  if (method === "POST" || method === "PATCH") {
    headers["Content-Type"] = "application/json";
    body = await request.text();
  }

  const response = await proxyToFastApi(path, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
  });

  if (createdGuestId) {
    const isHttps = getRequestOrigin(request).startsWith("https://");
    response.cookies.set(GUEST_COOKIE_NAME, createdGuestId, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  return response;
}
