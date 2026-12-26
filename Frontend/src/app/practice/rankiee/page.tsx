import type { Metadata } from "next";
import { RankieeView } from "@/components/practice/rankiee-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Rankiee — ${SITE_CONFIG.brand.name}`,
  description: "Track your leaderboard league rank and study insights with Rankiee.",
};

export default function RankieePage() {
  return <RankieeView />;
}
