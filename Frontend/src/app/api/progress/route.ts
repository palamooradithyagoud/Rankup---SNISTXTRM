import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();
  const path = query ? `/api/progress?${query}` : "/api/progress";
  return proxyProgressToFastApi(request, path, "GET");
}
