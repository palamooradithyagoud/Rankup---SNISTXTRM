"use client";

import "lenis/dist/lenis.css";
import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ReactLenis, useLenis } from "lenis/react";

const INERTIAL_SCROLL_OPTIONS = {
  // Lower lerp + gentle wheelMultiplier creates a slow, heavy, silky inertial glide
  lerp: 0.055,
  wheelMultiplier: 0.82,
  touchMultiplier: 0.9,
  smoothWheel: true,
  syncTouch: true,
  syncTouchLerp: 0.06,
  touchInertiaExponent: 1.85,
  autoRaf: true,
  anchors: false,
  respectReducedMotion: true,
} as const;

function AnchorSmoothScrollBridge() {
  const lenis = useLenis();

  useEffect(() => {
    if (!lenis) return;

    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest("a[href]");
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if (anchor.target && anchor.target !== "_self") return;

      let parsed: URL;
      try {
        parsed = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (
        parsed.origin !== window.location.origin ||
        parsed.pathname !== window.location.pathname ||
        !parsed.hash
      ) {
        return;
      }

      const rawHash = decodeURIComponent(parsed.hash);
      const element = rawHash === "#top" ? null : document.getElementById(rawHash.slice(1));
      if (rawHash !== "#top" && !element) return;

      event.preventDefault();
      window.history.replaceState(null, "", `${parsed.pathname}${parsed.search}${parsed.hash}`);

      lenis.scrollTo(rawHash === "#top" ? 0 : element!, {
        offset: rawHash === "#top" ? 0 : -76,
        duration: 1.55,
        easing: (t) => 1 - Math.pow(1 - t, 3.6),
      });
    };

    document.addEventListener("click", handleClick);
    return () => {
      document.removeEventListener("click", handleClick);
    };
  }, [lenis]);

  return null;
}

export function SmoothScrollProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (pathname !== "/") {
    return <>{children}</>;
  }

  return (
    <ReactLenis root options={INERTIAL_SCROLL_OPTIONS}>
      <AnchorSmoothScrollBridge />
      {children}
    </ReactLenis>
  );
}
