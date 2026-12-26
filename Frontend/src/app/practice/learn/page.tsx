import type { Metadata } from "next";
import { LearnView } from "@/components/practice/learn-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Learning — ${SITE_CONFIG.brand.name}`,
  description:
    "Search study videos, one-shot lectures, and playlists directly inside Rank Up with progress tracking.",
};

export default function LearnPage() {
  return <LearnView />;
}
