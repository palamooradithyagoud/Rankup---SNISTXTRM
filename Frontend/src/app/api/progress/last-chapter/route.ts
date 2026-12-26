import { NextRequest } from "next/server";
import { proxyProgressToFastApi } from "@/lib/backend-proxy";

export async function POST(request: NextRequest) {
  return proxyProgressToFastApi(request, "/api/progress/last-chapter", "POST");
}
