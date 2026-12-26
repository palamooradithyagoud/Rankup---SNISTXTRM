"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  Atom,
  BarChart3,
  Bookmark,
  Calculator,
  ChevronDown,
  Compass,
  FlaskConical,
  Home,
  Orbit,
  Ruler,
  Search,
  Sigma,
  SlidersHorizontal,
  SquarePen,
  Waves,
  X,
  Zap,
} from "lucide-react";
import { ChapterDetailView } from "@/components/practice/chapter-detail-view";
import { ChapterQuestionsView } from "@/components/practice/chapter-questions-view";
import { ALL_PRACTICE_EXAMS, ENGINEERING_EXAMS } from "@/data/exams";
import { getExamCountdown, getLocalDateKey, ensureDailyGoalInitialized } from "@/lib/daily-goal";
import {
  FALLBACK_CHAPTER_DETAILS,
  getChapterStats,
  getQuestionProgressSnapshot,
  getResolvedQuestionProgress,
  getServerQuestionProgressSnapshot,
  getSubjectSolvedCount,
  setLastOpenedChapter,
  SUBJECT_LABEL_BY_TAB,
  subscribeQuestionProgress,
} from "@/lib/question-progress";
import {
  getProfileSnapshot,
  getResolvedProfile,
  getServerProfileSnapshot,
  subscribeProfile,
} from "@/lib/student-profile";
import { cn } from "@/lib/utils";
import type {
  ChapterDetailSummary,
  PracticeQuestion,
  QuestionBankInitialTab,
  QuestionBucketFilter,
  QuestionsListResponse,
  QuestionsSummaryResponse,
  SubjectTabKey,
} from "@/types/questions";

type ExamTabId = "home" | "phy" | "chem" | "math" | "analytics";
type PyqScopeId = "all" | "2025" | "2024" | "2023";
type ChapterSortId = "weightage" | "az";
type ChapterStatusFilter = "all" | "not-started" | "in-progress";

interface ScopeSubject {
  id: SubjectTabKey;
  label: string;
  subjectName: string;
  solved: number;
  total: number;
  trackHex: string;
  strokeHex: string;
}

const EXAM_TABS: {
  id: ExamTabId;
  label: string;
  tileClass: string;
  Icon: typeof Home;
}[] = [
  { id: "home", label: "Home", tileClass: "bg-[#6d28d9]", Icon: Home },
  { id: "phy", label: "Phy", tileClass: "bg-[#ea580c]", Icon: Atom },
  { id: "chem", label: "Chem", tileClass: "bg-[#16a34a]", Icon: FlaskConical },
  { id: "math", label: "Math", tileClass: "bg-[#2563eb]", Icon: Calculator },
  { id: "analytics", label: "Analytics", tileClass: "bg-[#0891b2]", Icon: BarChart3 },
];

const CHAPTER_GLYPHS = [
  { Icon: Sigma, colorClass: "text-[#ea580c]" },
  { Icon: Ruler, colorClass: "text-[#22c55e]" },
  { Icon: ArrowRight, colorClass: "text-[#3b82f6]" },
  { Icon: Orbit, colorClass: "text-[#a855f7]" },
  { Icon: Zap, colorClass: "text-[#f59e0b]" },
  { Icon: Waves, colorClass: "text-[#06b6d4]" },
  { Icon: Compass, colorClass: "text-[#f43f5e]" },
] as const;

const SUBJECT_RING_RADII = [70, 58, 46] as const;

function ArcheryProgressBoard({
  percentage,
  overallRatio,
  subjects,
}: {
  percentage: string;
  overallRatio: number;
  subjects: ScopeSubject[];
}) {
  const goldRadius = 35.5;
  const goldCircumference = 2 * Math.PI * goldRadius;
  const clampedOverall = Math.max(0, Math.min(1, overallRatio));
  const goldDashOffset = goldCircumference * (1 - clampedOverall);

  return (
    <div
      data-testid="archery-progress-board"
      className="relative flex size-[148px] shrink-0 items-center justify-center sm:size-[160px]"
    >
      <svg
        viewBox="0 0 180 180"
        shapeRendering="geometricPrecision"
        aria-hidden="true"
        className="size-full"
      >
        <circle cx="90" cy="90" r="85" fill="#171a20" stroke="#e4e4e7" strokeWidth="2.5" />
        <circle cx="90" cy="90" r="78.5" fill="none" stroke="#272b34" strokeWidth="1" />

        <polygon points="90,11 86,5.5 94,5.5" fill="#facc15" />
        <line x1="90" y1="168.5" x2="90" y2="174.5" stroke="#52525b" strokeWidth="1.5" />
        <line x1="5.5" y1="90" x2="11.5" y2="90" stroke="#52525b" strokeWidth="1.5" />
        <line x1="168.5" y1="90" x2="174.5" y2="90" stroke="#52525b" strokeWidth="1.5" />

        {subjects.slice(0, 3).map((sub, idx) => {
          const radius = SUBJECT_RING_RADII[idx] ?? 46;
          const circumference = 2 * Math.PI * radius;
          const ratio = sub.total > 0 ? Math.max(0, Math.min(1, sub.solved / sub.total)) : 0;
          const dashOffset = circumference * (1 - ratio);

          return (
            <g key={sub.id}>
              <circle
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={sub.trackHex}
                strokeWidth="7.5"
              />
              {ratio > 0 && (
                <circle
                  cx="90"
                  cy="90"
                  r={radius}
                  fill="none"
                  stroke={sub.strokeHex}
                  strokeWidth="7.5"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  transform="rotate(-90 90 90)"
                  className="transition-[stroke-dashoffset] duration-700 ease-out"
                />
              )}
            </g>
          );
        })}

        <circle cx="90" cy="90" r={goldRadius} fill="none" stroke="#42360e" strokeWidth="3.5" />
        {clampedOverall > 0 && (
          <circle
            cx="90"
            cy="90"
            r={goldRadius}
            fill="none"
            stroke="#facc15"
            strokeWidth="3.5"
            strokeDasharray={goldCircumference}
            strokeDashoffset={goldDashOffset}
            strokeLinecap="round"
            transform="rotate(-90 90 90)"
          />
        )}

        <circle cx="90" cy="90" r="32.5" fill="#0b0d11" stroke="#303540" strokeWidth="1" />
      </svg>

      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[14px] leading-none font-bold tracking-tight text-white tabular-nums sm:text-[15px]">
          {percentage}%
        </span>
        <span className="mt-1 text-[9px] font-semibold tracking-wider text-[#facc15] uppercase">
          Overall
        </span>
      </div>
    </div>
  );
}

const DEFAULT_SUMMARY: QuestionsSummaryResponse = {
  exam: "jee-main",
  total: 837,
  by_subject: { Physics: 224, Chemistry: 206, Mathematics: 407 },
  by_year: { "2025": 513, "2024": 309, "2023": 15 },
  by_type: { MCQ: 593, NUMERICAL: 244 },
  chapters_by_subject: {},
  chapter_details_by_subject: FALLBACK_CHAPTER_DETAILS,
  table_ready: true,
};

export function ExamOverview() {
  const rawProfile = useSyncExternalStore(
    subscribeProfile,
    getProfileSnapshot,
    getServerProfileSnapshot
  );
  const profile = getResolvedProfile(rawProfile);

  const rawProgress = useSyncExternalStore(
    subscribeQuestionProgress,
    getQuestionProgressSnapshot,
    getServerQuestionProgressSnapshot
  );
  const progress = getResolvedQuestionProgress(rawProgress);

  const [summary, setSummary] = useState<QuestionsSummaryResponse>(DEFAULT_SUMMARY);
  const [activeTab, setActiveTab] = useState<ExamTabId>("home");
  const [navDirection, setNavDirection] = useState<"forward" | "back">("forward");
  const [hasTabInteracted, setHasTabInteracted] = useState(false);

  const selectTab = (nextTab: ExamTabId) => {
    if (nextTab === activeTab) return;
    const order: Record<ExamTabId, number> = {
      home: 0,
      phy: 1,
      chem: 2,
      math: 3,
      analytics: 4,
    };
    setNavDirection(order[nextTab] >= order[activeTab] ? "forward" : "back");
    setHasTabInteracted(true);
    setActiveTab(nextTab);
  };
  const [scope, setScope] = useState<PyqScopeId>("all");
  const [scopeMenuOpen, setScopeMenuOpen] = useState(false);
  const [todayKey, setTodayKey] = useState<string | null>(null);

  // Subject Chapter list states (Image 1)
  const [chapterSearchOpen, setChapterSearchOpen] = useState(false);
  const [chapterSearch, setChapterSearch] = useState("");
  const [chapterYearFilter, setChapterYearFilter] = useState<PyqScopeId>("all");
  const [chapterTypeFilter, setChapterTypeFilter] = useState<"all" | "MCQ" | "NUMERICAL">("all");
  const [chapterStatusFilter, setChapterStatusFilter] = useState<ChapterStatusFilter>("all");
  const [chapterSort, setChapterSort] = useState<ChapterSortId>("weightage");

  // Drill-down navigation: Chapter Detail (Img 2/3) -> Chapter Questions (Img 4/5)
  const [openedChapter, setOpenedChapter] = useState<{
    subjectLabel: string;
    detail: ChapterDetailSummary;
  } | null>(null);
  const [questionBankView, setQuestionBankView] = useState<{
    initialTab: QuestionBankInitialTab;
    bucket: QuestionBucketFilter;
    startSolver?: boolean;
  } | null>(null);
  const [chapterQuestionsCache, setChapterQuestionsCache] = useState<
    Record<string, PracticeQuestion[]>
  >({});
  const [loadingChapterKey, setLoadingChapterKey] = useState<string | null>(null);

  useEffect(() => {
    const key = getLocalDateKey();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTodayKey(key);
    ensureDailyGoalInitialized(key);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/questions/summary?exam=jee-main", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: QuestionsSummaryResponse | null) => {
        if (active && data && data.total > 0) {
          setSummary(data);
        }
      })
      .catch(() => {
        // Keep default summary if backend is starting up.
      });
    return () => {
      active = false;
    };
  }, []);

  const primaryExam =
    ALL_PRACTICE_EXAMS.find((exam) => exam.id === profile.exams[0]) ?? ENGINEERING_EXAMS[0];
  const countdown = getExamCountdown(
    primaryExam.id,
    profile.examYear,
    todayKey,
    profile.examDates?.[primaryExam.id]
  );

  const chapterDetailsMap = summary.chapter_details_by_subject ?? FALLBACK_CHAPTER_DETAILS;

  const homeSubjects: ScopeSubject[] = useMemo(() => {
    const getScopedSubjectTotal = (subjName: string) => {
      if (scope === "all") {
        return summary.by_subject[subjName] ?? 0;
      }
      const chapters = chapterDetailsMap[subjName] ?? [];
      return chapters.reduce((acc, ch) => acc + (ch.by_year[scope] ?? 0), 0);
    };

    return [
      {
        id: "phy",
        label: "Phy",
        subjectName: "Physics",
        solved: getSubjectSolvedCount(progress, "Physics"),
        total: getScopedSubjectTotal("Physics"),
        trackHex: "#3a1e14",
        strokeHex: "#ea580c",
      },
      {
        id: "chem",
        label: "Chem",
        subjectName: "Chemistry",
        solved: getSubjectSolvedCount(progress, "Chemistry"),
        total: getScopedSubjectTotal("Chemistry"),
        trackHex: "#133220",
        strokeHex: "#16a34a",
      },
      {
        id: "math",
        label: "Math",
        subjectName: "Mathematics",
        solved: getSubjectSolvedCount(progress, "Mathematics"),
        total: getScopedSubjectTotal("Mathematics"),
        trackHex: "#152642",
        strokeHex: "#2563eb",
      },
    ];
  }, [scope, summary.by_subject, chapterDetailsMap, progress]);

  const totalSolved = homeSubjects.reduce((acc, s) => acc + s.solved, 0);
  const totalQuestions = homeSubjects.reduce((acc, s) => acc + s.total, 0);
  const overallPct =
    totalQuestions > 0 ? ((totalSolved / totalQuestions) * 100).toFixed(2) : "0.00";

  const activeSubjectKey: SubjectTabKey | null =
    activeTab === "phy" || activeTab === "chem" || activeTab === "math" ? activeTab : null;
  const activeSubjectName = activeSubjectKey ? SUBJECT_LABEL_BY_TAB[activeSubjectKey] : "Physics";

  const allSubjectChapters = useMemo(
    () => chapterDetailsMap[activeSubjectName] ?? [],
    [chapterDetailsMap, activeSubjectName]
  );

  const filteredChapters = useMemo(() => {
    let list = [...allSubjectChapters];

    if (chapterSearch.trim()) {
      const q = chapterSearch.trim().toLowerCase();
      list = list.filter((c) => c.chapter.toLowerCase().includes(q));
    }

    if (chapterYearFilter !== "all") {
      list = list.filter((c) => (c.by_year[chapterYearFilter] ?? 0) > 0);
    }

    if (chapterTypeFilter !== "all") {
      list = list.filter((c) => (c.by_type[chapterTypeFilter] ?? 0) > 0);
    }

    if (chapterStatusFilter !== "all") {
      list = list.filter((c) => {
        const stats = getChapterStats(progress, activeSubjectName, c.chapter);
        return chapterStatusFilter === "in-progress" ? stats.solved > 0 : stats.solved === 0;
      });
    }

    if (chapterSort === "az") {
      list.sort((a, b) => a.chapter.localeCompare(b.chapter));
    } else {
      list.sort((a, b) => b.total - a.total || a.chapter.localeCompare(b.chapter));
    }

    return list;
  }, [
    allSubjectChapters,
    chapterSearch,
    chapterYearFilter,
    chapterTypeFilter,
    chapterStatusFilter,
    chapterSort,
    progress,
    activeSubjectName,
  ]);

  const featuredChapter = useMemo(() => {
    if (allSubjectChapters.length === 0) return null;
    if (progress.lastOpenedChapter && progress.lastOpenedChapter.subject === activeSubjectName) {
      const matched = allSubjectChapters.find(
        (c) => c.chapter === progress.lastOpenedChapter?.chapter
      );
      if (matched) return matched;
    }
    return allSubjectChapters[0];
  }, [allSubjectChapters, progress.lastOpenedChapter, activeSubjectName]);

  const handleOpenChapter = (subjectLabel: string, detail: ChapterDetailSummary) => {
    setLastOpenedChapter(subjectLabel, detail.chapter);
    setOpenedChapter({ subjectLabel, detail });
    setQuestionBankView(null);
    window.scrollTo({ top: 0, behavior: "instant" });

    const cacheKey = `${subjectLabel}::${detail.chapter}`;
    if (!chapterQuestionsCache[cacheKey]) {
      setLoadingChapterKey(cacheKey);
      const params = new URLSearchParams({
        exam: "jee-main",
        subject: subjectLabel,
        chapter: detail.chapter,
        limit: "200",
      });
      fetch(`/api/questions?${params.toString()}`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: QuestionsListResponse | null) => {
          if (data && Array.isArray(data.items)) {
            setChapterQuestionsCache((prev) => ({
              ...prev,
              [cacheKey]: data.items,
            }));
          }
        })
        .catch(() => {
          // Leave empty cache on network error.
        })
        .finally(() => {
          setLoadingChapterKey((prev) => (prev === cacheKey ? null : prev));
        });
    }
  };

  // Screen 3: Question Bank / Topic-Wise View (Images 4 & 5)
  if (openedChapter && questionBankView) {
    const cacheKey = `${openedChapter.subjectLabel}::${openedChapter.detail.chapter}`;
    const loadedQuestions = chapterQuestionsCache[cacheKey] ?? [];

    return (
      <main
        data-testid="exam-fresh-page"
        className="flex min-h-screen w-full justify-center overflow-x-clip bg-[#101216] text-white"
      >
        <div className="w-full max-w-[460px] bg-[#13161b]">
          <ChapterQuestionsView
            examLabel={primaryExam.label}
            subjectLabel={openedChapter.subjectLabel}
            chapterName={openedChapter.detail.chapter}
            questions={loadedQuestions}
            loadingQuestions={loadingChapterKey === cacheKey}
            progress={progress}
            initialTab={questionBankView.initialTab}
            initialBucket={questionBankView.bucket}
            initialSolverOpen={questionBankView.startSolver}
            onBack={() => {
              setQuestionBankView(null);
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
            onGoAnalysis={() => {
              setQuestionBankView(null);
              setOpenedChapter(null);
              selectTab("analytics");
            }}
          />
        </div>
      </main>
    );
  }

  // Screen 2: Chapter Detail Hub (Image 2 at top, Image 3 on scroll down)
  if (openedChapter) {
    const cacheKey = `${openedChapter.subjectLabel}::${openedChapter.detail.chapter}`;
    const loadedQuestions = chapterQuestionsCache[cacheKey] ?? [];

    return (
      <main
        data-testid="exam-fresh-page"
        className="flex min-h-screen w-full justify-center bg-[#101216] text-white"
      >
        <div className="w-full max-w-[460px] bg-[#13161b]">
          <ChapterDetailView
            examLabel={primaryExam.label}
            subjectLabel={openedChapter.subjectLabel}
            chapter={openedChapter.detail}
            questions={loadedQuestions}
            loadingQuestions={loadingChapterKey === cacheKey}
            progress={progress}
            onBack={() => {
              setOpenedChapter(null);
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
            onOpenQuestions={(initialTab, bucket = "all", options) => {
              setQuestionBankView({
                initialTab,
                bucket,
                startSolver: options?.startSolver,
              });
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
          />
        </div>
      </main>
    );
  }

  // Screen 1: Exam Overview Home / Subject Chapter Lists (Image 1) / Analytics
  return (
    <main
      data-testid="exam-fresh-page"
      className="flex min-h-screen w-full justify-center bg-[#101216] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col bg-[#13161b] pb-16">
        {/* Top Header — smoothly morphs JEE Main up next to the Back button on Subject tabs */}
        <header className="relative px-4 pt-4 pb-2.5">
          <div className="flex h-9 items-center justify-between gap-3">
            <Link
              href="/practice"
              aria-label="Back to practice"
              className="relative z-10 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[#2d323c] bg-[#1a1d23] text-zinc-100 transition-colors hover:border-[#434a59]"
            >
              <ArrowLeft className="size-4" />
            </Link>

            <div
              className={cn(
                "flex items-center gap-2 transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
                activeSubjectKey
                  ? "translate-y-0 scale-100 opacity-100"
                  : "pointer-events-none -translate-y-1.5 scale-95 opacity-0"
              )}
            >
              <button
                type="button"
                onClick={() => {
                  setChapterSearchOpen((prev) => !prev);
                  setChapterSearch("");
                }}
                aria-label="Search chapters"
                tabIndex={activeSubjectKey ? 0 : -1}
                className={cn(
                  "inline-flex size-9 items-center justify-center rounded-full border transition-colors",
                  chapterSearchOpen
                    ? "border-[#3b82f6] bg-[#162238] text-[#60a5fa]"
                    : "border-[#2d323c] bg-[#1a1d23] text-zinc-200 hover:border-[#434a59]"
                )}
              >
                {chapterSearchOpen ? <X className="size-4" /> : <Search className="size-4" />}
              </button>
              <button
                type="button"
                onClick={() => selectTab("analytics")}
                aria-label="Exam analytics"
                tabIndex={activeSubjectKey ? 0 : -1}
                className="inline-flex size-9 items-center justify-center rounded-full border border-[#2d323c] bg-[#1a1d23] text-zinc-200 transition-colors hover:border-[#434a59]"
              >
                <BarChart3 className="size-4" />
              </button>
            </div>
          </div>

          <h1
            className={cn(
              "pointer-events-none absolute top-4 left-4 z-10 max-w-[240px] origin-left truncate text-[1.4rem] leading-[28px] font-bold tracking-tight text-white transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform",
              activeSubjectKey
                ? "translate-x-[48px] translate-y-[4px] scale-[0.84]"
                : "translate-x-0 translate-y-[50px] scale-100"
            )}
          >
            {primaryExam.label}
          </h1>

          <div
            className={cn(
              "grid transition-[grid-template-rows,margin,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
              activeSubjectKey
                ? "pointer-events-none mt-0 grid-rows-[0fr] opacity-0"
                : "mt-3.5 grid-rows-[1fr] opacity-100"
            )}
          >
            <div className="overflow-hidden">
              <div aria-hidden="true" className="h-[28px]" />
              <p className="mt-1 text-[13px] font-medium text-zinc-400 tabular-nums">
                {scope === "all"
                  ? `2025 - 2023 · ${summary.total} Qs`
                  : `Year ${scope} · ${totalQuestions} Qs`}
              </p>
            </div>
          </div>
        </header>

        {/* Horizontal 5-Tab Bar with Smooth Icon Collapse & Active Underline */}
        <nav
          aria-label="Exam navigation"
          className="flex [scrollbar-width:none] items-stretch gap-2 overflow-x-auto border-b border-[#242830] px-4 [&::-webkit-scrollbar]:hidden"
        >
          {EXAM_TABS.map(({ id, label, tileClass, Icon }) => {
            const active = activeTab === id;
            const compactMode = Boolean(activeSubjectKey);
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => selectTab(id)}
                className={cn(
                  "relative flex min-w-[74px] flex-1 flex-col items-center text-center transition-[padding,color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
                  compactMode ? "py-2.5" : "pt-2 pb-3"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid overflow-hidden transition-[grid-template-rows,opacity,margin,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
                    compactMode
                      ? "mb-0 scale-75 grid-rows-[0fr] opacity-0"
                      : "mb-1.5 scale-100 grid-rows-[1fr] opacity-100"
                  )}
                >
                  <span className="overflow-hidden">
                    <span
                      className={cn(
                        "flex size-9 items-center justify-center rounded-lg text-white",
                        tileClass
                      )}
                    >
                      <Icon className="size-4.5" strokeWidth={2.1} />
                    </span>
                  </span>
                </span>
                <span
                  className={cn(
                    "text-xs font-semibold whitespace-nowrap transition-colors duration-300",
                    active ? "text-[#60a5fa]" : "text-zinc-300"
                  )}
                >
                  {label}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute right-1 bottom-0 left-1 h-0.5 origin-center bg-[#60a5fa] transition-[transform,opacity] duration-300 ease-out",
                    active ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0"
                  )}
                />
              </button>
            );
          })}
        </nav>

        {/* Home Tab */}
        {activeTab === "home" && (
          <div
            className={cn(
              hasTabInteracted &&
                (navDirection === "forward"
                  ? "animate-tab-enter-forward"
                  : "animate-tab-enter-back")
            )}
          >
            <section aria-label="Your progress" className="border-b border-[#242830] px-4 py-5">
              <div className="relative flex items-center justify-between">
                <h2 className="text-[15px] font-bold tracking-tight text-white">Your Progress</h2>

                <button
                  type="button"
                  onClick={() => setScopeMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#60a5fa] transition-colors hover:text-[#93c5fd]"
                >
                  <span>{scope === "all" ? "All PYQ" : `Year ${scope}`}</span>
                  <ChevronDown className="size-3.5" />
                </button>

                {scopeMenuOpen && (
                  <div className="absolute top-full right-0 z-20 mt-1.5 w-32 rounded-lg border border-[#2d323c] bg-[#1c1f24] py-1">
                    {(["all", "2025", "2024", "2023"] as PyqScopeId[]).map((id) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setScope(id);
                          setScopeMenuOpen(false);
                        }}
                        className={cn(
                          "block w-full px-3 py-1.5 text-left text-xs font-medium transition-colors hover:bg-[#252932]",
                          scope === id ? "text-[#60a5fa]" : "text-zinc-200"
                        )}
                      >
                        {id === "all" ? "All PYQ" : `Year ${id}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center gap-3.5 sm:gap-4">
                <ArcheryProgressBoard
                  percentage={overallPct}
                  overallRatio={totalQuestions > 0 ? totalSolved / totalQuestions : 0}
                  subjects={homeSubjects}
                />

                <div className="min-w-0 flex-1 space-y-2">
                  {homeSubjects.map((sub) => (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => selectTab(sub.id)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#2a2f38] bg-[#1c1f24] px-3 py-2 text-left transition-colors hover:border-[#434a59]"
                    >
                      <span className="flex items-center gap-2 text-xs font-semibold text-white">
                        <span
                          aria-hidden="true"
                          style={{ backgroundColor: sub.strokeHex }}
                          className="size-2.5 shrink-0 rounded-full"
                        />
                        <span>{sub.label}</span>
                      </span>
                      <span className="text-[11px] font-medium text-zinc-300 tabular-nums">
                        {sub.solved}/{sub.total} PYQ
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => selectTab("analytics")}
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#60a5fa] transition-colors hover:text-[#93c5fd]"
              >
                <span>View Detailed Analysis</span>
                <ArrowRight className="size-3.5" />
              </button>
            </section>

            {/* Target Exam Countdown Card */}
            <section aria-label="Target exam date" className="px-4 py-4">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#2a2f38] bg-[#1c1f24] px-4 py-3.5">
                <div className="min-w-0 space-y-2">
                  <div className="flex items-center gap-2">
                    <Image
                      src={primaryExam.logoSrc}
                      alt={primaryExam.label}
                      width={20}
                      height={20}
                      unoptimized
                      className="size-5 shrink-0 rounded-full object-contain"
                    />
                    <span className="truncate text-[15px] font-bold text-white">
                      {primaryExam.label} {countdown.targetYear}
                    </span>
                  </div>
                  <Link
                    href="/practice/exams"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-300 transition-colors hover:text-white"
                  >
                    <span>{countdown.dateLabel}</span>
                    <SquarePen className="size-3.5 text-zinc-400" />
                  </Link>
                </div>

                <div className="flex shrink-0 items-center gap-2 rounded-lg border border-[#2e3440] bg-[#242832] px-3.5 py-2.5">
                  <span className="text-[1.45rem] leading-none font-bold text-[#60a5fa] tabular-nums">
                    {countdown.daysLeft ?? "--"}
                  </span>
                  <div className="flex flex-col text-[10px] leading-tight font-medium text-zinc-300">
                    <span>Days</span>
                    <span>Left</span>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* Subject Chapter Cards List (Image 1 Layout — Zero Glow, Zero Glass) */}
        {activeSubjectKey && (
          <section
            key={activeSubjectKey}
            aria-label={`${activeSubjectKey} chapters`}
            className={cn(
              "flex-1 space-y-3.5 px-4 pt-3.5 pb-8",
              hasTabInteracted &&
                (navDirection === "forward"
                  ? "animate-tab-enter-forward"
                  : "animate-tab-enter-back")
            )}
          >
            {chapterSearchOpen && (
              <div className="relative">
                <input
                  type="text"
                  value={chapterSearch}
                  onChange={(e) => setChapterSearch(e.target.value)}
                  placeholder={`Search ${activeSubjectName} chapters...`}
                  className="h-9 w-full rounded-lg border border-[#2d323c] bg-[#1c1f24] pr-8 pl-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#60a5fa] focus:outline-none"
                />
                {chapterSearch && (
                  <button
                    type="button"
                    onClick={() => setChapterSearch("")}
                    aria-label="Clear search"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Filter Pill Strip (Image 1) */}
            <div className="flex [scrollbar-width:none] items-center gap-2 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[#2d323c] bg-[#1c1f24] text-zinc-300">
                <SlidersHorizontal className="size-3.5" />
              </span>

              <button
                type="button"
                onClick={() =>
                  setChapterYearFilter((prev) =>
                    prev === "all"
                      ? "2025"
                      : prev === "2025"
                        ? "2024"
                        : prev === "2024"
                          ? "2023"
                          : "all"
                  )
                }
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  chapterYearFilter !== "all"
                    ? "border-[#3b82f6] bg-[#162238] text-[#60a5fa]"
                    : "border-[#2d323c] bg-[#1c1f24] text-zinc-200"
                )}
              >
                <span>
                  {chapterYearFilter === "all" ? "All Years" : `Year ${chapterYearFilter}`}
                </span>
                <ChevronDown className="size-3" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setChapterTypeFilter((prev) =>
                    prev === "all" ? "MCQ" : prev === "MCQ" ? "NUMERICAL" : "all"
                  )
                }
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  chapterTypeFilter !== "all"
                    ? "border-[#3b82f6] bg-[#162238] text-[#60a5fa]"
                    : "border-[#2d323c] bg-[#1c1f24] text-zinc-200"
                )}
              >
                <span>
                  {chapterTypeFilter === "all"
                    ? `${activeSubjectName} Units`
                    : `${chapterTypeFilter} Focus`}
                </span>
                <ChevronDown className="size-3" />
              </button>

              <button
                type="button"
                onClick={() =>
                  setChapterStatusFilter((prev) =>
                    prev === "all" ? "not-started" : prev === "not-started" ? "in-progress" : "all"
                  )
                }
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  chapterStatusFilter !== "all"
                    ? "border-[#3b82f6] bg-[#162238] text-[#60a5fa]"
                    : "border-[#2d323c] bg-[#1c1f24] text-zinc-200"
                )}
              >
                <span>
                  {chapterStatusFilter === "all"
                    ? "Not Started"
                    : chapterStatusFilter === "not-started"
                      ? "Not Started Only"
                      : "In Progress"}
                </span>
              </button>
            </div>

            {/* Showing Chapters Count + Sort */}
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-xs font-medium text-zinc-400 tabular-nums">
                Showing chapters ({filteredChapters.length}/{allSubjectChapters.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setChapterSort((prev) => (prev === "weightage" ? "az" : "weightage"))
                }
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#60a5fa]"
              >
                <ArrowDownUp className="size-3.5" />
                <span>{chapterSort === "weightage" ? "Sort" : "A–Z"}</span>
              </button>
            </div>

            {/* Featured / Continue Solving Chapter Card (Image 1 Highlight Card) */}
            {featuredChapter && (
              <button
                type="button"
                onClick={() => handleOpenChapter(activeSubjectName, featuredChapter)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#2d323c] bg-[#181b21] px-4 py-3.5 text-left transition-colors hover:border-[#434a59]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Sigma className="size-5 shrink-0 text-[#ea580c]" />
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-white">
                      {featuredChapter.chapter}
                    </p>
                    <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-[#60a5fa]">
                      <span>
                        {getChapterStats(progress, activeSubjectName, featuredChapter.chapter)
                          .solved > 0
                          ? "Continue solving"
                          : "Start practicing"}
                      </span>
                      <ArrowRight className="size-3.5" />
                    </p>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-medium text-zinc-300 tabular-nums">
                  {getChapterStats(progress, activeSubjectName, featuredChapter.chapter).solved}/
                  {featuredChapter.total} QS
                </span>
              </button>
            )}

            {/* Full Chapter List (Image 1 Flat Rows) */}
            <div className="divide-y divide-[#1f232b]">
              {filteredChapters.map((ch, idx) => {
                const glyph = CHAPTER_GLYPHS[idx % CHAPTER_GLYPHS.length];
                const GlyphIcon = glyph.Icon;
                const chStats = getChapterStats(progress, activeSubjectName, ch.chapter);
                const y25 = ch.by_year["2025"] ?? 0;
                const y24 = ch.by_year["2024"] ?? 0;
                const arrow = y25 > y24 ? "↑" : y25 < y24 ? "↓" : "";

                return (
                  <button
                    key={ch.chapter}
                    type="button"
                    data-testid="chapter-card-item"
                    onClick={() => handleOpenChapter(activeSubjectName, ch)}
                    className="flex w-full items-center justify-between gap-3 py-3.5 text-left transition-colors hover:bg-[#181b21]"
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <GlyphIcon className={cn("size-4.5 shrink-0", glyph.colorClass)} />
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-white">
                          {ch.chapter}
                        </p>
                        <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                          2025: {y25} Qs {arrow} | 2024: {y24} Qs
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 text-xs font-medium text-zinc-300 tabular-nums">
                      {chStats.solved}/{ch.total} Qs
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Analytics Tab */}
        {activeTab === "analytics" && (
          <section
            key="analytics-panel"
            aria-label="Exam analytics"
            className={cn(
              "space-y-4 px-4 pt-5",
              hasTabInteracted &&
                (navDirection === "forward"
                  ? "animate-tab-enter-forward"
                  : "animate-tab-enter-back")
            )}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-white">Detailed PYQ Analysis</h2>
              <span className="text-xs font-semibold text-[#60a5fa]">
                {summary.total} Supabase Qs
              </span>
            </div>

            <div className="space-y-3 rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-4">
              {homeSubjects.map((sub) => {
                const fullSubjTotal = summary.by_subject[sub.subjectName] ?? 0;
                const share =
                  summary.total > 0 ? ((fullSubjTotal / summary.total) * 100).toFixed(1) : "0.0";
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => selectTab(sub.id)}
                    className="flex w-full items-center justify-between border-b border-[#252932] pb-2.5 text-left last:border-b-0 last:pb-0"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white">{sub.subjectName}</p>
                      <p className="text-xs text-zinc-400">
                        {share}% of bank &middot;{" "}
                        {(chapterDetailsMap[sub.subjectName] ?? []).length} chapters
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-zinc-200 tabular-nums">
                      {sub.solved}/{fullSubjTotal} solved
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              {Object.entries(summary.by_year).map(([yr, count]) => (
                <div
                  key={yr}
                  className="rounded-xl border border-[#2a2f38] bg-[#1c1f24] px-3 py-3 text-center"
                >
                  <p className="text-sm font-bold text-white tabular-nums">{count}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-400">Year {yr}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Bottom Sticky Bar on Subject Tabs (Image 1 Bottom) — slides smoothly up */}
        <div
          aria-hidden={!activeSubjectKey}
          className={cn(
            "fixed right-0 bottom-0 left-0 z-20 flex justify-center transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
            activeSubjectKey
              ? "translate-y-0 opacity-100"
              : "pointer-events-none translate-y-full opacity-0"
          )}
        >
          <div className="grid w-full max-w-[460px] grid-cols-3 border-t border-[#242830] bg-[#13161b] py-2">
            <button
              type="button"
              tabIndex={activeSubjectKey ? 0 : -1}
              onClick={() => selectTab("home")}
              className="flex flex-col items-center gap-1 text-[11px] font-medium text-zinc-300 hover:text-white"
            >
              <ArrowLeft className="size-4" />
              <span>Go Home</span>
            </button>

            <button
              type="button"
              tabIndex={activeSubjectKey ? 0 : -1}
              onClick={() => {
                const targetChapter = featuredChapter ?? allSubjectChapters[0];
                if (targetChapter) {
                  handleOpenChapter(activeSubjectName, targetChapter);
                  setQuestionBankView({ initialTab: "all-pyqs", bucket: "all" });
                }
              }}
              className="flex flex-col items-center gap-1 text-[11px] font-medium text-[#60a5fa]"
            >
              <Bookmark className="size-4" />
              <span>
                {(activeSubjectKey && EXAM_TABS.find((t) => t.id === activeSubjectKey)?.label) ||
                  "Subject"}{" "}
                Practice
              </span>
            </button>

            <button
              type="button"
              tabIndex={activeSubjectKey ? 0 : -1}
              onClick={() => selectTab("analytics")}
              className="flex flex-col items-center gap-1 text-[11px] font-medium text-[#60a5fa]"
            >
              <BarChart3 className="size-4" />
              <span>
                {(activeSubjectKey && EXAM_TABS.find((t) => t.id === activeSubjectKey)?.label) ||
                  "Subject"}{" "}
                Analysis
              </span>
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
