import { proxyToFastApi } from "@/lib/backend-proxy";

export async function GET() {
  return proxyToFastApi("/api/auth/whatsapp/status", {
    method: "GET",
  });
}
