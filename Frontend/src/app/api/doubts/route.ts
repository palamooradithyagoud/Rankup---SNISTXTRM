import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();
  const targetPath = query ? `/api/doubts?${query}` : "/api/doubts";
  return proxyProgressToFastApi(request, targetPath, "GET");
}

export async function POST(request: NextRequest) {
  return proxyProgressToFastApi(request, "/api/doubts", "POST");
}
