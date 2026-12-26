import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();
  return proxyProgressToFastApi(
    request,
    query ? `/api/mock-tests?${query}` : "/api/mock-tests",
    "GET"
  );
}

export async function POST(request: NextRequest) {
  return proxyProgressToFastApi(request, "/api/mock-tests", "POST");
}
