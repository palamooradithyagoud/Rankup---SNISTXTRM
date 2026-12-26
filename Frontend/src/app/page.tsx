import { LandingShell } from "@/components/layout/landing-shell";
import {
  ArcheryPracticeSection,
  ExamShowcaseSection,
  FeatureStackSection,
} from "@/components/sections";

export default function HomePage() {
  return (
    <LandingShell>
      {/* Scroll-driven dark charcoal exam logo showcase directly below hero */}
      <ExamShowcaseSection />

      {/* Scroll-driven archery impact reveal section */}
      <ArcheryPracticeSection />

      {/* Sticky 4-card feature stack (Practice, Trick Bits, Friends & AI Agent, Gamification) */}
      <FeatureStackSection />
    </LandingShell>
  );
}
