"use client";

import { useEffect, useRef } from "react";
import { SITE_CONFIG } from "@/config/site";

const FOOTER_COLUMNS = [
  {
    heading: "Practice",
    links: [
      { label: "Mock Tests", href: "#waitlist" },
      { label: "Weak Topics", href: "#waitlist", badge: "New" },
      { label: "Error Review", href: "#waitlist", badge: "New" },
      { label: "Rank Analytics", href: "#explore" },
    ],
  },
  {
    heading: "Exams",
    links: [
      { label: "JEE Main", href: "#explore" },
      { label: "JEE Advanced", href: "#explore" },
      { label: "NEET UG", href: "#explore" },
      { label: "TS & AP EAMCET", href: "#explore" },
      { label: "BITSAT & VITEEE", href: "#explore" },
    ],
  },
  {
    heading: "Resources",
    links: [
      { label: "Explore", href: "#explore" },
      { label: "Practice Deck", href: "#stack" },
      { label: "Trick Bits", href: "#stack" },
      { label: "Contact us", href: "#waitlist" },
    ],
  },
];

export function SiteFooter() {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const arcRef = useRef<HTMLDivElement | null>(null);
  const wordmarkRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;
    let currentProgress = 0;
    let targetProgress = 0;

    const readScrollTarget = () => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const vh = window.innerHeight;
      const stageH = stage.offsetHeight || 240;
      const visiblePx = vh - rect.top;
      // Stay hidden until reaching the bottom arc stage, then map scroll progress across its height
      targetProgress = Math.min(1, Math.max(0, (visiblePx - stageH * 0.14) / (stageH * 0.82)));
    };

    const tick = () => {
      // Very slow silky damping so arc and text settle gracefully as you scroll
      currentProgress += (targetProgress - currentProgress) * 0.032;
      if (Math.abs(targetProgress - currentProgress) < 0.0008) {
        currentProgress = targetProgress;
      }

      // Stage 1 (0 -> 0.58): Monochrome black & ash archery arc rises first
      const arcRaw = Math.min(1, Math.max(0, currentProgress / 0.58));
      const arcEased = 1 - Math.pow(1 - arcRaw, 3);

      const arc = arcRef.current;
      if (arc) {
        const arcTranslateY = (1 - arcEased) * 48;
        arc.style.transform = `translate3d(0, ${arcTranslateY}%, 0)`;
        arc.style.opacity = `${arcEased}`;
      }

      // Stage 2 (0.42 -> 1.0): Practice wordmark slowly reveals after the arc is in view
      const textRaw = Math.min(1, Math.max(0, (currentProgress - 0.42) / 0.58));
      const textEased = 1 - Math.pow(1 - textRaw, 3);

      const wordmark = wordmarkRef.current;
      if (wordmark) {
        const translateY = (1 - textEased) * 100;
        wordmark.style.transform = `translate3d(0, ${translateY}%, 0)`;
        wordmark.style.opacity = `${textEased}`;
      }

      if (Math.abs(targetProgress - currentProgress) > 0.0008) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const onScrollOrResize = () => {
      readScrollTarget();
      if (!rafId) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    readScrollTarget();
    currentProgress = targetProgress;
    tick();

    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize, { passive: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, []);

  return (
    <footer className="relative overflow-hidden bg-[#111111] text-white">
      {/* Crisp Curved White Apron Matching the Rounded Sheet Edge Above */}
      <div
        aria-hidden="true"
        className="h-8 w-full rounded-b-[28px] bg-white sm:h-10 sm:rounded-b-[38px]"
      />

      {/* Main Footer Navigation Columns */}
      <div className="mx-auto max-w-6xl px-5 pt-16 pb-10 sm:px-8 sm:pt-24 sm:pb-14">
        <div className="grid gap-12 md:grid-cols-12">
          {/* Left Wordmark */}
          <div className="md:col-span-5">
            <a
              href="#top"
              className="inline-block text-xl font-bold tracking-tight text-white transition-opacity hover:opacity-80"
            >
              {SITE_CONFIG.brand.name}
            </a>
          </div>

          {/* Right Link Columns */}
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-7">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading} className="space-y-4">
                <h3 className="text-[13px] font-medium text-white/45">{col.heading}</h3>
                <ul className="space-y-3 text-[14px]">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <a
                        href={link.href}
                        className="inline-flex items-center gap-2 font-medium text-white/90 transition-colors hover:text-white"
                      >
                        <span>{link.label}</span>
                        {"badge" in link && link.badge ? (
                          <span className="rounded-md bg-white/12 px-2 py-0.5 text-[11px] font-medium text-white/75">
                            {link.badge}
                          </span>
                        ) : null}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Copyright & Legal Row */}
        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-8 text-[13px] text-white/45 sm:mt-28 sm:flex-row sm:items-center">
          <p>
            © {SITE_CONFIG.brand.name} {SITE_CONFIG.brand.copyrightYear}.
          </p>

          <div className="flex flex-wrap items-center gap-6">
            <a href="#stack" className="transition-colors hover:text-white/80">
              Privacy
            </a>
            <a href="#stack" className="transition-colors hover:text-white/80">
              Terms
            </a>
            <a href="#waitlist" className="transition-colors hover:text-white/80">
              Support
            </a>

            <span className="hidden h-3.5 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

            <div className="flex items-center gap-4 text-white/50">
              <a
                href="#explore"
                aria-label={`${SITE_CONFIG.brand.name} videos`}
                className="transition-colors hover:text-white"
              >
                <svg className="size-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />
                </svg>
              </a>
              <a
                href="#explore"
                aria-label={`${SITE_CONFIG.brand.name} on X`}
                className="transition-colors hover:text-white"
              >
                <svg className="size-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.58-6.63 7.58H.48l8.6-9.83L0 1.15h7.59l5.24 6.93 6.07-6.93Zm-1.29 19.5h2.04L6.48 3.24H4.3L17.61 20.65Z" />
                </svg>
              </a>
              <a
                href="#explore"
                aria-label={`${SITE_CONFIG.brand.name} on LinkedIn`}
                className="transition-colors hover:text-white"
              >
                <svg className="size-3.5 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.36V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.45v6.29ZM5.34 7.43a2.06 2.06 0 1 1 0-4.12 2.06 2.06 0 0 1 0 4.12ZM7.12 20.45H3.56V9h3.56v11.45ZM22.23 0H1.77C.79 0 0 .77 0 1.72v20.56C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.72V1.72C24 .77 23.2 0 22.22 0Z" />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Large Monochrome Black & Ash Archery Board Arc + Smooth Scroll-Revealed Practice Wordmark */}
      <div
        ref={stageRef}
        data-testid="footer-wordmark-stage"
        className="relative mt-4 w-full overflow-hidden pt-24 pb-4 select-none sm:mt-10 sm:pt-48 sm:pb-6"
      >
        {/* Backside Large Monochrome Archery Target Arc (Black & Ash Only) */}
        <div
          ref={arcRef}
          data-testid="footer-archery-arc"
          aria-hidden="true"
          style={{ opacity: 0, transform: "translate3d(0, 42%, 0)" }}
          className="pointer-events-none absolute inset-0 flex items-end justify-center will-change-transform"
        >
          <svg
            viewBox="0 0 1440 360"
            preserveAspectRatio="xMidYMin slice"
            className="h-full w-full"
          >
            {/* Ring 1: Outer Light Ash Rim */}
            <circle
              cx="720"
              cy="932"
              r="920"
              fill="#2b2b2f"
              stroke="rgba(255,255,255,0.14)"
              strokeWidth="1.5"
            />
            {/* Ring 2: Deep Matte Black Ring */}
            <circle
              cx="720"
              cy="932"
              r="850"
              fill="#141416"
              stroke="rgba(255,255,255,0.09)"
              strokeWidth="1.5"
            />
            {/* Ring 3: Mid Ash Ring */}
            <circle
              cx="720"
              cy="932"
              r="780"
              fill="#252528"
              stroke="rgba(255,255,255,0.11)"
              strokeWidth="1.5"
            />
            {/* Ring 4: Matte Black Ring */}
            <circle
              cx="720"
              cy="932"
              r="710"
              fill="#111113"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="1.5"
            />
            {/* Ring 5: Dark Ash Ring */}
            <circle
              cx="720"
              cy="932"
              r="640"
              fill="#1f1f22"
              stroke="rgba(255,255,255,0.10)"
              strokeWidth="1.5"
            />
            {/* Ring 6: 10-Point Pitch Black Center Arc */}
            <circle
              cx="720"
              cy="932"
              r="570"
              fill="#0a0a0b"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        {/* Practice Name Revealing Smoothly Inside the Black & Ash Archery Arc on Scroll */}
        <div
          ref={wordmarkRef}
          data-testid="footer-wordmark"
          style={{ opacity: 0, transform: "translate3d(0, 100%, 0)" }}
          className="relative z-10 will-change-transform"
        >
          <p
            aria-hidden="true"
            className="mx-auto text-center text-[17.5vw] leading-[0.84] font-extrabold tracking-[-0.045em] text-[#e4e4e7]/75 sm:text-[14vw] sm:leading-[0.82]"
          >
            {SITE_CONFIG.brand.name}
          </p>
        </div>
      </div>
    </footer>
  );
}
