import type { Metadata } from "next";
import { DailyGoalView } from "@/components/practice/daily-goal-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Your Daily Goal — ${SITE_CONFIG.brand.name}`,
  description: "Track your daily questions solved, streak progress, and monthly calendar.",
};

export default function DailyGoalPage() {
  return <DailyGoalView />;
}
