import { getForwardedAuthHeaders, proxyToFastApi } from "@/lib/backend-proxy";

export async function GET() {
  const headers = await getForwardedAuthHeaders();
  return proxyToFastApi("/api/auth/me", {
    method: "GET",
    headers,
  });
}
