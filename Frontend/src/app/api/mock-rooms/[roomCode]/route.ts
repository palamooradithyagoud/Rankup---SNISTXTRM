import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await context.params;
  const query = request.nextUrl.searchParams.toString();
  const basePath = `/api/mock-rooms/${encodeURIComponent(roomCode)}`;
  return proxyProgressToFastApi(
    request,
    query ? `${basePath}?${query}` : basePath,
    "GET"
  );
}
