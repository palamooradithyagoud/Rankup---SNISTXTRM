"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  ArrowUpRight,
  Bookmark,
  CheckCircle2,
  Crown,
  Flame,
  Heart,
  Play,
  Share2,
  Sparkles,
  Zap,
} from "lucide-react";
import {
  AngieMascot,
  ExieMascot,
  HepiMascot,
  SadieMascot,
} from "@/components/sections/mood-mascots";
import { EXAM_LOGOS } from "@/data/exams";

const REEL_BITES = [
  {
    id: "quad-roots",
    tag: "5 SEC TRICK",
    title: "Quadratic Roots Sum & Sign",
    meta: "JEE Main · Algebra",
    bg: "bg-[linear-gradient(155deg,#1d0f33_0%,#0f071c_100%)]",
    pill: "bg-[#e60099]",
  },
  {
    id: "org-reagent",
    tag: "60 SEC BIT",
    title: "Organic Reagent Flowchart",
    meta: "NEET UG · Chemistry",
    bg: "bg-[linear-gradient(155deg,#0f172a_0%,#111827_100%)]",
    pill: "bg-[#7c3aed]",
  },
  {
    id: "dim-elim",
    tag: "QUICK CHECK",
    title: "Dimensional Elimination",
    meta: "BITSAT · Physics",
    bg: "bg-[linear-gradient(155deg,#241038_0%,#10061e_100%)]",
    pill: "bg-[#f43f97]",
  },
  {
    id: "bypass-int",
    tag: "15 SEC HACK",
    title: "Definite Integral Symmetry",
    meta: "JEE Adv · Calculus",
    bg: "bg-[linear-gradient(155deg,#161b2e_0%,#0b0d17_100%)]",
    pill: "bg-[#e60099]",
  },
] as const;

const FRIENDS_ROOM = [
  {
    initials: "Y",
    name: "You",
    status: "Solved Q14 in 28s",
    color: "bg-[#e60099] text-white",
    done: true,
  },
  {
    initials: "I",
    name: "Ibrahim",
    status: "Solved Q14 in 34s",
    color: "bg-[#C893FE] text-zinc-950",
    done: true,
  },
  {
    initials: "E",
    name: "Eesha",
    status: "Checking AI hint…",
    color: "bg-white/15 text-white",
    done: false,
  },
] as const;

const PODIUM_ENTRIES = [
  {
    rank: 2,
    name: "Ibrahim",
    initials: "IB",
    xp: "24,800",
    streak: "42d",
    avatarClass: "bg-[#151d68] text-white",
    badgeClass: "bg-[#e2e8f0] text-zinc-900",
    pillarHeightClass: "h-28 sm:h-32",
    revealDelayClass: "delay-[800ms]",
    revealDurationClass: "duration-[900ms]",
  },
  {
    rank: 1,
    name: "You",
    initials: "YOU",
    xp: "32,450",
    streak: "84d",
    avatarClass: "bg-[#e60099] text-white",
    badgeClass: "bg-[#facc15] text-zinc-950",
    pillarHeightClass: "h-36 sm:h-44",
    revealDelayClass: "delay-[1450ms]",
    revealDurationClass: "duration-[1000ms]",
  },
  {
    rank: 3,
    name: "Eesha",
    initials: "EE",
    xp: "19,600",
    streak: "131d",
    avatarClass: "bg-white text-[#e60099]",
    badgeClass: "bg-[#fb923c] text-zinc-950",
    pillarHeightClass: "h-24 sm:h-28",
    revealDelayClass: "delay-[150ms]",
    revealDurationClass: "duration-[900ms]",
  },
] as const;

export function FeatureStackSection() {
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const cardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [podiumVisible, setPodiumVisible] = useState(false);

  useEffect(() => {
    const target = cardRefs.current[3];
    if (!target) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setPodiumVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.25 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;

    const update = () => {
      const slots = slotRefs.current;
      const cards = cardRefs.current;
      const isDesktopStack = window.innerWidth >= 1024;
      for (let i = 0; i < cards.length; i += 1) {
        const card = cards[i];
        const nextSlot = slots[i + 1];
        if (!card) continue;

        if (!isDesktopStack || !nextSlot) {
          card.style.transform = "translate3d(0, 0, 0) scale(1) rotate(0deg)";
          continue;
        }

        const currentRect = card.getBoundingClientRect();
        const nextRect = nextSlot.getBoundingClientRect();
        const distance = nextRect.top - currentRect.top;
        const threshold = Math.max(260, currentRect.height);
        const progress = Math.min(1, Math.max(0, 1 - distance / threshold));
        const scale = 1 - progress * 0.055;
        const tilt = (i % 2 === 0 ? -1 : 1) * progress * 2.4;

        card.style.transform = `translate3d(0, ${-progress * 10}px, 0) scale(${scale}) rotate(${tilt}deg)`;
      }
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
      id="stack"
      data-testid="feature-stack-section"
      aria-label="Practice core capabilities"
      className="relative overflow-x-clip bg-white py-14 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        {/* Card 1: Practice — Continuous Moving Official Exam Icons */}
        <div
          ref={(el) => {
            slotRefs.current[0] = el;
          }}
          className="mb-8 lg:sticky lg:top-16 lg:mb-16 lg:pb-10"
        >
          <div
            ref={(el) => {
              cardRefs.current[0] = el;
            }}
            data-testid="stack-card-practice"
            className="grid items-center gap-7 overflow-hidden rounded-[26px] bg-[#100622] p-6 text-white shadow-[0_28px_70px_rgba(10,4,22,0.22)] transition-transform duration-150 ease-out will-change-transform sm:gap-10 sm:rounded-[34px] sm:p-12 lg:grid-cols-12 lg:p-14"
          >
            <div className="space-y-4 sm:space-y-5 lg:col-span-6">
              <h2 className="text-[1.7rem] leading-[1.06] font-bold tracking-[-0.035em] sm:text-5xl sm:leading-[1.04]">
                Practice Like It&apos;s the Real Thing.
              </h2>
              <p className="max-w-md text-base leading-relaxed text-white/75 sm:text-lg">
                Timed mock tests across official exam patterns with instant score &amp; accuracy
                analytics.
              </p>
              <div className="pt-2">
                <a
                  href="#explore"
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-white px-5 py-3 text-sm font-semibold text-black shadow-none transition-colors duration-300 hover:bg-[#e60099] hover:text-white"
                >
                  <span>Start Mock Test</span>
                  <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
              </div>
            </div>

            <div className="flex justify-center lg:col-span-6 lg:justify-end">
              <div className="w-full max-w-[400px] overflow-hidden rounded-[24px] bg-white p-4 text-zinc-950 shadow-[0_24px_60px_rgba(0,0,0,0.45)] sm:p-5">
                {/* Continuous Moving Official Exam Logos Strip */}
                <div className="overflow-hidden rounded-2xl bg-[linear-gradient(120deg,#e9d5ff_0%,#f5d0fe_55%,#f0abfc_100%)] [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)] py-4">
                  <div className="animate-exam-marquee flex w-max items-center gap-3 hover:[animation-play-state:paused]">
                    {[...EXAM_LOGOS, ...EXAM_LOGOS].map((exam, idx) => (
                      <span
                        key={`${exam.id}-${idx}`}
                        title={exam.name}
                        className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white p-2 shadow-sm ring-1 ring-black/5"
                      >
                        <Image
                          src={exam.logoSrc}
                          alt={exam.logoAlt}
                          width={44}
                          height={44}
                          unoptimized
                          className="max-h-full w-auto max-w-full object-contain"
                        />
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-4 flex items-end justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold tracking-tight">Official Exam Mocks.</h3>
                    <p className="mt-1 text-xs leading-snug text-zinc-500">
                      JEE Main, JEE Adv, NEET, EAMCET, BITS &amp; VIT.
                    </p>
                  </div>
                  <a
                    href="#explore"
                    className="shrink-0 rounded-xl bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#e60099]"
                  >
                    Take a test
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 2: Trick Bits — Single Phone with Scrolling Shorts Video Feed */}
        <div
          ref={(el) => {
            slotRefs.current[1] = el;
          }}
          className="mb-8 lg:sticky lg:top-20 lg:mb-16 lg:pb-10"
        >
          <div
            ref={(el) => {
              cardRefs.current[1] = el;
            }}
            data-testid="stack-card-trick-bits"
            className="grid items-center gap-7 overflow-hidden rounded-[26px] bg-[#ebe8f6] p-6 text-zinc-950 shadow-[0_28px_70px_rgba(15,8,26,0.12)] transition-transform duration-150 ease-out will-change-transform sm:gap-10 sm:rounded-[34px] sm:p-12 lg:grid-cols-12 lg:p-14"
          >
            <div className="space-y-4 sm:space-y-5 lg:col-span-6">
              <h2 className="text-[1.7rem] leading-[1.06] font-bold tracking-[-0.035em] sm:text-5xl sm:leading-[1.04]">
                Learn in Trick Bits. Solve twice as fast.
              </h2>
              <p className="max-w-md text-base leading-relaxed text-zinc-600 sm:text-lg">
                Watch 60-second Trick Bits, shortcut derivations, and smart elimination patterns
                crafted for rank-boosting speed.
              </p>
              <div className="pt-2">
                <a
                  href="#explore"
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-zinc-950 px-5 py-3 text-sm font-semibold text-white shadow-none transition-colors duration-300 hover:bg-[#e60099]"
                >
                  <span>Explore Trick Bits</span>
                  <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
              </div>
            </div>

            {/* Single Phone Frame with Continuous Vertical Reels Scrolling */}
            <div className="flex justify-center lg:col-span-6 lg:justify-end">
              <div className="relative h-[340px] w-[196px] overflow-hidden rounded-[34px] border-[6px] border-zinc-900 bg-[#0b0714] shadow-[0_26px_60px_rgba(15,8,26,0.34)] sm:h-[380px] sm:w-[218px]">
                {/* Dynamic Island Notch */}
                <div
                  aria-hidden="true"
                  className="absolute top-2.5 left-1/2 z-20 h-4 w-16 -translate-x-1/2 rounded-full bg-black ring-1 ring-white/10"
                />

                {/* Vertical Auto-Scrolling Trick Bits Video Reel Feed */}
                <div className="animate-reels-scroll flex flex-col">
                  {[...REEL_BITES, ...REEL_BITES].map((reel, idx) => (
                    <div
                      key={`${reel.id}-${idx}`}
                      className={`relative flex h-[328px] shrink-0 flex-col justify-between p-4 pt-9 text-white sm:h-[368px] ${reel.bg}`}
                    >
                      <span className="inline-flex w-fit items-center gap-1 rounded-full bg-white/12 px-2.5 py-0.5 text-[9.5px] font-semibold tracking-wider text-white/95">
                        <Zap className="size-2.5 text-[#f43f97]" />
                        {reel.tag}
                      </span>

                      <div className="flex items-center justify-between gap-2">
                        <div className="flex-1" />
                        <span
                          className={`flex size-12 items-center justify-center rounded-full ${reel.pill} text-white shadow-lg`}
                        >
                          <Play className="ml-0.5 size-5 fill-current" />
                        </span>
                        <div className="flex flex-1 flex-col items-end gap-2.5 text-white/75">
                          <Heart className="size-4" />
                          <Bookmark className="size-4" />
                          <Share2 className="size-4" />
                        </div>
                      </div>

                      <div>
                        <p className="text-sm leading-snug font-bold">{reel.title}</p>
                        <p className="mt-1 text-[11px] text-white/65">{reel.meta}</p>
                        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-white/15">
                          <div className={`h-full w-2/3 rounded-full ${reel.pill}`} />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Practice with Friends & Personalised AI Agent (No Robot Icon) */}
        <div
          ref={(el) => {
            slotRefs.current[2] = el;
          }}
          className="mb-12 lg:sticky lg:top-24 lg:mb-16 lg:pb-10"
        >
          <div
            ref={(el) => {
              cardRefs.current[2] = el;
            }}
            data-testid="stack-card-ai-friends"
            className="grid items-center gap-7 overflow-hidden rounded-[26px] bg-[#0a0514] p-6 text-white shadow-[0_28px_70px_rgba(0,0,0,0.28)] transition-transform duration-150 ease-out will-change-transform sm:gap-10 sm:rounded-[34px] sm:p-12 lg:grid-cols-12 lg:p-14"
          >
            {/* Left Friends Practicing Together + AI Agent Panel */}
            <div className="order-2 flex justify-center lg:order-1 lg:col-span-6 lg:justify-start">
              <div className="w-full max-w-[420px] space-y-3 rounded-2xl border border-white/10 bg-[#140b26] p-4 shadow-[0_20px_50px_rgba(0,0,0,0.5)] sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                  <span className="text-xs font-semibold text-white">
                    Study Room #JEE-10 · Live Practice
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-medium text-emerald-300">
                    <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />3 Friends
                    Online
                  </span>
                </div>

                {/* Friends Practicing Together Rows */}
                <div className="space-y-2">
                  {FRIENDS_ROOM.map((friend) => (
                    <div
                      key={friend.name}
                      className="flex items-center justify-between rounded-xl bg-white/[0.04] px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`flex size-7 items-center justify-center rounded-full text-[11px] font-bold ${friend.color}`}
                        >
                          {friend.initials}
                        </span>
                        <div>
                          <p className="text-xs font-semibold text-white">{friend.name}</p>
                          <p className="text-[10.5px] text-white/60">{friend.status}</p>
                        </div>
                      </div>
                      {friend.done ? (
                        <CheckCircle2 className="size-4 text-emerald-400" />
                      ) : (
                        <span className="font-mono text-[10px] text-[#C893FE]">Live</span>
                      )}
                    </div>
                  ))}
                </div>

                {/* Personalised AI Agent Live Insight (Clean Monogram Badge, No Robot Icon) */}
                <div className="rounded-xl border border-[#C893FE]/30 bg-[#C893FE]/10 p-3">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[#C893FE] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-zinc-950">
                      AI AGENT
                    </span>
                    <span className="text-[11px] font-semibold text-[#C893FE]">
                      Personalised Feedback
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-white/85">
                    Eesha missed the sign in Rotational Inertia — queueing 2 fast Trick Bits for
                    your room now.
                  </p>
                </div>
              </div>
            </div>

            <div className="order-1 space-y-4 sm:space-y-5 lg:order-2 lg:col-span-6">
              <h2 className="text-[1.7rem] leading-[1.06] font-bold tracking-[-0.035em] sm:text-5xl sm:leading-[1.04]">
                Practice with Friends &amp; Personalised AI Agent.
              </h2>
              <p className="max-w-md text-base leading-relaxed text-white/75 sm:text-lg">
                Team up in live study rooms with friends while your personalised AI Agent catches
                weak steps and builds custom recovery sets in real time.
              </p>
              <div className="pt-2">
                <a
                  href="#explore"
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-white px-5 py-3 text-sm font-semibold text-black shadow-none transition-colors duration-300 hover:bg-[#e60099] hover:text-white"
                >
                  <span>Try Live Study Room</span>
                  <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Card 4: Gamification — 4 Corner Pop-Out Borderless Mascots + Animated Leaderboard */}
        <div
          ref={(el) => {
            slotRefs.current[3] = el;
          }}
          className="pb-6 lg:sticky lg:top-28 lg:pb-2"
        >
          <div
            ref={(el) => {
              cardRefs.current[3] = el;
            }}
            data-testid="stack-card-gamification"
            className="relative grid items-center gap-8 rounded-[26px] border border-zinc-200 bg-white px-5 pt-16 pb-20 text-zinc-950 shadow-[0_28px_70px_rgba(15,8,26,0.1)] transition-transform duration-150 ease-out will-change-transform sm:gap-10 sm:rounded-[34px] sm:px-14 sm:py-16 lg:grid-cols-12 lg:px-16"
          >
            {/* 4 Reference Mascots Popping Unclipped From All 4 Corners (No Card Backgrounds) */}
            <AngieMascot className="animate-mascot-float pointer-events-none absolute -top-7 -left-2.5 z-20 size-20 -rotate-[12deg] sm:-top-12 sm:-left-9 sm:size-32 lg:size-36" />
            <ExieMascot className="animate-mascot-float pointer-events-none absolute -top-7 -right-2.5 z-20 size-20 rotate-[10deg] [animation-delay:0.35s] sm:-top-12 sm:-right-9 sm:size-32 lg:size-36" />
            <SadieMascot className="animate-mascot-float pointer-events-none absolute -bottom-7 -left-2.5 z-20 size-20 rotate-[10deg] [animation-delay:0.7s] sm:-bottom-12 sm:-left-9 sm:size-32 lg:size-36" />
            <HepiMascot className="animate-mascot-float pointer-events-none absolute -right-2.5 -bottom-7 z-20 size-20 -rotate-[10deg] [animation-delay:1.05s] sm:-right-9 sm:-bottom-12 sm:size-32 lg:size-36" />

            {/* Left Animated Top-3 Podium Leaderboard */}
            <div className="relative z-10 order-2 flex justify-center lg:order-1 lg:col-span-6 lg:justify-start">
              <div
                data-testid="gamification-podium"
                className="relative w-full max-w-[430px] overflow-hidden rounded-2xl bg-[linear-gradient(180deg,#ffffff_66%,#eef1f5_66%,#eef1f5_91%,#ffffff_91%)] px-2 pt-4 pb-0 sm:px-5 sm:pt-8"
              >
                <div className="grid grid-cols-3 items-end gap-2 sm:gap-5">
                  {PODIUM_ENTRIES.map((entry) => (
                    <div
                      key={entry.rank}
                      data-testid={`podium-place-${entry.rank}`}
                      className={`flex flex-col items-center transition-all ease-out ${entry.revealDurationClass} ${entry.revealDelayClass} ${
                        podiumVisible
                          ? "translate-y-0 scale-100 opacity-100"
                          : "translate-y-10 scale-95 opacity-0"
                      }`}
                    >
                      {entry.rank === 1 && (
                        <Crown
                          className={`mb-1 size-5 fill-[#facc15] text-[#eab308] transition-all delay-[2000ms] duration-700 sm:size-7 ${
                            podiumVisible
                              ? "translate-y-0 scale-100 opacity-100"
                              : "translate-y-3 scale-75 opacity-0"
                          }`}
                        />
                      )}

                      <div className="relative mb-1.5 sm:mb-2">
                        <div
                          className={`flex size-12 items-center justify-center rounded-full text-xs font-black tracking-tight shadow-md ring-[3px] ring-white sm:size-16 sm:text-base sm:ring-4 ${entry.avatarClass}`}
                        >
                          {entry.rank === 3 ? (
                            <ArrowUpRight className="size-6 stroke-[2.75] text-[#e60099] sm:size-7" />
                          ) : (
                            entry.initials
                          )}
                        </div>
                        <span
                          className={`absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full text-[10px] font-extrabold shadow-xs sm:size-6 sm:text-xs ${entry.badgeClass}`}
                        >
                          {entry.rank}
                        </span>
                      </div>

                      <p className="max-w-[80px] truncate text-center text-xs font-bold tracking-tight text-zinc-950 sm:max-w-[95px] sm:text-sm">
                        {entry.name}
                      </p>

                      <div className="mt-1 mb-2.5 inline-flex items-center gap-1 rounded-full border border-zinc-100 bg-white px-2 py-0.5 text-[10px] font-bold text-[#e60099] shadow-xs sm:mb-3 sm:px-2.5 sm:text-xs">
                        <Sparkles className="size-2.5 fill-[#e60099] text-[#e60099] sm:size-3" />
                        <span>{entry.xp}</span>
                      </div>

                      <div
                        className={`flex w-full flex-col items-center justify-between rounded-t-2xl bg-[linear-gradient(180deg,#ebf0f7_0%,#7b8ca4_100%)] pt-2.5 pb-3 sm:pt-3 sm:pb-3.5 ${entry.pillarHeightClass}`}
                      >
                        <span className="text-2xl leading-none font-black text-white/35 select-none sm:text-4xl">
                          {entry.rank}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-700/75 px-2 py-0.5 text-[10px] font-bold text-white sm:px-2.5 sm:text-[11px]">
                          <Flame className="size-2.5 fill-white text-white sm:size-3" />
                          {entry.streak}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="relative z-10 order-1 space-y-4 sm:space-y-5 lg:order-2 lg:col-span-6">
              <h2 className="text-[1.7rem] leading-[1.06] font-bold tracking-[-0.035em] sm:text-5xl sm:leading-[1.04]">
                Gamification. Climb the Leaderboard.
              </h2>
              <p className="max-w-md text-base leading-relaxed text-zinc-600 sm:text-lg">
                Crack daily accuracy challenges, build unstoppable study streaks, race peers on live
                speed leaderboards, and earn XP rewards every session.
              </p>
              <div className="pt-2">
                <a
                  href="#explore"
                  className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl bg-zinc-950 px-5 py-3 text-sm font-semibold text-white shadow-none transition-colors duration-300 hover:bg-[#e60099]"
                >
                  <span>Explore Competitions</span>
                  <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
