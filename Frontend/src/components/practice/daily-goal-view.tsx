"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, X } from "lucide-react";
import { ArcheryTargetSvg } from "@/components/loader/archery-target-svg";
import { StreakFlameSvg } from "@/components/practice/streak-flame-svg";
import {
  AngieMascot,
  ExieMascot,
  HepiMascot,
  SadieMascot,
} from "@/components/sections/mood-mascots";
import { SITE_CONFIG } from "@/config/site";
import {
  computeDailyGoalView,
  computeGoalStreakDays,
  ensureDailyGoalInitialized,
  getDailyGoalSnapshot,
  getLocalDateKey,
  getMonthCalendarData,
  getServerDailyGoalSnapshot,
  getWeekStrip,
  saveDailyGoalTarget,
  subscribeDailyGoal,
  type MascotMood,
} from "@/lib/daily-goal";
import { cn } from "@/lib/utils";

const GOAL_PRESETS = [15, 20, 30, 45, 60, 90] as const;

const MOOD_RING_META: Record<
  MascotMood,
  {
    Component: typeof HepiMascot;
    label: string;
    strokeHex: string;
    textClass: string;
  }
> = {
  hepi: {
    Component: HepiMascot,
    label: "Hepi",
    strokeHex: "#3b82f6",
    textClass: "text-blue-400",
  },
  sadie: {
    Component: SadieMascot,
    label: "Sadie",
    strokeHex: "#792bc8",
    textClass: "text-purple-400",
  },
  angie: {
    Component: AngieMascot,
    label: "Angie",
    strokeHex: "#ed1448",
    textClass: "text-rose-400",
  },
  exie: {
    Component: ExieMascot,
    label: "Exie",
    strokeHex: "#ffbd08",
    textClass: "text-amber-300",
  },
};

function getHeatmapCellClass(solved: number, dailyGoal: number, isToday: boolean): string {
  const half = Math.ceil(dailyGoal / 2);
  let colorClass = "border-white/[0.08] bg-[#18181b]/90 text-zinc-500";
  if (solved >= dailyGoal) {
    colorClass = "border-emerald-400/70 bg-emerald-500/80 text-white font-semibold";
  } else if (solved >= half) {
    colorClass = "border-emerald-400/55 bg-emerald-500/50 text-emerald-50 font-semibold";
  } else if (solved > 0) {
    colorClass = "border-emerald-500/40 bg-emerald-500/25 text-emerald-200 font-semibold";
  }

  return cn(
    colorClass,
    isToday &&
      "border-emerald-400/80 text-emerald-300 ring-1 ring-emerald-400/75 ring-offset-1 ring-offset-[#222226]"
  );
}

export function DailyGoalView() {
  const dailyGoalState = useSyncExternalStore(
    subscribeDailyGoal,
    getDailyGoalSnapshot,
    getServerDailyGoalSnapshot
  );

  const [todayKey, setTodayKey] = useState<string | null>(null);
  const [viewYear, setViewYear] = useState(2026);
  const [viewMonth, setViewMonth] = useState(11);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [draftGoal, setDraftGoal] = useState(30);

  useEffect(() => {
    const key = getLocalDateKey();
    ensureDailyGoalInitialized(key);
    const [y, m] = key.split("-").map(Number);
    // Sync client calendar dates after mount so SSR prerendering stays deterministic
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTodayKey(key);
    if (y && m) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
  }, []);

  useEffect(() => {
    if (!editModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEditModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editModalOpen]);

  const goalView = computeDailyGoalView(dailyGoalState, todayKey);
  const moodMeta = MOOD_RING_META[goalView.mood];
  const MascotComponent = moodMeta.Component;
  const remaining = Math.max(0, goalView.dailyGoal - goalView.solvedToday);
  const streakDays = computeGoalStreakDays(todayKey, dailyGoalState, goalView.solvedToday);
  const weekStrip = getWeekStrip(todayKey, dailyGoalState, goalView.solvedToday);
  const calendar = getMonthCalendarData(
    viewYear,
    viewMonth,
    todayKey,
    dailyGoalState,
    goalView.solvedToday
  );

  // Circular SVG ring circumference for r = 34
  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - goalView.progressPct / 100);

  const shiftMonth = (delta: number) => {
    const d = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(d.getUTCFullYear());
    setViewMonth(d.getUTCMonth());
  };

  const openEditModal = () => {
    setDraftGoal(goalView.dailyGoal);
    setEditModalOpen(true);
  };

  const handleSaveGoal = () => {
    if (todayKey) {
      saveDailyGoalTarget(draftGoal, todayKey);
    }
    setEditModalOpen(false);
  };

  return (
    <main
      data-testid="daily-goal-page"
      className="flex min-h-screen w-full justify-center bg-[#18181b] text-white"
    >
      <div className="flex min-h-screen w-full max-w-[460px] flex-col bg-[#1d1d1d] px-4 pt-4 pb-12">
        {/* Top Bar */}
        <header className="flex items-center justify-between">
          <Link
            href="/practice"
            aria-label="Back to practice"
            className="flex size-9 items-center justify-center rounded-full border border-white/15 text-white transition-colors hover:bg-white/[0.06]"
          >
            <ArrowLeft className="size-4.5" />
          </Link>

          <h1 className="text-[15px] font-bold tracking-tight text-white">Your daily goal</h1>

          <button
            type="button"
            data-testid="edit-daily-goal-btn"
            onClick={openEditModal}
            className="text-xs font-semibold text-emerald-400 transition-colors hover:text-emerald-300"
          >
            Edit goal
          </button>
        </header>

        {/* Card 1: Daily Questions Progress & Mood Mascot Ring */}
        <section
          aria-label="Today's questions progress"
          data-testid="daily-goal-progress-card"
          className="mt-4 rounded-[20px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[1.85rem] leading-none font-extrabold tracking-tight text-white tabular-nums">
                  {goalView.solvedToday} Qs
                </span>
                <span className="text-sm font-semibold text-zinc-400 tabular-nums">
                  / {goalView.dailyGoal}
                </span>
              </div>

              <p className="mt-1.5 text-[13px] font-medium text-zinc-200">Qs Solved Today</p>

              <p className="mt-1 truncate text-xs font-medium">
                <span className={moodMeta.textClass}>{moodMeta.label}</span>
                <span className="text-zinc-400">
                  {" "}
                  · {remaining === 0 ? "Goal reached!" : `${remaining} Qs remaining`}
                </span>
              </p>
            </div>

            {/* Clean Radial Progress Ring Framing Active Mascot */}
            <div className="relative flex size-18 shrink-0 items-center justify-center">
              <svg viewBox="0 0 80 80" className="size-full -rotate-90" aria-hidden="true">
                <circle
                  cx="40"
                  cy="40"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth="6"
                />
                <circle
                  cx="40"
                  cy="40"
                  r={ringRadius}
                  fill="none"
                  stroke={moodMeta.strokeHex}
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
              </svg>
              <div className="absolute inset-2 flex items-center justify-center">
                <MascotComponent className="size-11" />
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Exact Layered Animated Flame Streak Hero Card */}
        <section
          aria-label="Daily goal streak"
          data-testid="daily-goal-streak-card"
          className="mt-3.5 flex flex-col items-center rounded-[20px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] px-4 pt-5 pb-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
        >
          {/* Animated 3-Layer Flame Matching Reference + Floating Ember Sparks */}
          <div className="relative flex size-20 items-center justify-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-1 rounded-full bg-[radial-gradient(circle,rgba(255,115,20,0.22)_0%,transparent_72%)]"
            />
            <StreakFlameSvg
              idPrefix="streak-hero"
              className="relative size-20 shrink-0 overflow-visible"
            />
          </div>

          <p className="mt-1 text-[2.6rem] leading-none font-extrabold tracking-tight text-white tabular-nums">
            {streakDays}
          </p>
          <p className="mt-1 text-sm font-bold tracking-tight text-[#ff009d]">
            {streakDays === 1 ? "day streak" : "days streak"}
          </p>

          {/* Compact Recessed 7-Day Tracker Tray */}
          <div className="mt-4 w-full rounded-[16px] border border-white/[0.08] bg-[#161619] px-3 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="grid grid-cols-7 text-center text-[11px] font-semibold tracking-wide">
              {weekStrip.map((day) => (
                <span
                  key={`head-${day.dateKey}`}
                  className={day.isToday ? "font-bold text-white" : "text-zinc-400"}
                >
                  {day.letter}
                </span>
              ))}
            </div>

            <div className="mt-2.5 grid grid-cols-7 items-center">
              {weekStrip.map((day, idx) => {
                const isSolved = Boolean(day.solved && day.solved > 0);
                const prevSolved = idx > 0 && Boolean(weekStrip[idx - 1].solved);
                const nextSolved = idx < weekStrip.length - 1 && Boolean(weekStrip[idx + 1].solved);

                return (
                  <div
                    key={day.dateKey}
                    className={cn(
                      "flex h-9 items-center justify-center",
                      isSolved && (prevSolved || nextSolved) && "bg-[#ff009d]/14",
                      isSolved && !prevSolved && nextSolved && "rounded-l-full",
                      isSolved && prevSolved && !nextSolved && "rounded-r-full"
                    )}
                  >
                    {isSolved ? (
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-full text-xs font-bold",
                          day.isToday
                            ? "bg-[#ff009d] text-white"
                            : "border border-[#ff009d]/35 bg-[#ff009d]/20 text-[#ff009d]"
                        )}
                      >
                        <Check className="size-3.5 stroke-[2.8]" />
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "flex size-8 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                          day.isToday
                            ? "border-2 border-[#ff009d] bg-[#ff009d]/12 font-bold text-white"
                            : "border border-white/[0.06] bg-white/[0.06] text-zinc-400"
                        )}
                      >
                        {day.dayNumber}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="mt-3 text-center text-[11.5px] font-medium text-zinc-400">
              {streakDays > 0 || goalView.solvedToday > 0
                ? "You're on fire! Keep your streak alive."
                : "Solve 1 Q today to start your streak"}
            </p>
          </div>
        </section>

        {/* Card 3: Pure Green Monthly Activity Heatmap (Zero Blue Accents) */}
        <section
          aria-label="Monthly question activity calendar"
          data-testid="daily-goal-calendar-card"
          className="mt-3.5 rounded-[20px] border border-white/[0.11] bg-[linear-gradient(165deg,#27272b_0%,#202024_100%)] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-sm font-bold tracking-tight text-white">Qs Solved in</span>
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className="p-0.5 text-zinc-400 transition-colors hover:text-white"
              >
                <ChevronLeft className="size-3.5" />
              </button>
              <span className="text-sm font-bold text-emerald-400">{calendar.title}</span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="p-0.5 text-zinc-400 transition-colors hover:text-white"
              >
                <ChevronRight className="size-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <ArcheryTargetSvg idPrefix="daily-goal-brand" className="size-4" />
              <span className="text-xs font-semibold tracking-tight text-zinc-200">
                {SITE_CONFIG.brand.name}
              </span>
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-zinc-400">
            <span>Mon</span>
            <span>Tue</span>
            <span>Wed</span>
            <span>Thu</span>
            <span>Fri</span>
            <span>Sat</span>
            <span>Sun</span>
          </div>

          <div className="mt-2 grid grid-cols-7 gap-1.5">
            {Array.from({ length: calendar.leadingEmpty }).map((_, idx) => (
              <div key={`empty-${idx}`} aria-hidden="true" className="aspect-square" />
            ))}
            {calendar.days.map((cell) => (
              <div
                key={cell.dateKey}
                title={`${cell.dateKey}: ${cell.solved} Qs`}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-[8px] border text-[10.5px] font-medium tabular-nums transition-colors",
                  getHeatmapCellClass(cell.solved, goalView.dailyGoal, cell.isToday)
                )}
              >
                {cell.day}
              </div>
            ))}
          </div>

          <div className="mt-3.5 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] text-zinc-400">
            <span>{calendar.totalSolved} Qs solved this month</span>
            <div className="flex items-center gap-1.5">
              <span>Less</span>
              <span className="size-2.5 rounded-[3px] border border-white/10 bg-[#18181b]" />
              <span className="size-2.5 rounded-[3px] bg-emerald-500/25" />
              <span className="size-2.5 rounded-[3px] bg-emerald-500/50" />
              <span className="size-2.5 rounded-[3px] bg-emerald-500/80" />
              <span>More</span>
            </div>
          </div>
        </section>
      </div>

      {/* Edit Daily Goal Modal */}
      {editModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-goal-title"
          data-testid="edit-daily-goal-modal"
          onClick={() => setEditModalOpen(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-black/55 backdrop-blur-md"
        >
          <button
            type="button"
            aria-label="Close edit daily goal"
            onClick={() => setEditModalOpen(false)}
            className="mb-4 flex size-11 items-center justify-center rounded-full border border-white/20 bg-[#25252b]/90 text-white shadow-lg transition-colors hover:bg-[#313139]"
          >
            <X className="size-4.5" />
          </button>

          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] rounded-t-[26px] border-t border-white/15 bg-[#1b1c20] px-5 pt-6 pb-7 shadow-[0_-20px_50px_rgba(0,0,0,0.65)]"
          >
            <h2 id="edit-goal-title" className="text-[1.2rem] font-bold tracking-tight text-white">
              Set Daily Question Goal
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Choose how many questions you aim to solve each day.
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2.5">
              {GOAL_PRESETS.map((preset) => {
                const selected = draftGoal === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={selected}
                    data-testid={`goal-preset-${preset}`}
                    onClick={() => setDraftGoal(preset)}
                    className={cn(
                      "rounded-xl border py-3 text-sm font-bold transition-colors",
                      selected
                        ? "border-emerald-400 bg-emerald-500/15 text-white"
                        : "border-white/15 bg-[#222328] text-zinc-300 hover:border-white/30"
                    )}
                  >
                    {preset} Qs
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="save-daily-goal-btn"
              onClick={handleSaveGoal}
              className="mt-5 w-full rounded-full bg-emerald-500 py-3.5 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              Save Goal
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
