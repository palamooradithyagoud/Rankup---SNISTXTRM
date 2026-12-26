import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await context.params;
  return proxyProgressToFastApi(
    request,
    `/api/mock-rooms/${encodeURIComponent(roomCode)}/progress`,
    "POST"
  );
}
