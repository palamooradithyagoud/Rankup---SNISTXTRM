import type { Metadata } from "next";
import { PracticeHome } from "@/components/practice/practice-home";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Practice Workspace — ${SITE_CONFIG.brand.name}`,
  description: "Your daily goal, practice sets, and chapter-wise PYQ bank.",
};

export default function PracticeWorkspacePage() {
  return <PracticeHome />;
}
