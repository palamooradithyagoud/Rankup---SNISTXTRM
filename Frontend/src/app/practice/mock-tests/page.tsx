import type { Metadata } from "next";
import { Suspense } from "react";
import { MockTestsView } from "@/components/practice/mock-tests-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Mock Tests — ${SITE_CONFIG.brand.name}`,
  description: "Custom JEE Mock Tests and Friend Mock Rooms.",
};

export default function MockTestsPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0B0C10]" />}>
      <MockTestsView />
    </Suspense>
  );
}
