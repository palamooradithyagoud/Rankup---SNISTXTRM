import type { Metadata } from "next";
import { NotebooksView } from "@/components/practice/notebooks-view";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Notebooks — ${SITE_CONFIG.brand.name}`,
  description: "Review your Doubt Queue and Roughnote workspace.",
};

export default function NotebooksPage() {
  return <NotebooksView />;
}
