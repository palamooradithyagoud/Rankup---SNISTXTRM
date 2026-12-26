import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ testId: string }> }
) {
  const { testId } = await context.params;
  const query = request.nextUrl.searchParams.toString();
  const basePath = `/api/mock-tests/${encodeURIComponent(testId)}`;
  return proxyProgressToFastApi(
    request,
    query ? `${basePath}?${query}` : basePath,
    "GET"
  );
}
