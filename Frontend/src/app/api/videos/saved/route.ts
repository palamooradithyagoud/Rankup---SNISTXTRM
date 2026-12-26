import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  return proxyProgressToFastApi(request, "/api/videos/saved", "GET");
}
