"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  HelpCircle,
  History,
  ListChecks,
  ListOrdered,
  ShieldCheck,
  Star,
  Target,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { getChapterStats } from "@/lib/question-progress";
import { cn } from "@/lib/utils";
import type {
  ChapterDetailSummary,
  PracticeQuestion,
  QuestionBankInitialTab,
  QuestionBucketFilter,
  QuestionProgressStoreState,
} from "@/types/questions";

interface ChapterDetailViewProps {
  examLabel: string;
  subjectLabel: string;
  chapter: ChapterDetailSummary;
  questions: PracticeQuestion[];
  loadingQuestions: boolean;
  progress: QuestionProgressStoreState;
  onBack: () => void;
  onOpenQuestions: (
    initialTab: QuestionBankInitialTab,
    bucket?: QuestionBucketFilter,
    options?: { startSolver?: boolean; startTimedTest?: boolean }
  ) => void;
}

type DetailYearScope = "all" | "2025" | "2024" | "2023";
type TrendRangeMode = "3y" | "2y";

export function ChapterDetailView({
  examLabel,
  subjectLabel,
  chapter,
  questions,
  loadingQuestions,
  progress,
  onBack,
  onOpenQuestions,
}: ChapterDetailViewProps) {
  const [scrolled, setScrolled] = useState(false);
  const [yearScope, setYearScope] = useState<DetailYearScope>("all");
  const [scopeOpen, setScopeOpen] = useState(false);
  const [trendRange, setTrendRange] = useState<TrendRangeMode>("3y");

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 56);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const scopedQuestions = useMemo(() => {
    if (yearScope === "all") return questions;
    return questions.filter((q) => String(q.year) === yearScope);
  }, [questions, yearScope]);

  const scopedTotal =
    yearScope === "all" ? chapter.total : (chapter.by_year[yearScope] ?? scopedQuestions.length);

  const chapterStats = useMemo(
    () => getChapterStats(progress, subjectLabel, chapter.chapter),
    [progress, subjectLabel, chapter.chapter]
  );

  const topicsCount = useMemo(() => {
    if (questions.length === 0) return chapter.topics_count || 1;
    return new Set(questions.map((q) => q.topic || "General")).size;
  }, [questions, chapter.topics_count]);

  const mcqCount = useMemo(() => {
    if (questions.length > 0) {
      return questions.filter((q) => q.question_type.toUpperCase() === "MCQ").length;
    }
    return chapter.by_type.MCQ ?? 0;
  }, [questions, chapter.by_type]);

  const numericalCount = useMemo(() => {
    if (questions.length > 0) {
      return questions.filter((q) => q.question_type.toUpperCase() === "NUMERICAL").length;
    }
    return chapter.by_type.NUMERICAL ?? 0;
  }, [questions, chapter.by_type]);

  const latest2025Count = useMemo(() => {
    if (questions.length > 0) {
      return questions.filter((q) => q.year === 2025).length;
    }
    return chapter.by_year["2025"] ?? 0;
  }, [questions, chapter.by_year]);

  const verifiedCount = useMemo(() => {
    if (questions.length > 0) {
      return questions.filter((q) => q.source_tier === "clean_verified").length;
    }
    return chapter.verified_count ?? 0;
  }, [questions, chapter.verified_count]);

  const recommendedCount =
    verifiedCount > 0
      ? verifiedCount
      : latest2025Count > 0
        ? latest2025Count
        : Math.max(1, Math.ceil(chapter.total * 0.5));

  const y2025 = chapter.by_year["2025"] ?? 0;
  const y2024 = chapter.by_year["2024"] ?? 0;
  const y2023 = chapter.by_year["2023"] ?? 0;
  const priorYearsCount = y2024 + y2023;
  const mustDoCount = useMemo(() => {
    if (questions.length > 0) {
      return Math.max(1, Math.round(questions.length * 0.45));
    }
    return Math.max(1, Math.round(chapter.total * 0.45));
  }, [questions.length, chapter.total]);
  const trendArrow = y2025 > y2024 ? "↑" : y2025 < y2024 ? "↓" : "";

  const chartYears = useMemo(() => {
    const baseYears = trendRange === "2y" ? [2024, 2025] : [2023, 2024, 2025];
    return baseYears.map((yr) => {
      const yrQuestions = questions.filter((q) => q.year === yr);
      if (yrQuestions.length > 0) {
        const mcq = yrQuestions.filter((q) => q.question_type.toUpperCase() === "MCQ").length;
        const numerical = yrQuestions.filter(
          (q) => q.question_type.toUpperCase() === "NUMERICAL"
        ).length;
        return { year: yr, overall: yrQuestions.length, mcq, numerical };
      }
      const fallbackOverall = chapter.by_year[String(yr)] ?? 0;
      const mcqRatio = chapter.total > 0 ? mcqCount / chapter.total : 0.7;
      const mcqEst = Math.round(fallbackOverall * mcqRatio);
      return {
        year: yr,
        overall: fallbackOverall,
        mcq: mcqEst,
        numerical: Math.max(0, fallbackOverall - mcqEst),
      };
    });
  }, [trendRange, questions, chapter.by_year, chapter.total, mcqCount]);

  const chartMax = useMemo(() => {
    const rawMax = Math.max(4, ...chartYears.map((item) => item.overall));
    return Math.ceil(rawMax / 5) * 5;
  }, [chartYears]);

  const chartW = 328;
  const chartH = 152;
  const padLeft = 30;
  const padRight = 18;
  const padTop = 14;
  const padBottom = 26;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;

  const getCoord = (index: number, value: number) => {
    const divisor = Math.max(1, chartYears.length - 1);
    const x = padLeft + (index / divisor) * plotW;
    const y = padTop + plotH - (value / chartMax) * plotH;
    return { x, y };
  };

  const buildPolyline = (picker: (row: (typeof chartYears)[number]) => number) =>
    chartYears
      .map((row, idx) => {
        const pt = getCoord(idx, picker(row));
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(" ");

  return (
    <div data-testid="chapter-detail-view" className="pb-12">
      {/* Sticky Top Header (shows compact title cleanly once scrolled like Img 3) */}
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-[#1d2129] bg-[#13161b] px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to chapters"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[#2d323c] bg-[#1a1d23] text-zinc-100 transition-colors hover:border-[#434a59]"
        >
          <ArrowLeft className="size-4" />
        </button>

        {scrolled && (
          <span className="truncate text-[15px] font-bold tracking-tight text-white">
            {chapter.chapter}
          </span>
        )}
      </div>

      {/* Chapter Title & Year Counts */}
      <div className="border-b border-[#242830] px-4 pt-3 pb-4">
        <h1 className="text-[1.4rem] leading-tight font-bold tracking-tight text-white">
          {chapter.chapter}
        </h1>
        <p className="mt-1.5 text-xs font-medium text-zinc-400 tabular-nums">
          {examLabel} &raquo; 2025: {y2025} Qs {trendArrow} &middot; 2024: {y2024} Qs
          {y2023 > 0 ? ` · 2023: ${y2023} Qs` : ""}
        </p>
      </div>

      {/* Your Progress Section */}
      <section aria-label="Chapter progress" className="border-b border-[#242830] px-4 py-4">
        <div className="relative flex items-center justify-between">
          <h2 className="text-[15px] font-bold text-white">Your Progress</h2>

          <button
            type="button"
            onClick={() => setScopeOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#60a5fa] transition-colors hover:text-[#93c5fd]"
          >
            <span>{yearScope === "all" ? "All PYQs" : `Year ${yearScope}`}</span>
            <ChevronDown className="size-3.5" />
          </button>

          {scopeOpen && (
            <div className="absolute top-full right-0 z-20 mt-1.5 w-32 rounded-lg border border-[#2d323c] bg-[#1c1f24] py-1">
              {(["all", "2025", "2024", "2023"] as DetailYearScope[]).map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    setYearScope(yr);
                    setScopeOpen(false);
                  }}
                  className={cn(
                    "block w-full px-3 py-1.5 text-left text-xs font-medium transition-colors hover:bg-[#252932]",
                    yearScope === yr ? "text-[#60a5fa]" : "text-zinc-200"
                  )}
                >
                  {yr === "all" ? "All PYQs" : `${yr} PYQs`}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 3 Clean Stat Columns */}
        <div className="mt-4 grid grid-cols-3 gap-2">
          <div className="flex items-start gap-2">
            <HelpCircle className="mt-0.5 size-4 shrink-0 text-[#3b82f6]" />
            <div>
              <p className="text-[15px] leading-tight font-bold text-white tabular-nums">
                {chapterStats.solved}/{scopedTotal}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">PYQ Solved</p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#22c55e]" />
            <div>
              <p className="text-[15px] leading-tight font-bold text-white tabular-nums">
                {chapterStats.correct}/{chapterStats.solved}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">Correct Qs</p>
            </div>
          </div>

          <div className="flex items-start gap-2">
            <Target className="mt-0.5 size-4 shrink-0 text-[#ec4899]" />
            <div>
              <p className="text-[15px] leading-tight font-bold text-white tabular-nums">
                {chapterStats.accuracyPct}%
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400">Accuracy</p>
            </div>
          </div>
        </div>

        {/* Clean Matte Target Benchmark Card (Zero Glow, Zero AI Icon) */}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#2a2f38] bg-[#1c1f24] px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-white">Chapter Target Milestone</p>
            <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
              {chapterStats.solved >= Math.min(15, chapter.total)
                ? `Completed ${chapterStats.solved} PYQs in this chapter`
                : `Solve ${Math.min(15, chapter.total)} PYQs to benchmark accuracy on Rank Up`}
            </p>
          </div>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[#323846] bg-[#242934] text-[#60a5fa]">
            <Target className="size-4.5" />
          </span>
        </div>

        {/* Hero Card: All Previous Year Qs -> */}
        <button
          type="button"
          data-testid="open-all-pyqs-btn"
          onClick={() => onOpenQuestions("all-pyqs", "all")}
          className="mt-3.5 flex w-full items-center justify-between gap-3 rounded-2xl border border-[#2a2f38] bg-[#1c1f24] px-4 py-4 text-left transition-colors hover:border-[#434a59]"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 text-[15px] font-bold text-white">
              <span>All Previous Year Qs</span>
              <ArrowRight className="size-4" />
            </span>
            <p className="mt-1 text-xs font-medium text-zinc-400 tabular-nums">
              {loadingQuestions
                ? `${chapter.total} PYQs`
                : `${questions.length || chapter.total} PYQs`}
            </p>
          </div>

          <span className="flex size-12 shrink-0 items-center justify-center rounded-full border border-[#2f3542] bg-[#242832] text-[#60a5fa]">
            <History className="size-5" />
          </span>
        </button>

        {/* Two-Column Action Row: Topic-Wise PYQs + Most Relevant PYQs */}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button
            type="button"
            data-testid="open-topic-wise-btn"
            onClick={() => onOpenQuestions("topic-wise", "all")}
            className="flex flex-col justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-3.5 text-left transition-colors hover:border-[#434a59]"
          >
            <div className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-lg bg-[#152e20] text-[#22c55e]">
                <ListOrdered className="size-4" />
              </span>
            </div>
            <div className="mt-4">
              <p className="inline-flex items-center gap-1 text-[13px] font-bold text-white">
                <span>Topic-Wise PYQs</span>
                <ArrowRight className="size-3.5" />
              </p>
              <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">{topicsCount} Topics</p>
            </div>
          </button>

          <button
            type="button"
            data-testid="open-recommended-pyqs-btn"
            onClick={() => onOpenQuestions("all-pyqs", "recommended")}
            className="flex flex-col justify-between rounded-xl border border-[#854d0e] bg-[#1c1f24] p-3.5 text-left transition-colors hover:border-[#eab308]"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[#38280d] text-[#facc15]">
                <Trophy className="size-4" />
              </span>
              <span className="rounded-full border border-[#854d0e] bg-[#38280d] px-2 py-0.5 text-[10px] font-semibold text-[#facc15]">
                Recommended
              </span>
            </div>
            <div className="mt-4">
              <p className="truncate text-[13px] font-bold text-white">Most Relevant PYQs</p>
              <p className="mt-0.5 text-xs text-zinc-400 tabular-nums">{recommendedCount} Qs</p>
            </div>
          </button>
        </div>
      </section>

      {/* Special Question Buckets (spans bottom of Img 2 into top of Img 3) */}
      <section
        aria-label="Special question buckets"
        className="border-b border-[#242830] px-4 py-4"
      >
        <h2 className="text-[15px] font-bold text-white">Special Question Buckets</h2>

        <div className="mt-3 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenQuestions("all-pyqs", "mcq")}
            className="flex flex-col justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#434a59]"
          >
            <ListChecks className="size-4.5 text-[#22c55e]" />
            <div className="mt-3">
              <p className="text-[12px] leading-snug font-bold text-white">MCQ Bank</p>
              <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">{mcqCount} Qs</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenQuestions("all-pyqs", "latest-2025")}
            className="flex flex-col justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#434a59]"
          >
            <TrendingUp className="size-4.5 text-[#a855f7]" />
            <div className="mt-3">
              <p className="text-[12px] leading-snug font-bold text-white">Rank Booster</p>
              <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">{latest2025Count} Qs</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenQuestions("all-pyqs", verifiedCount > 0 ? "recommended" : "prior-years")
            }
            className="flex flex-col justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#434a59]"
          >
            <ShieldCheck className="size-4.5 text-[#f43f5e]" />
            <div className="mt-3">
              <p className="text-[12px] leading-snug font-bold text-white">
                {verifiedCount > 0 ? "Verified Set" : "Prior Years"}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
                {verifiedCount > 0 ? verifiedCount : priorYearsCount} Qs
              </p>
            </div>
          </button>
        </div>

        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenQuestions("all-pyqs", "must-do")}
            className="flex flex-col justify-between rounded-xl border border-[#92400e] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#d97706]"
          >
            <Star className="size-4.5 text-[#60a5fa]" />
            <div className="mt-3">
              <p className="truncate text-[13px] font-bold text-white">Must Do Qs</p>
              <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">{mustDoCount} Qs</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenQuestions("all-pyqs", "numerical")}
            className="flex flex-col justify-between rounded-xl border border-[#92400e] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#d97706]"
          >
            <Calculator className="size-4.5 text-[#a78bfa]" />
            <div className="mt-3">
              <p className="truncate text-[13px] font-bold text-white">Top Numerical</p>
              <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">{numericalCount} Qs</p>
            </div>
          </button>
        </div>
      </section>

      {/* Chapter Resources Section (Image 3 Middle) */}
      <section aria-label="Chapter resources" className="border-b border-[#242830] px-4 py-4">
        <h2 className="text-[15px] font-bold text-white">Chapter Resources</h2>

        <div className="mt-4 grid grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onOpenQuestions("all-pyqs", "all", { startSolver: true })}
            className="flex flex-col items-center gap-2 text-center"
          >
            <span className="flex size-12 items-center justify-center rounded-full border border-[#2f3542] bg-[#1c1f24] text-[#f43f5e] transition-colors hover:border-[#4b5568]">
              <ClipboardList className="size-5" />
            </span>
            <span className="text-xs font-medium text-zinc-200">Solve Practice Set</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenQuestions("topic-wise", "all")}
            className="flex flex-col items-center gap-2 text-center"
          >
            <span className="flex size-12 items-center justify-center rounded-full border border-[#2f3542] bg-[#1c1f24] text-[#eab308] transition-colors hover:border-[#4b5568]">
              <BookOpen className="size-5" />
            </span>
            <span className="text-xs font-medium text-zinc-200">Topic Breakdown</span>
          </button>
        </div>
      </section>

      {/* PYQ Trends Section (Image 3 Bottom — Multi-Line Year Chart) */}
      <section aria-label="PYQ trends" data-testid="chapter-pyq-trends" className="px-4 pt-4">
        <h2 className="text-[15px] font-bold text-white">PYQ Trends</h2>
        <p className="mt-1 text-xs leading-relaxed text-zinc-400">
          Year-wise trend of overall, MCQ, and numerical questions asked from this chapter
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTrendRange("3y")}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
              trendRange === "3y"
                ? "border-[#3b82f6] bg-[#3b82f6] text-white"
                : "border-[#2d323c] bg-[#1c1f24] text-zinc-300 hover:border-[#434a59]"
            )}
          >
            Last 3 Years
          </button>
          <button
            type="button"
            onClick={() => setTrendRange("2y")}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors",
              trendRange === "2y"
                ? "border-[#3b82f6] bg-[#3b82f6] text-white"
                : "border-[#2d323c] bg-[#1c1f24] text-zinc-300 hover:border-[#434a59]"
            )}
          >
            Last 2 Years
          </button>
        </div>

        {/* Legend */}
        <div className="mt-3.5 flex flex-wrap items-center gap-4 text-[11px] font-medium text-zinc-300">
          <span className="inline-flex items-center gap-1.5">
            <span>Overall</span>
            <span className="h-0.5 w-4 bg-[#60a5fa]" aria-hidden="true" />
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>MCQ</span>
            <span className="h-0.5 w-4 bg-[#22c55e]" aria-hidden="true" />
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span>Numerical</span>
            <span className="h-0.5 w-4 bg-[#eab308]" aria-hidden="true" />
          </span>
        </div>

        {/* Flat Crisp SVG Line Chart */}
        <div className="mt-3 rounded-xl border border-[#242830] bg-[#13161b] p-2">
          <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full overflow-visible">
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const val = Math.round(chartMax * frac);
              const y = padTop + plotH - frac * plotH;
              return (
                <g key={frac}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartW - padRight}
                    y2={y}
                    stroke="#262b34"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <text x={padLeft - 6} y={y + 3} textAnchor="end" fill="#a1a1aa" fontSize="10">
                    {val}
                  </text>
                </g>
              );
            })}

            {chartYears.map((row, idx) => {
              const { x } = getCoord(idx, 0);
              return (
                <g key={row.year}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={padTop + plotH}
                    stroke="#262b34"
                    strokeDasharray="3 3"
                    strokeWidth="1"
                  />
                  <text
                    x={x}
                    y={padTop + plotH + 16}
                    textAnchor="middle"
                    fill="#a1a1aa"
                    fontSize="10"
                  >
                    {row.year}
                  </text>
                </g>
              );
            })}

            <polyline
              fill="none"
              stroke="#eab308"
              strokeWidth="2"
              points={buildPolyline((r) => r.numerical)}
            />
            <polyline
              fill="none"
              stroke="#22c55e"
              strokeWidth="2"
              points={buildPolyline((r) => r.mcq)}
            />
            <polyline
              fill="none"
              stroke="#60a5fa"
              strokeWidth="2.4"
              points={buildPolyline((r) => r.overall)}
            />

            {chartYears.map((row, idx) => {
              const ptOverall = getCoord(idx, row.overall);
              const ptMcq = getCoord(idx, row.mcq);
              const ptNum = getCoord(idx, row.numerical);
              return (
                <g key={`dots-${row.year}`}>
                  <circle cx={ptNum.x} cy={ptNum.y} r="3" fill="#eab308" />
                  <circle cx={ptMcq.x} cy={ptMcq.y} r="3" fill="#22c55e" />
                  <circle cx={ptOverall.x} cy={ptOverall.y} r="4" fill="#60a5fa" />
                  <text
                    x={ptOverall.x}
                    y={ptOverall.y - 7}
                    textAnchor="middle"
                    fill="#93c5fd"
                    fontSize="9"
                    fontWeight="600"
                  >
                    {row.overall}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>
    </div>
  );
}
