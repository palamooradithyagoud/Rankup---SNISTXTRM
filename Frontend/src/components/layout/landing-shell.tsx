"use client";

import { useCallback, useState, type ReactNode } from "react";
import { SiteHeader } from "@/components/layout/header/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { ArcheryLoader, type LoaderPhase } from "@/components/loader/archery-loader";
import { HeroSection } from "@/components/sections/hero-section";

interface LandingShellProps {
  children: ReactNode;
}

export function LandingShell({ children }: LandingShellProps) {
  const [loaderPhase, setLoaderPhase] = useState<LoaderPhase>("loading");
  const [logoRevealed, setLogoRevealed] = useState(false);

  const handleLogoReveal = useCallback(() => {
    setLogoRevealed(true);
  }, []);

  const isLoaderBlocking = loaderPhase === "loading" || loaderPhase === "impact";
  const pillVisible = logoRevealed || loaderPhase === "done";
  const logoReady = loaderPhase === "done";

  return (
    <>
      <ArcheryLoader onPhaseChange={setLoaderPhase} onLogoReveal={handleLogoReveal} />

      <div
        data-testid="landing-content"
        aria-hidden={isLoaderBlocking}
        className="flex min-h-screen flex-col bg-white"
      >
        <SiteHeader pillVisible={pillVisible} logoReady={logoReady} />
        <main className="flex-1">
          <HeroSection />
          {children}
        </main>
        <SiteFooter />
      </div>
    </>
  );
}
