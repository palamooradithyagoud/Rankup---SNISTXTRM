import type { Metadata } from "next";
import { CoinsView } from "@/components/practice/coins-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Coins & Levels — ${SITE_CONFIG.brand.name}`,
  description: "Track your earned coins and climb through the 30-level Rank Up progression path.",
};

export default function CoinsPage() {
  return <CoinsView />;
}
