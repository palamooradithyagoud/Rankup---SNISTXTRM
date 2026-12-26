import { NextResponse } from "next/server";
import { getPlatformMetrics } from "@/data/catalog";

export async function GET() {
  const metrics = getPlatformMetrics("server-fetch");

  return NextResponse.json(metrics, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
