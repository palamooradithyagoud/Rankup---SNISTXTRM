"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, Filter, Scale } from "lucide-react";
import { computeLegitDurationSeconds, formatDurationLabel } from "@/lib/mock-tests";
import { cn } from "@/lib/utils";
import type { MockAttemptFilter, MockPaceMode, MockTestConfig } from "@/types/mock-test";
import type { QuestionsSummaryResponse } from "@/types/questions";

const ALL_SUBJECTS = ["Physics", "Chemistry", "Mathematics"] as const;

const SUBJECT_COMBOS: { key: string; label: string; subjects: string[] }[] = [
  { key: "PCM", label: "All Subjects (PCM)", subjects: ["Physics", "Chemistry", "Mathematics"] },
  { key: "PHY", label: "Physics Only", subjects: ["Physics"] },
  { key: "CHEM", label: "Chemistry Only", subjects: ["Chemistry"] },
  { key: "MATH", label: "Mathematics Only", subjects: ["Mathematics"] },
  { key: "PC", label: "Physics + Chemistry", subjects: ["Physics", "Chemistry"] },
  { key: "PM", label: "Physics + Mathematics", subjects: ["Physics", "Mathematics"] },
  { key: "CM", label: "Chemistry + Mathematics", subjects: ["Chemistry", "Mathematics"] },
];

export function MockConfigBuilder({
  value,
  onChange,
}: {
  value: MockTestConfig;
  onChange: (next: MockTestConfig) => void;
}) {
  const [summary, setSummary] = useState<QuestionsSummaryResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/questions/summary?exam=jee-main")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: QuestionsSummaryResponse | null) => {
        if (!cancelled && data) setSummary(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const availableYears = useMemo(() => {
    if (!summary?.by_year) return [2025, 2024, 2023];
    return Object.keys(summary.by_year)
      .map((y) => Number(y))
      .filter((n) => !Number.isNaN(n))
      .sort((a, b) => b - a);
  }, [summary]);

  const availableChapters = useMemo(() => {
    if (!summary?.chapters_by_subject) return [];
    const targetSubjects =
      value.subjects.length > 0 ? value.subjects : [...ALL_SUBJECTS];
    const list: { subject: string; chapter: string; count: number }[] = [];
    for (const subj of targetSubjects) {
      const chaps = summary.chapters_by_subject[subj] ?? {};
      for (const [chap, count] of Object.entries(chaps)) {
        list.push({ subject: subj, chapter: chap, count });
      }
    }
    return list.sort((a, b) => a.chapter.localeCompare(b.chapter));
  }, [summary, value.subjects]);

  const deriveEstimatedCount = (cfg: MockTestConfig): number => {
    if (cfg.chapters.length > 0) {
      const matched = availableChapters.find((c) => c.chapter === cfg.chapters[0]);
      if (matched) return Math.min(25, Math.max(1, matched.count));
    }
    const subjCount = cfg.subjects.length > 0 ? cfg.subjects.length : 3;
    const perSubject =
      cfg.question_types[0] === "MCQ"
        ? 20
        : cfg.question_types[0] === "NUMERICAL"
          ? 5
          : 25;
    return subjCount * perSubject;
  };

  const updateWithDerivedTiming = (patch: Partial<MockTestConfig>) => {
    const merged: MockTestConfig = {
      ...value,
      ...patch,
      auto_count: true,
    };
    const estCount = deriveEstimatedCount(merged);
    merged.question_count = estCount;
    merged.duration_seconds = computeLegitDurationSeconds(
      estCount,
      merged.subjects,
      merged.pace
    );
    onChange(merged);
  };

  const currentSubjectComboKey = useMemo(() => {
    const sorted = [...value.subjects].sort().join(",");
    const found = SUBJECT_COMBOS.find(
      (c) => [...c.subjects].sort().join(",") === sorted
    );
    return found?.key ?? "PCM";
  }, [value.subjects]);

  const estCount = deriveEstimatedCount(value);
  const estDuration = computeLegitDurationSeconds(
    estCount,
    value.subjects,
    value.pace
  );
  const legitMins = Math.max(1, Math.round(estDuration / 60));
  const hasNarrowFilter = Boolean(
    value.chapters.length > 0 ||
      value.years.length > 0 ||
      value.question_types.length > 0 ||
      value.attempt_filter !== "all"
  );

  return (
    <div className="space-y-4">
      {/* Compact Dropdown Segregation */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Filter className="size-3.5 text-purple-400" />
            <span>Mock Test Segregation</span>
          </div>

          <button
            type="button"
            onClick={() =>
              updateWithDerivedTiming({ balanced_split: !value.balanced_split })
            }
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
              value.balanced_split
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-white/10 bg-[#0B0C10] text-zinc-400"
            )}
          >
            <Scale className="size-3" />
            <span>Balanced Split: {value.balanced_split ? "ON" : "OFF"}</span>
          </button>
        </div>

        <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              PYQ Pool
            </label>
            <select
              value={value.attempt_filter}
              onChange={(e) =>
                updateWithDerivedTiming({
                  attempt_filter: e.target.value as MockAttemptFilter,
                })
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="all">All PYQs</option>
              <option value="unattempted">Unattempted Only</option>
              <option value="attempted">Attempted Only</option>
              <option value="mistakes">Mistakes Only</option>
              <option value="doubt_queue">Doubt Queue</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Subject-wise
            </label>
            <select
              value={currentSubjectComboKey}
              onChange={(e) => {
                const combo = SUBJECT_COMBOS.find((c) => c.key === e.target.value);
                updateWithDerivedTiming({
                  subjects: combo ? combo.subjects : [...ALL_SUBJECTS],
                  chapters: [],
                });
              }}
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              {SUBJECT_COMBOS.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Chapter-wise
            </label>
            <select
              value={value.chapters[0] ?? ""}
              onChange={(e) =>
                updateWithDerivedTiming({
                  chapters: e.target.value ? [e.target.value] : [],
                })
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="">All Chapters ({availableChapters.length})</option>
              {availableChapters.map((item) => (
                <option
                  key={`${item.subject}-${item.chapter}`}
                  value={item.chapter}
                >
                  {item.chapter} ({item.count})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Year-wise
            </label>
            <select
              value={value.years[0] ? String(value.years[0]) : ""}
              onChange={(e) =>
                updateWithDerivedTiming({
                  years: e.target.value ? [Number(e.target.value)] : [],
                })
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="">All Years</option>
              {availableYears.map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Question Type
            </label>
            <select
              value={value.question_types[0] ?? ""}
              onChange={(e) =>
                updateWithDerivedTiming({
                  question_types: e.target.value ? [e.target.value] : [],
                })
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="">MCQ + Numerical</option>
              <option value="MCQ">MCQ Only</option>
              <option value="NUMERICAL">Numerical Only</option>
            </select>
          </div>
        </div>
      </section>

      {/* Auto-Derived Timing & Marking */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Clock className="size-3.5 text-purple-400" />
            <span>Timing &amp; Marking</span>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
            <Clock className="size-3.5" />
            <span>
              {hasNarrowFilter ? "All matching Qs" : `${estCount} Qs`} &rarr;{" "}
              {formatDurationLabel(estDuration)} ({legitMins} min)
            </span>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Timing Pace
            </label>
            <select
              value={value.pace}
              onChange={(e) =>
                updateWithDerivedTiming({ pace: e.target.value as MockPaceMode })
              }
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="standard">Standard (2.4 min/Q)</option>
              <option value="speed">Speed Drill (1.5 min/Q)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-400">
              Marking Scheme
            </label>
            <select
              value={`${value.positive_marks}/${value.negative_marks}`}
              onChange={(e) => {
                const [, neg] = e.target.value.split("/").map(Number);
                updateWithDerivedTiming({ positive_marks: 4, negative_marks: neg });
              }}
              className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
            >
              <option value="4/1">Standard (+4 / -1)</option>
              <option value="4/0">No Negative (+4 / 0)</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}
