import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ testId: string }> }
) {
  const { testId } = await context.params;
  return proxyProgressToFastApi(
    request,
    `/api/mock-tests/${encodeURIComponent(testId)}/submit`,
    "POST"
  );
}
