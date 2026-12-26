"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Calendar, ChevronRight, Menu } from "lucide-react";
import {
  HomeTabIcon,
  NotebooksTabIcon,
  RankieeTabIcon,
  TestsTabIcon,
  TrickBitsTabIcon,
} from "@/components/practice/nav-icons";
import { CoinIconSvg } from "@/components/practice/coin-icon-svg";
import { HeroBannerCarousel } from "@/components/practice/hero-banner-carousel";
import { StreakFlameSvg } from "@/components/practice/streak-flame-svg";
import { SyncedReactionImage } from "@/components/practice/synced-reaction-image";
import {
  AngieMascot,
  ExieMascot,
  HepiMascot,
  SadieMascot,
} from "@/components/sections/mood-mascots";
import { ALL_PRACTICE_EXAMS, ENGINEERING_EXAMS } from "@/data/exams";
import {
  computeDailyGoalView,
  computeGoalStreakDays,
  ensureDailyGoalInitialized,
  getDailyGoalSnapshot,
  getExamCountdown,
  getLocalDateKey,
  getServerDailyGoalSnapshot,
  subscribeDailyGoal,
  type MascotMood,
} from "@/lib/daily-goal";
import {
  getQuestionProgressSnapshot,
  getResolvedQuestionProgress,
  getServerQuestionProgressSnapshot,
  subscribeQuestionProgress,
} from "@/lib/question-progress";
import {
  clearLoginCelebration,
  clearStudentProfile,
  getProfileSnapshot,
  getServerProfileSnapshot,
  hasLoginCelebration,
  preloadHepiCoinsAudio,
  preloadHighFiveAudio,
  preloadReactionAudio,
  stopHighFiveAudio,
  subscribeProfile,
  syncStudentProfileFromAuthUser,
  type AuthUserProfile,
} from "@/lib/student-profile";
import { cn } from "@/lib/utils";

const MOOD_UI_MAP: Record<
  MascotMood,
  {
    Component: typeof HepiMascot;
    tag: string;
    subtitle: string;
    tagClass: string;
    barClass: string;
    frameClass: string;
  }
> = {
  hepi: {
    Component: HepiMascot,
    tag: "Hepi",
    subtitle: "Ready to practice today",
    tagClass: "border-[#085cf6]/35 bg-[#085cf6]/15 text-blue-300",
    barClass: "bg-[#085cf6]",
    frameClass: "border-[#085cf6]/30 bg-white/[0.08]",
  },
  sadie: {
    Component: SadieMascot,
    tag: "Sadie",
    subtitle: "No Qs solved since yesterday",
    tagClass: "border-[#792bc8]/40 bg-[#792bc8]/20 text-purple-300",
    barClass: "bg-[#792bc8]",
    frameClass: "border-[#792bc8]/35 bg-white/[0.08]",
  },
  angie: {
    Component: AngieMascot,
    tag: "Angie",
    subtitle: "2+ days without practice!",
    tagClass: "border-[#ed1448]/40 bg-[#ed1448]/20 text-rose-300",
    barClass: "bg-[#ed1448]",
    frameClass: "border-[#ed1448]/35 bg-white/[0.08]",
  },
  exie: {
    Component: ExieMascot,
    tag: "Exie",
    subtitle: "Halfway crushed — keep going!",
    tagClass: "border-[#ffbd08]/35 bg-[#ffbd08]/15 text-amber-300",
    barClass: "bg-[#ffbd08]",
    frameClass: "border-[#ffbd08]/35 bg-white/[0.08]",
  },
};

const FORMULA_TABS = [
  { id: 0, widthClass: "w-12" },
  { id: 1, widthClass: "w-14" },
  { id: 2, widthClass: "w-16" },
] as const;

const FORMULA_SKELETON_CARDS = [0, 1, 2] as const;

const DRAWER_LINKS = [
  { label: "Profile", href: null },
  { label: "Target Exams", href: "/practice/exams" },
  { label: "Study Streak", href: "/practice/daily-goal" },
  { label: "Learning Videos", href: "/practice/learn" },
  { label: "Help desk", href: null },
] as const;

type TabId = "home" | "tricks" | "sprint" | "tests" | "notes";
const BOTTOM_TABS: { id: TabId; label: string; Icon: typeof HomeTabIcon }[] = [
  { id: "home", label: "Home", Icon: HomeTabIcon },
  { id: "tricks", label: "Trick Bits", Icon: TrickBitsTabIcon },
  { id: "sprint", label: "Rankiee", Icon: RankieeTabIcon },
  { id: "tests", label: "Tests", Icon: TestsTabIcon },
  { id: "notes", label: "Notebooks", Icon: NotebooksTabIcon },
];

// Uses shared daily-goal store helpers from @/lib/daily-goal

export function PracticeHome() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [isScrolled, setIsScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showHighFive, setShowHighFive] = useState(false);
  const highFiveDismissTimerRef = useRef<number | null>(null);
  const [todayKey, setTodayKey] = useState<string | null>(null);
  const [mockCardVisible, setMockCardVisible] = useState(false);
  const mockCardRef = useRef<HTMLElement | null>(null);
  const profile = useSyncExternalStore(
    subscribeProfile,
    getProfileSnapshot,
    getServerProfileSnapshot
  );
  const dailyGoalState = useSyncExternalStore(
    subscribeDailyGoal,
    getDailyGoalSnapshot,
    getServerDailyGoalSnapshot
  );
  const rawQuestionProgress = useSyncExternalStore(
    subscribeQuestionProgress,
    getQuestionProgressSnapshot,
    getServerQuestionProgressSnapshot
  );
  const questionProgress = getResolvedQuestionProgress(rawQuestionProgress);
  const goalView = computeDailyGoalView(dailyGoalState, todayKey);
  const streakDays = computeGoalStreakDays(todayKey, dailyGoalState, goalView.solvedToday);
  const totalCoins = questionProgress.coins;
  const moodUi = MOOD_UI_MAP[goalView.mood];
  const MascotComponent = moodUi.Component;

  const firstExamId = profile?.exams?.[0];
  const primaryExam =
    ALL_PRACTICE_EXAMS.find((exam) => exam.id === firstExamId) ?? ENGINEERING_EXAMS[0];
  const selectedIds = profile?.exams ?? [];
  const selectedIdSet = new Set(selectedIds);
  const otherSelectedExams = selectedIds
    .filter((id) => id !== primaryExam.id)
    .map((id) => ALL_PRACTICE_EXAMS.find((exam) => exam.id === id))
    .filter((exam): exam is NonNullable<typeof exam> => Boolean(exam));
  const baseExamPool = profile?.stream === "medical" ? ALL_PRACTICE_EXAMS : ENGINEERING_EXAMS;
  const unselectedCatalogExams = baseExamPool.filter(
    (exam) => exam.id !== primaryExam.id && !selectedIdSet.has(exam.id)
  );
  const pyqBankExams = [...otherSelectedExams, ...unselectedCatalogExams, primaryExam];
  const countdown = getExamCountdown(
    primaryExam.id,
    profile?.examYear ?? "2027",
    todayKey,
    profile?.examDates?.[primaryExam.id]
  );
  const studentDisplayName = profile?.name?.trim() || "Student";
  const studentFirstName = studentDisplayName.split(/\s+/)[0] || studentDisplayName;
  const studentInitial = studentFirstName.charAt(0).toUpperCase() || "P";

  useEffect(() => {
    const key = getLocalDateKey();
    ensureDailyGoalInitialized(key, true);
    preloadHepiCoinsAudio();
    preloadReactionAudio();
    // Sync client calendar date after mount so SSR prerendering stays deterministic
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTodayKey(key);
  }, []);

  const dismissHighFive = () => {
    if (highFiveDismissTimerRef.current !== null) {
      window.clearTimeout(highFiveDismissTimerRef.current);
      highFiveDismissTimerRef.current = null;
    }
    stopHighFiveAudio();
    setShowHighFive(false);
  };

  const scheduleHighFiveDismiss = () => {
    if (highFiveDismissTimerRef.current !== null) {
      window.clearTimeout(highFiveDismissTimerRef.current);
    }
    highFiveDismissTimerRef.current = window.setTimeout(() => {
      highFiveDismissTimerRef.current = null;
      stopHighFiveAudio();
      setShowHighFive(false);
    }, 3400);
  };

  useEffect(() => {
    if (!hasLoginCelebration()) return;
    preloadHighFiveAudio();
    const showTimer = window.setTimeout(() => {
      clearLoginCelebration();
      setShowHighFive(true);
    }, 0);
    // Fallback auto-dismiss if slow network delays image readiness
    highFiveDismissTimerRef.current = window.setTimeout(() => {
      highFiveDismissTimerRef.current = null;
      stopHighFiveAudio();
      setShowHighFive(false);
    }, 5200);
    return () => {
      window.clearTimeout(showTimer);
      if (highFiveDismissTimerRef.current !== null) {
        window.clearTimeout(highFiveDismissTimerRef.current);
        highFiveDismissTimerRef.current = null;
      }
      stopHighFiveAudio();
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean; user?: AuthUserProfile | null } | null) => {
        if (!active || !data?.authenticated || !data.user?.onboarding_completed) return;
        syncStudentProfileFromAuthUser(data.user);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleLogout = async () => {
    setMenuOpen(false);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local profile and navigate to login even if request fails transiently
    }
    clearStudentProfile();
    router.push("/login");
  };

  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 48);
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    const node = mockCardRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        setMockCardVisible(entry.isIntersecting);
      },
      { threshold: 0.2 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <main
      data-testid="practice-page"
      className="flex min-h-screen w-full justify-center bg-[#18181b] text-white"
    >
      <div className="relative flex min-h-screen w-full max-w-[460px] overflow-x-clip bg-[linear-gradient(90deg,#202024_0%,#24252a_25%,#373247_50%,#51426e_75%,#675193_100%)]">
        {/* Left Profile Slide-Out Menu Drawer (Revealed Underneath Scaled App Sheet) */}
        <aside
          data-testid="practice-profile-drawer"
          aria-hidden={!menuOpen}
          className={cn(
            "fixed inset-y-0 left-1/2 z-10 flex w-full max-w-[460px] -translate-x-1/2 flex-col justify-between px-6 pt-8 pb-10 transition-opacity duration-300",
            menuOpen ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
          )}
        >
          <div className="max-w-[235px]">
            <p className="text-xl font-bold tracking-tight text-white">Menu</p>

            {/* Rounded Square Avatar Block */}
            <div className="mt-6 flex size-24 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.08] text-3xl font-bold text-white shadow-sm">
              {studentInitial}
            </div>

            <div className="mt-5">
              <p className="text-base leading-snug font-bold tracking-wide text-white uppercase">
                {profile?.name?.trim() || "Practice Student"}
              </p>
              <p className="mt-1 text-xs font-medium text-zinc-400">ID : PR-2027-01</p>
            </div>

            <nav aria-label="Profile menu" className="mt-8 space-y-5">
              {DRAWER_LINKS.map((item) =>
                item.href ? (
                  <Link
                    key={item.label}
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="block w-full text-left text-[15px] font-medium text-zinc-200 transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => setMenuOpen(false)}
                    className="block w-full text-left text-[15px] font-medium text-zinc-200 transition-colors hover:text-white"
                  >
                    {item.label}
                  </button>
                )
              )}

              <div className="h-px w-full bg-white/12" />

              <button
                type="button"
                onClick={() => {
                  void handleLogout();
                }}
                className="block w-full text-left text-[15px] font-medium text-zinc-400 transition-colors hover:text-white"
              >
                Logout
              </button>
            </nav>
          </div>
        </aside>

        {/* Main Practice Workspace Sheet (Scales & Slides Right When Menu Opens) */}
        <div
          onClick={menuOpen ? () => setMenuOpen(false) : undefined}
          className={cn(
            "relative z-20 flex min-h-screen w-full flex-col bg-[#1d1d1d] pb-26 transition-[transform,border-radius] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]",
            menuOpen
              ? "translate-x-[66%] scale-[0.82] cursor-pointer overflow-hidden rounded-[28px] shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
              : "transform-none rounded-none"
          )}
        >
          {/* Compact Floating Navbar Revealed After Scrolling (Seamless Curved Arch + Double Rings) */}
          <div
            data-testid="practice-scrolled-navbar"
            aria-hidden={!isScrolled || menuOpen}
            className={cn(
              "fixed top-0 left-1/2 z-40 w-full max-w-[460px] -translate-x-1/2 drop-shadow-[0_12px_24px_rgba(0,0,0,0.48)] transition-[transform,opacity,visibility] duration-300 ease-out",
              isScrolled && !menuOpen
                ? "pointer-events-auto visible translate-y-0 opacity-100"
                : "pointer-events-none invisible -translate-y-5 opacity-0"
            )}
          >
            <div className="relative bg-[#28282d] px-4 pt-3 pb-3">
              <div className="flex items-center justify-between">
                {/* Left Profile Trigger (Transparent Background) */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(true);
                  }}
                  aria-label="Open profile menu"
                  className="relative flex size-10 shrink-0 items-center justify-center bg-transparent text-base font-bold text-white transition-opacity hover:opacity-85"
                >
                  <span>{studentInitial}</span>
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 bottom-0.5 flex size-3.5 items-center justify-center bg-[#28282d]"
                  >
                    <Menu className="size-2.5 text-zinc-300" />
                  </span>
                </button>

                {/* Center Capsule Pill with Active Mascot & Daily Goal Summary (Opens Daily Goal Page) */}
                <Link
                  href="/practice/daily-goal"
                  data-testid="scrolled-daily-goal-pill"
                  data-mood={goalView.mood}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Daily goal ${goalView.solvedToday} of ${goalView.dailyGoal} questions`}
                  className="flex items-center gap-2.5 rounded-full border border-white/25 bg-white/[0.06] px-3 py-1 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] transition-colors hover:border-white/40"
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-full border p-0.5",
                      moodUi.frameClass
                    )}
                  >
                    <MascotComponent className="size-5.5" />
                  </span>
                  <div className="flex flex-col leading-tight">
                    <span className="text-[10.5px] font-medium text-zinc-300">
                      Daily goal · {moodUi.tag}
                    </span>
                    <span className="text-[11.5px] font-semibold text-white">
                      ({goalView.solvedToday}/{goalView.dailyGoal} Qs)
                    </span>
                  </div>
                  <ChevronRight className="size-3.5 shrink-0 text-zinc-300" />
                </Link>

                {/* Right Streak Flame Link (Transparent Background) */}
                <Link
                  href="/practice/daily-goal"
                  data-testid="scrolled-streak-link"
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`Streak: ${streakDays} ${streakDays === 1 ? "day" : "days"}`}
                  className="relative flex size-10 shrink-0 items-center justify-center bg-transparent transition-opacity hover:opacity-85"
                >
                  <StreakFlameSvg idPrefix="scrolled-nav-flame" className="size-7 shrink-0" />
                  <span className="absolute right-0 bottom-0 flex min-w-4 items-center justify-center rounded-full bg-[#28282d] px-1 text-[10.5px] leading-[14px] font-bold text-white tabular-nums">
                    {streakDays}
                  </span>
                </Link>
              </div>

              {/* Seamless Bottom Concave Lip Connecting Left Curve -> Straight Hairline -> Right Curve */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-full right-0 left-0 h-[24px]"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" className="absolute top-0 left-0">
                  <path d="M 0,0 L 24,0 C 10,0 0,10 0,24 Z" fill="#28282d" />
                  <path
                    d="M 24,0.5 C 10.5,0.5 0.5,10.5 0.5,24"
                    fill="none"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="1"
                  />
                </svg>
                <div className="absolute top-0 right-6 left-6 h-px bg-white/[0.12]" />
                <svg width="24" height="24" viewBox="0 0 24 24" className="absolute top-0 right-0">
                  <path d="M 0,0 L 24,0 L 24,24 C 24,10 14,0 0,0 Z" fill="#28282d" />
                  <path
                    d="M 0,0.5 C 13.5,0.5 23.5,10.5 23.5,24"
                    fill="none"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="1"
                  />
                </svg>
              </div>
            </div>
          </div>

          {/* Initial Top Header (Greeting + Utility Chips + Daily Goal Track) */}
          <header
            data-testid="practice-top-navbar"
            className="border-b border-white/10 bg-[#1d1d1d] px-4 pt-4 pb-3.5"
          >
            <div className="flex items-center justify-between pb-3.5">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-testid="practice-menu-trigger"
                  onClick={() => setMenuOpen(true)}
                  aria-label="Open profile menu"
                  className="relative flex size-9 shrink-0 items-center justify-center bg-transparent text-base font-semibold text-white transition-opacity hover:opacity-85"
                >
                  <span>{studentInitial}</span>
                  <span
                    aria-hidden="true"
                    className="absolute right-0 bottom-0 flex size-3.5 items-center justify-center bg-[#1d1d1d]"
                  >
                    <Menu className="size-2.5 text-zinc-300" />
                  </span>
                </button>
                <h1 className="text-sm font-semibold tracking-tight text-white">
                  Hey, {studentFirstName}
                </h1>
              </div>

              <Link
                href="/practice/coins"
                data-testid="practice-coins-badge"
                aria-label={`Coins: ${totalCoins}`}
                className="inline-flex items-center gap-1.5 bg-transparent px-1 py-0.5 transition-opacity hover:opacity-85"
              >
                <CoinIconSvg idPrefix="practice-header-coin" className="size-5 shrink-0" />
                <span className="text-xs font-bold text-amber-300 tabular-nums">{totalCoins}</span>
              </Link>
            </div>

            <section aria-label="Daily goal progress" data-testid="daily-goal-section">
              <Link
                href="/practice/daily-goal"
                className="flex items-center justify-between gap-3 rounded-[16px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] px-3.5 py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors hover:border-white/25"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-[11.5px] font-medium text-zinc-300">Your daily goal</p>
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] leading-none font-semibold",
                        moodUi.tagClass
                      )}
                    >
                      {moodUi.tag}
                    </span>
                  </div>

                  <div className="mt-1 flex items-center gap-2">
                    <p className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-white">
                      <span>
                        ({goalView.solvedToday}/{goalView.dailyGoal} Qs)
                      </span>
                      <ArrowRight className="size-3 text-zinc-400" />
                    </p>
                    <span className="truncate text-[11px] text-zinc-400">
                      {goalView.mood === "hepi" && goalView.solvedToday > 0
                        ? `${streakDays}-day streak · keep solving!`
                        : moodUi.subtitle}
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-label="Daily questions solved"
                    aria-valuenow={goalView.solvedToday}
                    aria-valuemin={0}
                    aria-valuemax={goalView.dailyGoal}
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]"
                  >
                    <div
                      style={{ width: `${goalView.progressPct}%` }}
                      className={cn(
                        "h-full rounded-full transition-[width] duration-300 ease-out",
                        moodUi.barClass
                      )}
                    />
                  </div>
                </div>

                <div
                  data-testid="daily-goal-mascot"
                  data-mood={goalView.mood}
                  className={cn(
                    "relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border p-1 transition-colors duration-300",
                    moodUi.frameClass
                  )}
                >
                  <MascotComponent className="size-12" />
                </div>
              </Link>
            </section>
          </header>

          {/* Hero Event Carousel (Rankiee Banner Ready WebPs) */}
          <HeroBannerCarousel />

          {/* Compact Bento Grid (1 Card Left + 2 Stacked Cards Right with First Selected Exam Top-Right) */}
          <section
            aria-label="Practice modules skeleton"
            data-testid="practice-bento-skeleton"
            className="mt-3.5 px-4"
          >
            <div className="grid h-[156px] grid-cols-2 grid-rows-2 gap-2.5 sm:h-[170px]">
              {/* Left Full-Height Card: Exam Countdown (Click to manage targeted exams) */}
              <Link
                href="/practice/exams"
                data-testid="bento-card-left"
                className="relative row-span-2 flex flex-col justify-between overflow-hidden rounded-[18px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_10px_24px_rgba(0,0,0,0.22)] transition-colors hover:border-white/25"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <Image
                      src={primaryExam.logoSrc}
                      alt={primaryExam.label}
                      width={18}
                      height={18}
                      unoptimized
                      className="size-4.5 shrink-0 rounded-full object-contain"
                    />
                    <p className="truncate text-[12px] font-bold tracking-tight text-white uppercase sm:text-[13px]">
                      {primaryExam.label} {countdown.targetYear}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 text-zinc-400">
                    <Calendar className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
                    <span className="truncate text-[12px] font-medium">{countdown.dateLabel}</span>
                  </div>
                </div>

                <div>
                  <p className="text-[2.2rem] leading-none font-extrabold tracking-tight text-[#ffa00a] tabular-nums sm:text-[2.4rem]">
                    {countdown.daysLeft ?? "--"}
                  </p>
                  <p className="mt-1 text-[12px] font-medium text-zinc-400">Days Left</p>
                </div>
              </Link>

              {/* Right Top Card: First Selected Exam From Onboarding */}
              <Link
                href="/practice/exam"
                data-testid="bento-card-right-top"
                className="relative flex flex-col justify-between overflow-hidden rounded-[18px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_10px_24px_rgba(0,0,0,0.22)] transition-colors hover:border-white/25"
              >
                <div className="relative z-10 pr-8">
                  <p className="truncate text-[13px] leading-tight font-bold text-white">
                    {primaryExam.label}
                  </p>
                  <p className="mt-0.5 truncate text-[10.5px] text-zinc-400">{primaryExam.meta}</p>
                </div>
                <Image
                  src={primaryExam.logoSrc}
                  alt={primaryExam.label}
                  width={48}
                  height={48}
                  unoptimized
                  className="pointer-events-none absolute -right-2 -bottom-2 size-12 rounded-full object-contain"
                />
              </Link>

              {/* Right Bottom Card: Courses (Opens /practice/learn Video Learning Section) */}
              <Link
                href="/practice/learn"
                data-testid="bento-card-right-bottom"
                className="relative flex flex-col justify-between overflow-hidden rounded-[18px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.07),0_10px_24px_rgba(0,0,0,0.22)] transition-colors hover:border-white/25"
              >
                <div className="relative z-10 pr-14">
                  <p className="truncate text-[13px] leading-tight font-bold text-white">Courses</p>
                </div>
                <Image
                  src="/images/notebook-pen.png"
                  alt="Courses notebook and pen"
                  width={96}
                  height={96}
                  unoptimized
                  className="pointer-events-none absolute -right-6 -bottom-7 size-22 object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.5)] sm:size-24"
                />
              </Link>
            </div>
          </section>

          {/* Chapter-wise PYQ Bank 2-Row Horizontal Grid with Larger Official Exam SVG Logos */}
          <section
            aria-label="Chapter wise PYQ bank"
            data-testid="practice-pyq-skeleton"
            className="mt-5 px-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold tracking-tight text-white">Chapter wise PYQ Bank</h2>
              <Link
                href="/practice/exams"
                className="text-[11px] font-semibold tracking-wide text-zinc-400 uppercase hover:text-white"
              >
                View All
              </Link>
            </div>

            <div className="mt-3 grid [scrollbar-width:none] auto-cols-[132px] grid-flow-col grid-rows-2 gap-2.5 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden">
              {pyqBankExams.map((exam) => (
                <button
                  key={exam.id}
                  type="button"
                  data-testid={`pyq-exam-card-${exam.id}`}
                  onClick={() => router.push("/practice/exam")}
                  className="relative flex h-[84px] flex-col justify-between overflow-hidden rounded-[16px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-3 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.07)] transition-colors hover:border-white/25"
                >
                  <span className="z-10 line-clamp-2 max-w-[92px] text-[12px] leading-tight font-medium text-white">
                    {exam.label}
                  </span>
                  <Image
                    src={exam.logoSrc}
                    alt={exam.label}
                    width={48}
                    height={48}
                    unoptimized
                    className="pointer-events-none absolute -right-2 -bottom-2 size-12 rounded-full object-contain"
                  />
                </button>
              ))}
            </div>
          </section>

          {/* Formula Cards Folder-Tabbed Skeleton */}
          <section
            aria-label="Formula cards skeleton"
            data-testid="practice-formula-skeleton"
            className="mt-5 px-4 pb-2"
          >
            <h2 className="text-sm font-bold tracking-tight text-white">Formula Cards</h2>

            <div aria-hidden="true" className="mt-3">
              {/* Subject Folder Tabs */}
              <div className="flex items-end overflow-hidden">
                {FORMULA_TABS.map((tab, idx) => (
                  <div
                    key={tab.id}
                    className={cn(
                      "flex items-center gap-2 px-3 py-2.5",
                      idx === 0
                        ? "rounded-t-2xl border border-b-0 border-white/[0.11] bg-[#27272b] shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
                        : "bg-transparent opacity-70"
                    )}
                  >
                    <span className="size-5 shrink-0 rounded-md border border-white/10 bg-white/[0.09]" />
                    <span className={cn("h-3 rounded bg-white/[0.12]", tab.widthClass)} />
                  </div>
                ))}
              </div>

              {/* Connected Tab Panel */}
              <div className="rounded-tr-2xl rounded-b-2xl border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
                <div className="flex items-center justify-between">
                  <div className="h-3 w-24 rounded bg-white/[0.09]" />
                  <span className="text-[11px] font-semibold tracking-wide text-zinc-400 uppercase">
                    View All
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2.5">
                  {FORMULA_SKELETON_CARDS.map((item) => (
                    <div
                      key={item}
                      className="flex h-[126px] flex-col justify-between rounded-xl border border-white/10 bg-[#1d1d1d] p-2.5"
                    >
                      <div className="space-y-1.5">
                        <div className="h-3 w-16 rounded bg-white/[0.12]" />
                        <div className="h-3 w-11 rounded bg-white/[0.07]" />
                      </div>
                      <div className="flex items-center justify-between">
                        <div className="h-3 w-7 rounded bg-white/[0.08]" />
                        <span className="size-6 rounded-full border border-white/10 bg-white/[0.08]" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Purple Mock Test Promotional Banner Below Formula Cards (Sheets Pop From Corner on Scroll) */}
          <section
            ref={mockCardRef}
            aria-label="Mock Tests"
            data-testid="practice-mocktest-banner"
            data-popped={mockCardVisible ? "true" : "false"}
            className="mt-5 px-4 pb-6"
          >
            <div className="relative overflow-hidden rounded-[22px] border border-white/[0.12] bg-[linear-gradient(90deg,#242429_0%,#272830_25%,#2c3145_52%,#344069_78%,#324172_100%)] bg-origin-border p-5">
              <div className="relative z-10 max-w-[60%]">
                <h2 className="text-[1.35rem] leading-tight font-bold tracking-tight text-white">
                  Mock Tests
                </h2>
                <p className="mt-1.5 text-[12.5px] leading-snug font-medium text-zinc-200/90">
                  Real exam pattern tests &amp; instant score analysis.
                </p>
                <Link
                  href="/practice/mock-tests"
                  className="mt-4 inline-flex items-center rounded-2xl bg-white px-5 py-2.5 text-[13px] font-bold text-zinc-950 transition-transform hover:scale-[1.02] active:scale-[0.98]"
                >
                  View Mock Tests
                </Link>
              </div>

              <div
                aria-hidden="true"
                className={cn(
                  "pointer-events-none absolute -right-7 -bottom-8 size-44 origin-bottom-right transition-all duration-700 ease-[cubic-bezier(0.34,1.56,0.64,1)] sm:-right-8 sm:-bottom-9 sm:size-48",
                  mockCardVisible
                    ? "translate-x-0 translate-y-0 scale-100 rotate-[-4deg] opacity-100"
                    : "translate-x-12 translate-y-14 scale-75 rotate-[14deg] opacity-0"
                )}
              >
                <Image
                  src="/images/mocktest-sheets.png"
                  alt="Mock test answer sheets"
                  width={192}
                  height={192}
                  unoptimized
                  className="size-full object-contain drop-shadow-[0_10px_20px_rgba(0,0,0,0.32)]"
                />
              </div>
            </div>
          </section>

          {/* Floating Bottom 5-Tab Pill Dock */}
          <nav
            aria-label="Practice workspace navigation"
            data-testid="practice-floating-dock"
            className="fixed bottom-3.5 left-1/2 z-30 w-[calc(100%-24px)] max-w-[436px] -translate-x-1/2 rounded-[26px] border border-white/[0.14] bg-[#222227]/95 p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl"
          >
            <div className="grid grid-cols-5 items-center gap-1">
              {BOTTOM_TABS.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                const tabClass = cn(
                  "flex flex-col items-center justify-center gap-1.5 rounded-[20px] px-1 py-2 transition-all duration-200",
                  active
                    ? "bg-white/[0.12] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
                    : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
                );
                const inner = (
                  <>
                    <span className="flex h-6 items-center justify-center">
                      <Icon
                        active={active}
                        className={id === "sprint" ? "size-5.5 shrink-0" : "size-5 shrink-0"}
                      />
                    </span>
                    <span
                      className={cn(
                        "text-[10.5px] leading-none tracking-[-0.01em] whitespace-nowrap",
                        active ? "font-semibold text-white" : "font-medium"
                      )}
                    >
                      {label}
                    </span>
                  </>
                );

                if (id === "sprint") {
                  return (
                    <Link
                      key={id}
                      href="/practice/rankiee"
                      onClick={(e) => e.stopPropagation()}
                      className={tabClass}
                    >
                      {inner}
                    </Link>
                  );
                }

                if (id === "notes") {
                  return (
                    <Link
                      key={id}
                      href="/practice/notebooks"
                      onClick={(e) => e.stopPropagation()}
                      className={tabClass}
                    >
                      {inner}
                    </Link>
                  );
                }

                if (id === "tests") {
                  return (
                    <Link
                      key={id}
                      href="/practice/mock-tests"
                      onClick={(e) => e.stopPropagation()}
                      className={tabClass}
                    >
                      {inner}
                    </Link>
                  );
                }

                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveTab(id);
                    }}
                    className={tabClass}
                  >
                    {inner}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      {/* Card-Free Blurred Celebratory Team High-Five Animation On Dashboard Login */}
      {showHighFive && (
        <div
          data-testid="login-high-five-modal"
          role="dialog"
          aria-label="Welcome to Rank Up"
          onClick={dismissHighFive}
          className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-[#121214]/65 px-4 text-center backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex cursor-default flex-col items-center"
          >
            <SyncedReactionImage
              kind="highFive"
              src="/animations/team-high-five.webp"
              alt="Rank Up mascots team high five"
              width={480}
              height={480}
              restartAudio
              onSyncedStart={scheduleHighFiveDismiss}
              className="-mt-10 -mb-6 aspect-square h-auto w-[min(92vw,370px)] object-contain select-none sm:w-[410px]"
            />
            <p className="text-xl font-bold tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
              Hey, {studentDisplayName}!
            </p>
            <p className="mt-1 text-sm text-zinc-200 drop-shadow-[0_1px_6px_rgba(0,0,0,0.6)]">
              High five! Ready to hit today&apos;s goal?
            </p>
            <button
              type="button"
              onClick={dismissHighFive}
              className="mt-5 rounded-full bg-[#e60099] px-7 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#cc0088]"
            >
              Let&apos;s Go
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
