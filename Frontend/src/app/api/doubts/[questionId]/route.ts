import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ questionId: string }> }
) {
  const { questionId } = await context.params;
  return proxyProgressToFastApi(
    request,
    `/api/doubts/${encodeURIComponent(questionId)}`,
    "PATCH"
  );
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ questionId: string }> }
) {
  const { questionId } = await context.params;
  const query = request.nextUrl.searchParams.toString();
  const basePath = `/api/doubts/${encodeURIComponent(questionId)}`;
  return proxyProgressToFastApi(
    request,
    query ? `${basePath}?${query}` : basePath,
    "DELETE"
  );
}
