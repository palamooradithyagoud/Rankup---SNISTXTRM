"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  ArrowUpNarrowWide,
  BookOpen,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Flame,
  History,
  HelpCircle,
  Lock,
  NotebookPen,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { AiHintPanel } from "@/components/practice/ai-hint-panel";
import {
  fetchDoubtQueue,
  removeDoubtQueueItem,
  subscribeDoubtQueue,
  updateDoubtQueueItem,
} from "@/lib/doubt-queue";
import { formatQuestionStem, recordQuestionAttempt } from "@/lib/question-progress";
import { cn } from "@/lib/utils";
import type {
  DoubtQueueItem,
  DoubtQueueOrder,
  DoubtQueueSummary,
} from "@/types/doubts";

type NotebookViewMode = "hub" | "doubt-queue" | "roughnote";

const EMPTY_SUMMARY: DoubtQueueSummary = {
  total: 0,
  by_subject: {},
  by_chapter: {},
  by_topic: {},
  by_source: {},
  by_status: { unresolved: 0, resolved: 0 },
  by_solved: { solved: 0, unsolved: 0 },
  chapters_by_subject: {},
  topics_by_chapter: {},
};

const SUBJECT_OPTIONS = [
  { key: "", label: "All Subjects" },
  { key: "Physics", label: "Physics" },
  { key: "Chemistry", label: "Chemistry" },
  { key: "Mathematics", label: "Mathematics" },
] as const;

export function NotebooksView({
  initialSection = "hub",
}: {
  initialSection?: NotebookViewMode;
}) {
  const [viewMode, setViewMode] = useState<NotebookViewMode>(initialSection);

  // Doubt Queue state
  const [items, setItems] = useState<DoubtQueueItem[]>([]);
  const [summary, setSummary] = useState<DoubtQueueSummary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Segregation & ordering controls
  const [order, setOrder] = useState<DoubtQueueOrder>("fifo");
  const [subject, setSubject] = useState<string>("");
  const [chapter, setChapter] = useState<string>("");
  const [topic, setTopic] = useState<string>("");
  const [solvedFilter, setSolvedFilter] = useState<"" | "solved" | "unsolved">("");
  const [status, setStatus] = useState<string>("");
  const [search, setSearch] = useState<string>("");

  // Active modal item
  const [selectedItem, setSelectedItem] = useState<DoubtQueueItem | null>(null);
  const [modalTab, setModalTab] = useState<"question" | "submissions">("question");
  const [draftAnswer, setDraftAnswer] = useState("");
  const [checkedAnswer, setCheckedAnswer] = useState(false);
  const [lastCheckCorrect, setLastCheckCorrect] = useState<boolean | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    try {
      const res = await fetchDoubtQueue({
        order,
        subject: subject || undefined,
        chapter: chapter || undefined,
        topic: topic || undefined,
        solved: solvedFilter || undefined,
        status: status || undefined,
        q: search.trim() || undefined,
      });
      setError(null);
      setItems(res.items);
      setSummary(res.summary);
      setSelectedItem((curr) =>
        curr ? res.items.find((it) => it.question_id === curr.question_id) ?? null : null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load Doubt Queue");
    } finally {
      setLoading(false);
    }
  }, [order, subject, chapter, topic, solvedFilter, status, search]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadQueue();
    };
    void run();
    const unsub = subscribeDoubtQueue(() => {
      void loadQueue();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [loadQueue]);

  const availableChapters = useMemo(() => {
    if (subject) {
      return Object.entries(summary.chapters_by_subject[subject] ?? {}).sort((a, b) =>
        a[0].localeCompare(b[0])
      );
    }
    return Object.entries(summary.by_chapter).sort((a, b) => a[0].localeCompare(b[0]));
  }, [subject, summary]);

  const availableTopics = useMemo(() => {
    if (chapter) {
      return Object.entries(summary.topics_by_chapter[chapter] ?? {}).sort((a, b) =>
        a[0].localeCompare(b[0])
      );
    }
    return Object.entries(summary.by_topic).sort((a, b) => a[0].localeCompare(b[0]));
  }, [chapter, summary]);

  const handleSubjectChange = (nextSubj: string) => {
    setSubject(nextSubj);
    setChapter("");
    setTopic("");
  };

  const handleChapterChange = (nextChap: string) => {
    setChapter(nextChap);
    setTopic("");
  };

  const clearAllFilters = () => {
    setSubject("");
    setChapter("");
    setTopic("");
    setSolvedFilter("");
    setStatus("");
    setSearch("");
  };

  const hasActiveFilters = Boolean(
    subject || chapter || topic || solvedFilter || status || search.trim()
  );

  const openResolver = (item: DoubtQueueItem, tab: "question" | "submissions" = "question") => {
    setSelectedItem(item);
    setModalTab(tab);
    setDraftAnswer("");
    setCheckedAnswer(false);
    setLastCheckCorrect(null);
    setNoteDraft(item.note || "");
  };

  const handleToggleStatus = async (item: DoubtQueueItem) => {
    if (item.status === "resolved" || item.solve_count <= 0) {
      return;
    }
    setBusyId(item.question_id);
    try {
      await updateDoubtQueueItem(item.question_id, { status: "resolved" });
      await loadQueue();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update status");
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (questionId: string) => {
    setBusyId(questionId);
    try {
      await removeDoubtQueueItem(questionId);
      if (selectedItem?.question_id === questionId) {
        setSelectedItem(null);
      }
      await loadQueue();
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveNote = async () => {
    if (!selectedItem) return;
    setSavingNote(true);
    try {
      await updateDoubtQueueItem(selectedItem.question_id, { note: noteDraft });
      await loadQueue();
    } finally {
      setSavingNote(false);
    }
  };

  const handleCheckInlineAnswer = async () => {
    if (!selectedItem?.question || !draftAnswer.trim()) return;
    const q = selectedItem.question;
    const selected = draftAnswer.trim();
    const isCorrect =
      selected.toLowerCase() === q.correct_option.trim().toLowerCase();

    setCheckedAnswer(true);
    setLastCheckCorrect(isCorrect);

    void recordQuestionAttempt({
      questionId: q.id,
      subject: q.subject,
      chapter: q.chapter,
      selectedAnswer: selected,
      isCorrect,
    });

    try {
      await updateDoubtQueueItem(q.id, {
        selectedAnswer: selected,
        isCorrect,
      });
      await loadQueue();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to save attempt. Make sure the latest Backend/schema.sql ALTER TABLE statements are applied in Supabase."
      );
    }
  };

  const solvedTotal = summary.by_solved?.solved ?? 0;
  const unsolvedTotal = summary.by_solved?.unsolved ?? 0;

  return (
    <div className="min-h-screen bg-[#0B0C10] text-zinc-100">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(124,58,237,0.14),transparent_65%)]" />

      <div className="relative mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-9">
        {/* ================================================================ */}
        {/* VIEW 1: SYMMETRIC TWO-WINDOW NOTEBOOKS HUB                       */}
        {/* ================================================================ */}
        {viewMode === "hub" && (
          <>
            <header className="grid grid-cols-3 items-center">
              <div className="justify-self-start">
                <Link
                  href="/practice"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-all hover:border-white/20 hover:bg-[#1A1D26]"
                >
                  <ArrowLeft className="size-4" />
                  <span>Practice</span>
                </Link>
              </div>

              <div className="text-center">
                <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
                  Notebooks
                </h1>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Choose a workspace
                </p>
              </div>

              <div />
            </header>

            <div className="mx-auto mt-10 grid max-w-4xl grid-cols-1 gap-6 md:grid-cols-2">
              {/* Window 1: Doubt Queue */}
              <button
                type="button"
                onClick={() => setViewMode("doubt-queue")}
                className="group relative flex flex-col justify-between rounded-3xl border border-white/[0.09] bg-[#13151C] p-6 text-left shadow-[0_20px_50px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-purple-500/50 hover:bg-[#161923]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex size-12 items-center justify-center rounded-2xl border border-purple-500/30 bg-purple-500/15 text-purple-300">
                      <HelpCircle className="size-6" />
                    </div>
                    <span className="rounded-full border border-purple-500/30 bg-purple-500/10 px-3 py-1 text-xs font-semibold text-purple-200">
                      {summary.total} Questions
                    </span>
                  </div>

                  <h2 className="mt-5 text-xl font-bold tracking-tight text-white">
                    Doubt Queue
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    Review queued PYQs with FIFO/LIFO ordering, subject/chapter/topic
                    segregation, solve frequency tracking, and resolution unlocking.
                  </p>

                  {/* Symmetric 3-stat mini strip */}
                  <div className="mt-6 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Unsolved
                      </p>
                      <p className="mt-0.5 text-base font-bold text-amber-300">
                        {unsolvedTotal}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Solved
                      </p>
                      <p className="mt-0.5 text-base font-bold text-sky-300">
                        {solvedTotal}
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Resolved
                      </p>
                      <p className="mt-0.5 text-base font-bold text-emerald-300">
                        {summary.by_status.resolved ?? 0}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between rounded-2xl border border-purple-500/25 bg-purple-600/15 px-4 py-3 text-xs font-semibold text-purple-200 transition-colors group-hover:bg-purple-600 group-hover:text-white">
                  <span>Open Doubt Queue</span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>

              {/* Window 2: Roughnote */}
              <button
                type="button"
                onClick={() => setViewMode("roughnote")}
                className="group relative flex flex-col justify-between rounded-3xl border border-white/[0.09] bg-[#13151C] p-6 text-left shadow-[0_20px_50px_rgba(0,0,0,0.45)] transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-500/50 hover:bg-[#161923]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex size-12 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
                      <NotebookPen className="size-6" />
                    </div>
                    <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-200">
                      Workspace
                    </span>
                  </div>

                  <h2 className="mt-5 text-xl font-bold tracking-tight text-white">
                    Roughnote
                  </h2>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    Your dedicated scratchpad &amp; rough-work space inside Notebooks
                    for quick calculations, formulas, and revision notes.
                  </p>

                  {/* Symmetric 3-item placeholder strip matching Doubt Queue height */}
                  <div className="mt-6 grid grid-cols-3 gap-2.5">
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Scratch
                      </p>
                      <p className="mt-0.5 text-base font-bold text-zinc-200">Ready</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Formulas
                      </p>
                      <p className="mt-0.5 text-base font-bold text-zinc-200">Soon</p>
                    </div>
                    <div className="rounded-xl border border-white/[0.06] bg-[#0B0C10] p-2.5 text-center">
                      <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Sync
                      </p>
                      <p className="mt-0.5 text-base font-bold text-cyan-300">Active</p>
                    </div>
                  </div>
                </div>

                <div className="mt-6 flex items-center justify-between rounded-2xl border border-cyan-500/25 bg-cyan-600/15 px-4 py-3 text-xs font-semibold text-cyan-200 transition-colors group-hover:bg-cyan-600 group-hover:text-white">
                  <span>Open Roughnote</span>
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            </div>
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 2: DOUBT QUEUE WORKSPACE                                    */}
        {/* ================================================================ */}
        {viewMode === "doubt-queue" && (
          <>
            <header className="grid grid-cols-3 items-center gap-3">
              <div className="justify-self-start">
                <button
                  type="button"
                  onClick={() => setViewMode("hub")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-all hover:border-white/20 hover:bg-[#1A1D26]"
                >
                  <ArrowLeft className="size-4" />
                  <span>Notebooks</span>
                </button>
              </div>

              <div className="text-center">
                <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                  Doubt Queue
                </h1>
                <p className="text-[11px] text-zinc-400">
                  Solve doubts to unlock resolution
                </p>
              </div>

              <div className="justify-self-end">
                <div
                  role="group"
                  aria-label="Queue order"
                  className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-[#13151C] p-1"
                >
                  <button
                    type="button"
                    onClick={() => setOrder("fifo")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
                      order === "fifo"
                        ? "bg-purple-600 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    <ArrowUpNarrowWide className="size-3.5" />
                    <span>FIFO</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrder("lifo")}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
                      order === "lifo"
                        ? "bg-purple-600 text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    )}
                  >
                    <ArrowDownWideNarrow className="size-3.5" />
                    <span>LIFO</span>
                  </button>
                </div>
              </div>
            </header>

            <div className="mt-6 space-y-5">
              {/* Symmetric 4-Column KPI Strip */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4 text-center">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Total Queued
                  </p>
                  <p className="mt-1 text-2xl font-bold text-white">{summary.total}</p>
                </div>
                <div className="rounded-2xl border border-amber-500/20 bg-[#13151C] p-4 text-center">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-amber-300/80">
                    Unsolved (0&times;)
                  </p>
                  <p className="mt-1 text-2xl font-bold text-amber-300">{unsolvedTotal}</p>
                </div>
                <div className="rounded-2xl border border-sky-500/20 bg-[#13151C] p-4 text-center">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-sky-300/80">
                    Solved (1+&times;)
                  </p>
                  <p className="mt-1 text-2xl font-bold text-sky-300">{solvedTotal}</p>
                </div>
                <div className="rounded-2xl border border-emerald-500/20 bg-[#13151C] p-4 text-center">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-300/80">
                    Resolved
                  </p>
                  <p className="mt-1 text-2xl font-bold text-emerald-300">
                    {summary.by_status.resolved ?? 0}
                  </p>
                </div>
              </div>

              {/* Segregation & Filter Bar */}
              <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    <SlidersHorizontal className="size-3.5 text-purple-400" />
                    <span>Segregation Filters</span>
                  </div>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={clearAllFilters}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-purple-300 hover:text-purple-200"
                    >
                      <RotateCcw className="size-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>

                {/* Subject-wise Pills */}
                <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {SUBJECT_OPTIONS.map((opt) => {
                    const count =
                      opt.key === ""
                        ? summary.total
                        : (summary.by_subject[opt.key] ?? 0);
                    const active = subject === opt.key;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => handleSubjectChange(opt.key)}
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all",
                          active
                            ? "border-purple-500/70 bg-purple-500/15 text-purple-200"
                            : "border-white/[0.07] bg-[#0B0C10] text-zinc-300 hover:border-white/20"
                        )}
                      >
                        <span>{opt.label}</span>
                        <span className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-bold">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* 4-Column Dropdown Row: Chapter, Topic, Solved Status, Resolution */}
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Chapter-wise
                    </label>
                    <select
                      value={chapter}
                      onChange={(e) => handleChapterChange(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
                    >
                      <option value="">All Chapters ({availableChapters.length})</option>
                      {availableChapters.map(([chapName, cnt]) => (
                        <option key={chapName} value={chapName}>
                          {chapName} ({cnt})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Topic-wise
                    </label>
                    <select
                      value={topic}
                      onChange={(e) => setTopic(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
                    >
                      <option value="">All Topics ({availableTopics.length})</option>
                      {availableTopics.map(([topicName, cnt]) => (
                        <option key={topicName} value={topicName}>
                          {topicName} ({cnt})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Solve Frequency
                    </label>
                    <select
                      value={solvedFilter}
                      onChange={(e) =>
                        setSolvedFilter(e.target.value as "" | "solved" | "unsolved")
                      }
                      className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
                    >
                      <option value="">All Questions</option>
                      <option value="unsolved">Unsolved (0&times;)</option>
                      <option value="solved">Solved (1+&times;)</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Resolution
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                      className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3 py-2 text-xs text-zinc-200 focus:border-purple-500 focus:outline-none"
                    >
                      <option value="">All Status</option>
                      <option value="unresolved">Unresolved</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </div>
                </div>

                {/* Search Input */}
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by question text, chapter, topic, or note..."
                    className="w-full rounded-xl border border-white/[0.08] bg-[#0B0C10] py-2.5 pr-3 pl-9 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </section>

              {error && (
                <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-center text-xs text-red-200">
                  {error}
                </div>
              )}

              {/* Symmetric 2-Column Doubt Cards */}
              {loading ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-48 animate-pulse rounded-2xl border border-white/[0.07] bg-[#13151C]"
                    />
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-white/15 bg-[#13151C]/70 p-10 text-center">
                  <HelpCircle className="mx-auto size-10 text-purple-400/70" />
                  <h2 className="mt-3 text-base font-semibold text-white">
                    {hasActiveFilters
                      ? "No doubts match these filters"
                      : "Your Doubt Queue is empty"}
                  </h2>
                  <p className="mx-auto mt-1 max-w-md text-xs text-zinc-400">
                    {hasActiveFilters
                      ? "Try clearing your subject, chapter, topic, or solve filters."
                      : "While solving PYQs, click Doubt Queue on any question to add it here."}
                  </p>
                  <div className="mt-5 flex justify-center">
                    {hasActiveFilters ? (
                      <button
                        type="button"
                        onClick={clearAllFilters}
                        className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500"
                      >
                        Reset Filters
                      </button>
                    ) : (
                      <Link
                        href="/practice/exam"
                        className="inline-flex items-center gap-2 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500"
                      >
                        <BookOpen className="size-3.5" />
                        <span>Practice PYQs</span>
                      </Link>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {items.map((item, idx) => {
                    const q = item.question;
                    const isResolved = item.status === "resolved";
                    const isSolved = item.solve_count > 0;
                    const canResolve = isSolved || isResolved;

                    return (
                      <article
                        key={item.question_id}
                        className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#13151C] p-5 transition-all hover:border-purple-500/40"
                      >
                        <div>
                          {/* Top Metadata Row */}
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[10px] font-bold text-zinc-200">
                                #{idx + 1} &middot; {order.toUpperCase()}
                              </span>
                              {q && (
                                <span className="rounded-md bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                                  {q.subject}
                                </span>
                              )}
                              {q && (
                                <span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[10px] text-zinc-400">
                                  {q.year}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {/* Attempts Counter */}
                              <button
                                type="button"
                                onClick={() => openResolver(item, "submissions")}
                                title="View submission history"
                                className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-semibold text-zinc-300 transition-colors hover:bg-white/[0.12]"
                              >
                                <History className="size-3" />
                                <span>
                                  {item.attempt_count}{" "}
                                  {item.attempt_count === 1 ? "Attempt" : "Attempts"}
                                </span>
                              </button>

                              {/* Solve Frequency & Solved Tag */}
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold",
                                  isSolved
                                    ? "bg-sky-500/15 text-sky-300"
                                    : "bg-white/[0.06] text-zinc-400"
                                )}
                              >
                                <Flame className="size-3" />
                                <span>
                                  {isSolved ? `Solved ${item.solve_count}×` : "0× Solved"}
                                </span>
                              </span>

                              {/* Resolution Badge */}
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                                  isResolved
                                    ? "bg-emerald-500/15 text-emerald-300"
                                    : "bg-amber-500/15 text-amber-300"
                                )}
                              >
                                {isResolved ? (
                                  <CheckCircle2 className="size-3" />
                                ) : (
                                  <CircleDot className="size-3" />
                                )}
                                <span>{isResolved ? "Resolved" : "Open"}</span>
                              </span>
                            </div>
                          </div>

                          {/* Chapter & Topic */}
                          {q && (
                            <p className="mt-3 text-[11px] font-medium text-zinc-400">
                              {q.chapter} &bull; {q.topic}
                            </p>
                          )}

                          {/* Question Stem Preview */}
                          <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-zinc-100">
                            {q
                              ? formatQuestionStem(q.question_latex)
                              : "Question unavailable"}
                          </p>

                          {item.note && (
                            <p className="mt-2.5 line-clamp-2 rounded-xl border border-white/[0.06] bg-[#0B0C10] px-3 py-2 text-[11px] text-purple-200/90">
                              Note: {item.note}
                            </p>
                          )}
                        </div>

                        {/* Symmetric Card Footer Actions */}
                        <div className="mt-4 flex items-center gap-2 border-t border-white/[0.06] pt-3.5">
                          <button
                            type="button"
                            onClick={() => openResolver(item)}
                            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-purple-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-purple-500"
                          >
                            <Sparkles className="size-3.5" />
                            <span>Solve</span>
                          </button>

                          <button
                            type="button"
                            disabled={isResolved || !canResolve || busyId === item.question_id}
                            onClick={() => void handleToggleStatus(item)}
                            title={
                              isResolved
                                ? "Doubt resolved"
                                : canResolve
                                  ? "Mark as resolved"
                                  : "Solve this question first to unlock Mark as Resolved"
                            }
                            className={cn(
                              "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors",
                              isResolved
                                ? "cursor-default border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                                : !canResolve
                                  ? "cursor-not-allowed border-white/[0.05] bg-[#0B0C10] text-zinc-500"
                                  : "border-white/[0.1] bg-[#0B0C10] text-zinc-200 hover:border-emerald-500/40 hover:text-emerald-200"
                            )}
                          >
                            {canResolve ? (
                              <Check className="size-3.5" />
                            ) : (
                              <Lock className="size-3.5" />
                            )}
                            <span>
                              {isResolved
                                ? "Resolved"
                                : canResolve
                                  ? "Mark Resolved"
                                  : "Solve First"}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={busyId === item.question_id}
                            onClick={() => void handleRemove(item.question_id)}
                            aria-label="Remove from Doubt Queue"
                            title="Remove from Doubt Queue"
                            className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl border border-red-500/20 bg-red-500/10 text-red-300 transition-colors hover:bg-red-500/20"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 3: ROUGHNOTE WORKSPACE                                      */}
        {/* ================================================================ */}
        {viewMode === "roughnote" && (
          <>
            <header className="grid grid-cols-3 items-center gap-3">
              <div className="justify-self-start">
                <button
                  type="button"
                  onClick={() => setViewMode("hub")}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#13151C] px-3.5 py-2 text-xs font-semibold text-zinc-200 transition-all hover:border-white/20 hover:bg-[#1A1D26]"
                >
                  <ArrowLeft className="size-4" />
                  <span>Notebooks</span>
                </button>
              </div>

              <div className="text-center">
                <h1 className="text-lg font-bold tracking-tight text-white sm:text-xl">
                  Roughnote
                </h1>
                <p className="text-[11px] text-zinc-400">Notebooks Workspace</p>
              </div>

              <div />
            </header>

            <section className="mx-auto mt-8 max-w-3xl rounded-3xl border border-white/[0.08] bg-[#13151C] p-10 text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-2xl border border-cyan-500/30 bg-cyan-500/15 text-cyan-300">
                <NotebookPen className="size-7" />
              </div>
              <h2 className="mt-4 text-lg font-bold text-white">Roughnote Ready</h2>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-zinc-400">
                This Roughnote window inside Notebooks is ready for your upcoming
                scratchpad and rough-work features.
              </p>
            </section>
          </>
        )}
      </div>

      {/* ================================================================== */}
      {/* INLINE DOUBT SOLVER MODAL                                          */}
      {/* ================================================================== */}
      {selectedItem && selectedItem.question && (
        <div
          role="dialog"
          aria-label="Solve Doubt Question"
          onClick={() => setSelectedItem(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-white/15 bg-[#13151C] p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-indigo-500/20 px-2 py-0.5 text-[11px] font-semibold text-indigo-300">
                    {selectedItem.question.subject}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-zinc-300">
                    <History className="size-3" />
                    <span>
                      {selectedItem.attempt_count}{" "}
                      {selectedItem.attempt_count === 1 ? "Attempt" : "Attempts"}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                      selectedItem.solve_count > 0
                        ? "bg-sky-500/15 text-sky-300"
                        : "bg-white/[0.06] text-zinc-400"
                    )}
                  >
                    <Flame className="size-3" />
                    <span>
                      {selectedItem.solve_count > 0
                        ? `Solved ${selectedItem.solve_count}×`
                        : "Not Solved Yet"}
                    </span>
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-400">
                  {selectedItem.question.chapter} &bull; {selectedItem.question.topic}{" "}
                  &bull; {selectedItem.question.year} ({selectedItem.question.shift})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                aria-label="Close"
                className="rounded-xl border border-white/10 p-2 text-zinc-400 hover:text-white"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* LeetCode-style Question | Submissions Tab Switcher */}
            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0C10] p-1">
              <button
                type="button"
                onClick={() => setModalTab("question")}
                className={cn(
                  "rounded-lg py-2 text-xs font-semibold transition-colors",
                  modalTab === "question"
                    ? "bg-purple-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                Question
              </button>
              <button
                type="button"
                onClick={() => setModalTab("submissions")}
                className={cn(
                  "inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors",
                  modalTab === "submissions"
                    ? "bg-purple-600 text-white"
                    : "text-zinc-400 hover:text-zinc-200"
                )}
              >
                <History className="size-3.5" />
                <span>Submissions ({selectedItem.attempt_count})</span>
              </button>
            </div>

            {modalTab === "submissions" ? (
              <div className="mt-4 space-y-4">
                {/* Acceptance Summary Strip */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-white/[0.08] bg-[#0B0C10] p-3 text-center">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Attempts
                    </p>
                    <p className="mt-0.5 text-lg font-bold text-white">
                      {selectedItem.attempt_count}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/20 bg-[#0B0C10] p-3 text-center">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-emerald-400/80">
                      Accepted
                    </p>
                    <p className="mt-0.5 text-lg font-bold text-emerald-300">
                      {selectedItem.solve_count}
                    </p>
                  </div>
                  <div className="rounded-xl border border-sky-500/20 bg-[#0B0C10] p-3 text-center">
                    <p className="text-[10px] font-medium uppercase tracking-wider text-sky-400/80">
                      Accuracy
                    </p>
                    <p className="mt-0.5 text-lg font-bold text-sky-300">
                      {selectedItem.attempt_count > 0
                        ? `${Math.round((selectedItem.solve_count / selectedItem.attempt_count) * 100)}%`
                        : "0%"}
                    </p>
                  </div>
                </div>

                {/* Submission Rows */}
                {selectedItem.submissions.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-white/10 bg-[#0B0C10] p-8 text-center">
                    <History className="mx-auto size-8 text-zinc-500" />
                    <p className="mt-2 text-xs font-medium text-zinc-300">
                      No submissions yet
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Switch to the Question tab and submit an answer to record your first attempt.
                    </p>
                  </div>
                ) : (
                  <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                    {selectedItem.submissions.map((sub) => (
                      <div
                        key={`${sub.attempt_no}-${sub.submitted_at}`}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0B0C10] px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="rounded-md bg-white/[0.07] px-2 py-0.5 text-[10px] font-bold text-zinc-300">
                            #{sub.attempt_no}
                          </span>
                          <span
                            className={cn(
                              "font-semibold",
                              sub.is_correct ? "text-emerald-400" : "text-red-400"
                            )}
                          >
                            {sub.is_correct ? "Accepted" : "Wrong Answer"}
                          </span>
                          <span className="text-zinc-400">
                            Ans: <strong className="text-zinc-200">{sub.selected_answer}</strong>
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[10px] text-zinc-500">
                          <Clock className="size-3" />
                          <span>{new Date(sub.submitted_at).toLocaleString()}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
                  {formatQuestionStem(selectedItem.question.question_latex)}
                </p>

                <AiHintPanel questionId={selectedItem.question.id} />

                {/* Options or Numerical Input */}
                {selectedItem.question.options_json ? (
                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {Object.entries(selectedItem.question.options_json).map(([key, val]) => {
                      const isSelected = draftAnswer === key;
                      const isCorrectOpt =
                        checkedAnswer &&
                        key.trim().toLowerCase() ===
                          selectedItem.question!.correct_option.trim().toLowerCase();
                      const isWrongSelected = checkedAnswer && isSelected && !isCorrectOpt;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setDraftAnswer(key);
                            setCheckedAnswer(false);
                            setLastCheckCorrect(null);
                          }}
                          className={cn(
                            "flex items-start gap-2.5 rounded-xl border p-3 text-left text-xs transition-colors",
                            isCorrectOpt
                              ? "border-emerald-500 bg-emerald-500/15 text-emerald-200"
                              : isWrongSelected
                                ? "border-red-500 bg-red-500/15 text-red-200"
                                : isSelected
                                  ? "border-purple-500 bg-purple-500/15 text-white"
                                  : "border-white/10 bg-[#0B0C10] text-zinc-200 hover:border-white/25"
                          )}
                        >
                          <span className="font-bold">{key}.</span>
                          <span>{val}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-4">
                    <input
                      type="text"
                      value={draftAnswer}
                      onChange={(e) => {
                        setDraftAnswer(e.target.value);
                        setCheckedAnswer(false);
                        setLastCheckCorrect(null);
                      }}
                      placeholder="Enter numerical answer..."
                      className="w-full rounded-xl border border-white/10 bg-[#0B0C10] px-3.5 py-2.5 text-sm text-white focus:border-purple-500 focus:outline-none"
                    />
                    {checkedAnswer && (
                      <p className="mt-2 text-xs text-emerald-300">
                        Correct Answer: {selectedItem.question.correct_option}
                      </p>
                    )}
                  </div>
                )}

                {checkedAnswer && lastCheckCorrect !== null && (
                  <div
                    className={cn(
                      "mt-3 rounded-xl border px-3.5 py-2 text-xs font-medium",
                      lastCheckCorrect
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                        : "border-red-500/30 bg-red-500/10 text-red-200"
                    )}
                  >
                    {lastCheckCorrect
                      ? "Accepted! Submission recorded and Mark as Resolved is unlocked."
                      : "Wrong Answer — attempt recorded in Submissions. Try again!"}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!draftAnswer.trim()}
                    onClick={() => void handleCheckInlineAnswer()}
                    className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
                  >
                    Submit Answer
                  </button>

                  {selectedItem.status === "resolved" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="size-3.5" />
                      <span>Resolved</span>
                    </span>
                  ) : selectedItem.solve_count > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(selectedItem)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                    >
                      <CheckCircle2 className="size-3.5" />
                      <span>Mark as Resolved</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0C10] px-3.5 py-2 text-[11px] text-zinc-400">
                      <Lock className="size-3.5" />
                      <span>Solve correctly once to unlock Mark as Resolved</span>
                    </span>
                  )}
                </div>

                {/* Personal Doubt Note */}
                <div className="mt-5 border-t border-white/10 pt-4">
                  <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                    Personal Doubt Note
                  </label>
                  <textarea
                    rows={3}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Write what confused you or the key trick to remember..."
                    className="w-full rounded-xl border border-white/10 bg-[#0B0C10] p-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:border-purple-500 focus:outline-none"
                  />
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      disabled={savingNote}
                      onClick={() => void handleSaveNote()}
                      className="rounded-xl border border-purple-500/40 bg-purple-500/15 px-3.5 py-1.5 text-xs font-semibold text-purple-200 hover:bg-purple-500/25 disabled:opacity-50"
                    >
                      {savingNote ? "Saving..." : "Save Note"}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
