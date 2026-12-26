import type { Metadata } from "next";
import { ExamOverview } from "@/components/practice/exam-overview";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `JEE Main — ${SITE_CONFIG.brand.name}`,
  description: "Track subject progress, target exam countdown, and PYQ analytics.",
};

export default function ExamFreshPage() {
  return <ExamOverview />;
}
