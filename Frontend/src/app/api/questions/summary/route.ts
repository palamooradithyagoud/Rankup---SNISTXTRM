import { NextRequest } from "next/server";
import { proxyToFastApi } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();
  const path = query ? `/api/questions/summary?${query}` : "/api/questions/summary";
  return proxyToFastApi(path, { method: "GET" });
}
