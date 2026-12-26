import type { Metadata } from "next";
import { MyExamsView } from "@/components/practice/my-exams-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `My Exams — ${SITE_CONFIG.brand.name}`,
  description: "Manage your targeted competitive exams and countdown widgets.",
};

export default function MyExamsPage() {
  return <MyExamsView />;
}
