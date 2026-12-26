import type { Metadata } from "next";
import { OnboardingFlow } from "@/components/onboarding/onboarding-flow";
import { SITE_CONFIG } from "@/config/site";

export const metadata: Metadata = {
  title: `Login — ${SITE_CONFIG.brand.name}`,
  description: `Choose your preparation stream on ${SITE_CONFIG.brand.name}.`,
};

export default function LoginPage() {
  return <OnboardingFlow />;
}
