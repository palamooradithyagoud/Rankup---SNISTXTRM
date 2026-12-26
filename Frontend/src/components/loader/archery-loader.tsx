"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLenis } from "lenis/react";
import { ArrowRight } from "lucide-react";
import { ArcheryTargetSvg } from "@/components/loader/archery-target-svg";
import { SITE_CONFIG } from "@/config/site";
import { cn } from "@/lib/utils";

export type LoaderPhase = "loading" | "impact" | "docking" | "done";

interface ArcheryLoaderProps {
  skipOnMount?: boolean;
  onPhaseChange?: (phase: LoaderPhase) => void;
  onLogoReveal?: () => void;
}

interface DockTransform {
  x: number;
  y: number;
  scale: number;
}

export function ArcheryLoader({
  skipOnMount = false,
  onPhaseChange,
  onLogoReveal,
}: ArcheryLoaderProps) {
  const [phase, setPhase] = useState<LoaderPhase>(skipOnMount ? "done" : "loading");
  const [dockTransform, setDockTransform] = useState<DockTransform | null>(null);
  const lenis = useLenis();
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const svgWrapperRef = useRef<HTMLDivElement | null>(null);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onLogoRevealRef = useRef(onLogoReveal);

  useEffect(() => {
    onPhaseChangeRef.current = onPhaseChange;
    onLogoRevealRef.current = onLogoReveal;
  }, [onPhaseChange, onLogoReveal]);

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const updatePhase = useCallback((next: LoaderPhase) => {
    setPhase(next);
    onPhaseChangeRef.current?.(next);
  }, []);

  const handleSkip = useCallback(() => {
    clearScheduled();
    updatePhase("done");
  }, [clearScheduled, updatePhase]);

  useEffect(() => {
    if (skipOnMount) {
      return;
    }

    clearScheduled();

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const loadingMs = prefersReducedMotion ? 180 : SITE_CONFIG.loader.loadingDurationMs;
    const impactMs = prefersReducedMotion ? 220 : SITE_CONFIG.loader.impactDurationMs;
    const dockMs = prefersReducedMotion ? 120 : SITE_CONFIG.loader.dockDurationMs;
    const revealOffsetMs = prefersReducedMotion ? 40 : Math.round(dockMs * 0.62);

    const impactTimer = window.setTimeout(() => {
      updatePhase("impact");
    }, loadingMs);

    const dockTimer = window.setTimeout(() => {
      updatePhase("docking");

      rafRef.current = window.requestAnimationFrame(() => {
        const wrapper = svgWrapperRef.current;
        const targetSlot = document.querySelector<HTMLElement>('[data-testid="brand-target-slot"]');

        if (!wrapper || !targetSlot) {
          return;
        }

        const srcRect = wrapper.getBoundingClientRect();
        const destRect = targetSlot.getBoundingClientRect();

        // Outer ring diameter of shrunk board in 600x600 viewBox is 440 * 0.55 = 242 units
        const visualDiameter = srcRect.width * (242 / 600);
        const destScale = visualDiameter > 0 ? destRect.width / visualDiameter : 0.16;

        const srcCenterX = srcRect.left + srcRect.width / 2;
        const srcCenterY = srcRect.top + srcRect.height / 2;
        const destCenterX = destRect.left + destRect.width / 2;
        const destCenterY = destRect.top + destRect.height / 2;

        setDockTransform({
          x: destCenterX - srcCenterX,
          y: destCenterY - srcCenterY,
          scale: destScale,
        });
      });
    }, loadingMs + impactMs);

    const revealTimer = window.setTimeout(
      () => {
        onLogoRevealRef.current?.();
      },
      loadingMs + impactMs + revealOffsetMs
    );

    const doneTimer = window.setTimeout(
      () => {
        onLogoRevealRef.current?.();
        updatePhase("done");
      },
      loadingMs + impactMs + dockMs
    );

    timersRef.current = [impactTimer, dockTimer, revealTimer, doneTimer];

    return () => {
      clearScheduled();
    };
  }, [skipOnMount, clearScheduled, updatePhase]);

  useEffect(() => {
    if (phase === "loading" || phase === "impact") {
      document.body.style.overflow = "hidden";
      lenis?.stop();
    } else {
      document.body.style.overflow = "";
      lenis?.start();
    }
    return () => {
      document.body.style.overflow = "";
      lenis?.start();
    };
  }, [phase, lenis]);

  if (phase === "done") {
    return null;
  }

  const hasStruck = phase === "impact" || phase === "docking";
  const isDocking = phase === "docking";

  return (
    <div
      data-testid="archery-loader"
      data-phase={phase}
      role="status"
      aria-live="polite"
      aria-label={
        hasStruck
          ? "Bullseye hit on 10 point black center. Moving to hero."
          : "Loading archery target intro."
      }
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center overflow-hidden px-6",
        isDocking && "pointer-events-none"
      )}
    >
      {/* Pure white loader backdrop that fades out while the target glides to top-left */}
      <div
        aria-hidden="true"
        className={cn(
          "absolute inset-0 bg-white transition-opacity duration-350 ease-out",
          isDocking ? "opacity-0" : "opacity-100"
        )}
      />

      {/* Target + embedded arrow that glides smoothly from screen center to navbar logo slot */}
      <div
        ref={svgWrapperRef}
        className="relative z-10 flex items-center justify-center transition-transform duration-[480ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
        style={{
          transform: dockTransform
            ? `translate3d(${dockTransform.x}px, ${dockTransform.y}px, 0) scale(${dockTransform.scale})`
            : "translate3d(0px, 0px, 0) scale(1)",
        }}
      >
        <ArcheryTargetSvg
          idPrefix="loader"
          hasStruck={hasStruck}
          animateIntro
          animateArrow
          showShockwave={!isDocking}
          className="h-[min(88vw,380px)] w-[min(88vw,380px)] sm:h-[520px] sm:w-[520px] md:h-[580px] md:w-[580px]"
        />
      </div>

      {/* Discreet skip action */}
      {!isDocking && (
        <button
          type="button"
          onClick={handleSkip}
          className="group absolute right-6 bottom-6 z-20 inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-600 shadow-xs transition-colors hover:border-zinc-400 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span>Skip intro</span>
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </button>
      )}
    </div>
  );
}
