import { NextRequest } from "next/server";
import { proxyToFastApi } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();
  const path = query ? `/api/videos/playlist?${query}` : "/api/videos/playlist";
  return proxyToFastApi(path, { method: "GET" });
}
