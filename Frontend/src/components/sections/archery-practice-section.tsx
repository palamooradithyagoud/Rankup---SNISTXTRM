"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Sticky scroll-driven archery showcase:
 * Pulls and launches an arrow from the left geometric archer across the viewport
 * into the right-side target board, revealing the centered practice CTA on impact.
 */
export function ArcheryPracticeSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bowNockRef = useRef<HTMLDivElement | null>(null);
  const bullseyeRef = useRef<HTMLDivElement | null>(null);
  const arrowRef = useRef<HTMLDivElement | null>(null);
  const stringTopRef = useRef<SVGLineElement | null>(null);
  const stringBottomRef = useRef<SVGLineElement | null>(null);
  const [struck, setStruck] = useState(false);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      const section = sectionRef.current;
      const stage = stageRef.current;
      const bowNock = bowNockRef.current;
      const bullseye = bullseyeRef.current;
      const arrow = arrowRef.current;
      if (!section || !stage || !bowNock || !bullseye || !arrow) return;

      const rect = section.getBoundingClientRect();
      const scrollableDistance = section.offsetHeight - stage.offsetHeight;
      const rawProgress = scrollableDistance > 0 ? -rect.top / scrollableDistance : 0;
      const progress = Math.min(1, Math.max(0, rawProgress));

      const stageRect = stage.getBoundingClientRect();
      const nockRect = bowNock.getBoundingClientRect();
      const targetRect = bullseye.getBoundingClientRect();

      const arrowWidth = arrow.offsetWidth || 220;
      const startLeft = nockRect.left - stageRect.left;
      const endLeft = targetRect.left + targetRect.width / 2 - stageRect.left - arrowWidth;

      // 0..0.18 draws bowstring deeper; 0.18..0.88 launches arrow into target center
      const pullRatio =
        progress < 0.18 ? progress / 0.18 : Math.max(0, 1 - (progress - 0.18) / 0.08);
      const flightProgress = progress <= 0.18 ? 0 : Math.min(1, (progress - 0.18) / 0.7);
      const easedFlight = 1 - Math.pow(1 - flightProgress, 2.2);

      const drawBackOffset = -pullRatio * 14;
      const currentLeft = startLeft + drawBackOffset + (endLeft - startLeft) * easedFlight;
      const centerY = targetRect.top + targetRect.height / 2 - stageRect.top;

      arrow.style.transform = `translate3d(${currentLeft}px, ${centerY}px, 0) translateY(-50%)`;

      const nockX =
        152 -
        pullRatio * 14 +
        (progress >= 0.18 ? (1 - Math.max(0, 1 - (progress - 0.18) / 0.08)) * 54 : 0);
      const nockY = 154;
      if (stringTopRef.current && stringBottomRef.current) {
        const clampedX = Math.min(206, Math.max(138, nockX));
        stringTopRef.current.setAttribute("x2", `${clampedX}`);
        stringTopRef.current.setAttribute("y2", `${nockY}`);
        stringBottomRef.current.setAttribute("x1", `${clampedX}`);
        stringBottomRef.current.setAttribute("y1", `${nockY}`);
      }

      const hasHit = progress >= 0.88;
      setStruck((prev) => (prev !== hasHit ? hasHit : prev));
    };

    const scheduleUpdate = () => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, []);

  return (
    <section
      id="waitlist"
      ref={sectionRef}
      data-testid="waitlist-archer-section"
      data-struck={struck ? "true" : "false"}
      aria-label="Precision archery showcase"
      className="relative h-[220vh] border-b border-border/70 bg-[#fcfbfe]"
    >
      <div
        ref={stageRef}
        className="sticky top-0 flex h-screen w-full items-center justify-between overflow-hidden pb-28 sm:pb-0"
      >
        {/* Left: Flat Solid #C893FE Geometric Archer Aligned Vertically With Target Bullseye */}
        <div className="relative z-10 ml-1 flex shrink-0 translate-y-[15%] items-center sm:ml-6 lg:ml-10">
          <div className="relative h-[171px] w-[148px] min-[390px]:h-[195px] min-[390px]:w-[168px] sm:h-[420px] sm:w-[363px] lg:h-[480px] lg:w-[415px]">
            <svg viewBox="0 0 380 440" className="size-full" aria-hidden="true">
              {/* Drawn Bow Limb */}
              <path
                d="M 206,12 Q 334,174 184,384"
                fill="none"
                stroke="#C893FE"
                strokeWidth="3.5"
                strokeLinecap="round"
              />

              {/* Taut Bowstring */}
              <line
                ref={stringTopRef}
                x1="206"
                y1="12"
                x2="152"
                y2="154"
                stroke="#C893FE"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <line
                ref={stringBottomRef}
                x1="152"
                y1="154"
                x2="184"
                y2="384"
                stroke="#C893FE"
                strokeWidth="3"
                strokeLinecap="round"
              />

              {/* Geometric Upper Torso, Head & Outstretched Arm */}
              <polygon
                points="76,58 136,64 136,105 158,118 162,152 266,162 286,134 312,170 286,204 248,204 170,212 20,212 14,132 76,94"
                fill="#C893FE"
              />

              {/* Geometric Lower Stance */}
              <polygon
                points="82,288 166,236 182,428 114,428 108,396 98,428 62,428"
                fill="#C893FE"
              />
            </svg>

            {/* Nock anchor at (152 / 380 = 40%, 154 / 440 = 35%) */}
            <div
              ref={bowNockRef}
              aria-hidden="true"
              className="pointer-events-none absolute top-[35%] left-[40%] size-1"
            />
          </div>
        </div>

        {/* Solid Flying Arrow Driven by Scroll */}
        <div
          ref={arrowRef}
          data-testid="waitlist-arrow"
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-20 flex w-[90px] items-center will-change-transform min-[390px]:w-[105px] sm:w-[230px] lg:w-[260px]"
        >
          <div className="h-[2.5px] w-full rounded-full bg-[#110a1a] sm:h-[3.5px]" />
          <div
            className="size-0 shrink-0 border-y-[4px] border-l-[8px] border-y-transparent border-l-[#110a1a] sm:border-y-[5px] sm:border-l-[10px]"
            aria-hidden="true"
          />
        </div>

        {/* Middle Message Revealed After Arrow Hits the Target Board (below scene on mobile, dead-center on sm+) */}
        <div
          data-testid="waitlist-hit-message"
          aria-hidden={!struck}
          className={cn(
            "pointer-events-none absolute bottom-5 left-1/2 z-30 w-[min(460px,calc(100vw-2rem))] -translate-x-1/2 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2",
            struck ? "pointer-events-auto" : "pointer-events-none"
          )}
        >
          <div
            className={cn(
              "flex flex-col items-center rounded-2xl bg-[#fcfbfe]/90 px-4 py-3 text-center backdrop-blur-[2px] transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] sm:bg-transparent sm:p-0 sm:backdrop-blur-none",
              struck ? "translate-y-0 scale-100 opacity-100" : "translate-y-4 scale-95 opacity-0"
            )}
          >
            <h2 className="text-[1.6rem] leading-[0.98] font-extrabold tracking-[-0.04em] text-[#11141a] min-[390px]:text-[1.75rem] sm:text-[2.75rem]">
              Turn weak topics
              <br />
              into marks.
            </h2>
            <p className="mt-2.5 text-sm leading-snug font-normal text-[#3b4049] sm:mt-3 sm:text-lg">
              Take mock tests, review your mistakes,
              <br className="hidden sm:inline" /> and practice what you missed.
            </p>
            <a
              href="#explore"
              className="group relative mt-4 inline-flex items-center gap-2 overflow-hidden rounded-lg bg-black px-5 py-2.5 text-sm font-semibold text-white shadow-none transition-colors duration-300 sm:mt-5"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 size-6 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-[#e60099] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[12]"
              />
              <span className="relative z-10">Start practicing</span>
              <ArrowRight className="relative z-10 size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
            </a>
          </div>
        </div>

        {/* Right: Concentric Angled Archery Target Board */}
        <div className="relative z-10 flex shrink-0 items-center justify-end">
          <div className="relative h-[196px] w-[98px] min-[390px]:h-[225px] min-[390px]:w-[112px] sm:h-[460px] sm:w-[230px] lg:h-[520px] lg:w-[260px]">
            <svg viewBox="0 0 260 520" className="size-full" aria-hidden="true">
              {/* Outer rim shadow (flat subtle tint) */}
              <ellipse cx="228" cy="262" rx="205" ry="252" fill="#ece8f4" />

              {/* Ring 1: Outer Cream Target Face */}
              <ellipse
                cx="235"
                cy="260"
                rx="205"
                ry="252"
                fill="#fcf4d9"
                stroke="#d6c58b"
                strokeWidth="2.5"
              />

              {/* Ring 2 */}
              <ellipse
                cx="235"
                cy="260"
                rx="164"
                ry="202"
                fill="#fdf9ea"
                stroke="#dfd09b"
                strokeWidth="1.5"
              />

              {/* Ring 3 */}
              <ellipse
                cx="235"
                cy="260"
                rx="123"
                ry="151"
                fill="#f3e8ff"
                stroke="#d8b4fe"
                strokeWidth="1.5"
              />

              {/* Ring 4 (#C893FE matching Archer) */}
              <ellipse cx="235" cy="260" rx="82" ry="101" fill="#C893FE" />

              {/* Ring 5 (Magenta) */}
              <ellipse cx="235" cy="260" rx="44" ry="54" fill="#d81b78" />

              {/* Ring 6 (10-Point Black Center Bullseye) */}
              <ellipse cx="235" cy="260" rx="18" ry="22" fill="#110a1a" />

              {/* Impact ripple on bullseye hit */}
              {struck && (
                <ellipse
                  cx="235"
                  cy="260"
                  rx="28"
                  ry="34"
                  fill="none"
                  stroke="#d81b78"
                  strokeWidth="2.5"
                  className="animate-ping opacity-60"
                />
              )}
            </svg>

            {/* Bullseye impact point at exact concentric center (235 / 260 = 90.38%, 260 / 520 = 50%) */}
            <div
              ref={bullseyeRef}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-[90.38%] size-1"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
