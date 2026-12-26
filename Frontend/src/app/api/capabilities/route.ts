import { NextRequest, NextResponse } from "next/server";
import { queryCapabilities } from "@/data/catalog";
import type { CapabilityCategory, CapabilitySort } from "@/types/landing";

const VALID_CATEGORIES = new Set<CapabilityCategory>(["all", "mocks", "tricks", "rooms", "ranks"]);

const VALID_SORTS = new Set<CapabilitySort>(["featured", "score", "title"]);

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  const rawCategory = searchParams.get("category") ?? "all";
  const category: CapabilityCategory = VALID_CATEGORIES.has(rawCategory as CapabilityCategory)
    ? (rawCategory as CapabilityCategory)
    : "all";

  const rawSort = searchParams.get("sort") ?? "featured";
  const sort: CapabilitySort = VALID_SORTS.has(rawSort as CapabilitySort)
    ? (rawSort as CapabilitySort)
    : "featured";

  const q = searchParams.get("q") ?? "";
  const parsedPage = Number.parseInt(searchParams.get("page") ?? "1", 10);
  const parsedPageSize = Number.parseInt(searchParams.get("pageSize") ?? "6", 10);

  const response = queryCapabilities({
    category,
    q,
    sort,
    page: Number.isNaN(parsedPage) ? 1 : parsedPage,
    pageSize: Number.isNaN(parsedPageSize) ? 6 : parsedPageSize,
  });

  return NextResponse.json(response, {
    headers: {
      "Cache-Control": "no-store",
    },
  });
}
