"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { EXAM_LOGOS } from "@/data/exams";
import { cn } from "@/lib/utils";

export function ExamShowcaseSection() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      const section = sectionRef.current;
      const stage = stageRef.current;
      const track = trackRef.current;
      if (!section || !stage || !track) return;

      const rect = section.getBoundingClientRect();
      const scrollableDistance = section.offsetHeight - stage.offsetHeight;
      const rawProgress = scrollableDistance > 0 ? -rect.top / scrollableDistance : 0;
      const progress = Math.min(1, Math.max(0, rawProgress));

      const stageW = stage.clientWidth;
      const trackW = track.scrollWidth;
      const startX = Math.max(stageW - 140, stageW * 0.78);
      const endX = -trackW + stageW * 0.35;
      const translateX = startX + (endX - startX) * progress;

      track.style.transform = `translate3d(${translateX}px, 0, 0)`;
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
      id="explore"
      ref={sectionRef}
      aria-label="Competitive exams showcase"
      className="relative h-[215vh] bg-[#1d1d1d] text-white"
    >
      <div
        ref={stageRef}
        className="sticky top-0 flex h-screen w-full items-center justify-center overflow-hidden"
      >
        {/* Larger Scroll-Driven Exam Logo Cards Sweeping Across the Middle */}
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center">
          <div
            ref={trackRef}
            data-testid="exam-logos-track"
            className="flex items-center gap-6 will-change-transform sm:gap-8"
          >
            {EXAM_LOGOS.map((exam, idx) => (
              <a
                key={exam.id}
                href="#waitlist"
                className={cn(
                  "pointer-events-auto flex h-[275px] w-[225px] shrink-0 flex-col justify-between rounded-[22px] border border-white/12 bg-gradient-to-b from-[#2b2b2e] via-[#222225] to-[#19191b] p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.48)] transition-transform duration-300 hover:-translate-y-1.5 sm:h-[310px] sm:w-[265px] sm:rounded-[24px] sm:p-4 lg:h-[330px] lg:w-[285px]",
                  idx % 2 === 0 ? "-rotate-2" : "rotate-1"
                )}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {exam.badges.map((badge) => (
                    <span
                      key={badge}
                      className="rounded-[6px] bg-white px-2 py-0.5 text-[10px] font-bold tracking-wider text-zinc-900"
                    >
                      {badge}
                    </span>
                  ))}
                </div>

                <div className="flex h-[132px] w-full items-center justify-center rounded-[15px] bg-white p-3.5 sm:h-[155px] sm:p-4">
                  <Image
                    src={exam.logoSrc}
                    alt={exam.logoAlt}
                    width={220}
                    height={120}
                    unoptimized
                    className="max-h-full w-auto max-w-full object-contain"
                  />
                </div>

                <div className="truncate">
                  <h3 className="truncate text-sm font-bold tracking-tight text-white sm:text-base">
                    {exam.name}
                  </h3>
                  <p className="mt-0.5 truncate text-[11px] text-white/60 sm:text-xs">
                    {exam.subtitle}
                  </p>
                </div>
              </a>
            ))}
          </div>
        </div>

        {/* Large Backside Headline Centered Behind Sweeping Cards */}
        <div className="relative z-10 mx-auto max-w-6xl px-4 text-center">
          <h2 className="text-[2.45rem] leading-[0.98] font-bold tracking-[-0.04em] text-white min-[400px]:text-5xl sm:text-7xl lg:text-[5.75rem] xl:text-[6.5rem]">
            <span className="block">Explore top exams,</span>
            <span className="mt-1 block font-serif text-[2.7rem] leading-[0.96] font-normal tracking-[-0.02em] min-[400px]:text-[3.35rem] sm:text-[5.25rem] lg:text-[6.25rem] xl:text-[7rem]">
              master every mark
            </span>
          </h2>
        </div>
      </div>
    </section>
  );
}
