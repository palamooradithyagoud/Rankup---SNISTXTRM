"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  HelpCircle,
  Send,
  Users,
} from "lucide-react";
import { addQuestionToDoubtQueue } from "@/lib/doubt-queue";
import { formatTimerClock } from "@/lib/mock-tests";
import { formatQuestionStem } from "@/lib/question-progress";
import { cn } from "@/lib/utils";
import type { MockRoomParticipant } from "@/types/mock-test";
import type { PracticeQuestion } from "@/types/questions";

type SectionTab = "MCQ" | "NUMERICAL";

export function MockTestRunner({
  draftKey,
  title,
  questions,
  durationSeconds,
  startedAtIso,
  mode,
  participants,
  onProgress,
  onSubmit,
}: {
  draftKey: string;
  title: string;
  questions: PracticeQuestion[];
  durationSeconds: number;
  startedAtIso?: string | null;
  mode: "solo" | "friend_room";
  participants?: MockRoomParticipant[];
  onProgress?: (answeredCount: number) => void;
  onSubmit: (
    answers: Record<string, string>,
    timeTakenSeconds: number,
    questionTimes: Record<string, number>
  ) => Promise<void>;
}) {
  // Derive ordered subjects present in the test
  const subjects = useMemo(() => {
    const order = ["Physics", "Chemistry", "Mathematics"];
    const present = Array.from(new Set(questions.map((q) => q.subject)));
    return present.sort((a, b) => {
      const ia = order.indexOf(a);
      const ib = order.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [questions]);

  const [activeSubject, setActiveSubject] = useState<string>(() => subjects[0] ?? "Physics");
  const [activeSection, setActiveSection] = useState<SectionTab>("MCQ");
  const [currentIndex, setCurrentIndex] = useState(0);

  const loadDraft = () => {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(`rankup:mock-draft:${draftKey}`);
      return raw
        ? (JSON.parse(raw) as {
            answers?: Record<string, string>;
            marked?: Record<string, boolean>;
            questionTimes?: Record<string, number>;
          })
        : null;
    } catch {
      return null;
    }
  };

  const [answers, setAnswers] = useState<Record<string, string>>(
    () => loadDraft()?.answers ?? {}
  );
  const [marked, setMarked] = useState<Record<string, boolean>>(
    () => loadDraft()?.marked ?? {}
  );
  const [questionTimes, setQuestionTimes] = useState<Record<string, number>>(
    () => loadDraft()?.questionTimes ?? {}
  );
  const [doubtQueued, setDoubtQueued] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);

  const [remainingSeconds, setRemainingSeconds] = useState(() => {
    if (startedAtIso) {
      const elapsed = Math.floor((Date.now() - new Date(startedAtIso).getTime()) / 1000);
      return Math.max(0, durationSeconds - Math.max(0, elapsed));
    }
    return durationSeconds;
  });

  const answersRef = useRef(answers);
  const remainingRef = useRef(remainingSeconds);
  const questionTimesRef = useRef(questionTimes);
  const currentQIdRef = useRef<string | null>(null);
  const submittedOnceRef = useRef(false);

  useEffect(() => {
    answersRef.current = answers;
    remainingRef.current = remainingSeconds;
    questionTimesRef.current = questionTimes;
    try {
      window.localStorage.setItem(
        `rankup:mock-draft:${draftKey}`,
        JSON.stringify({ answers, marked, questionTimes })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [answers, marked, questionTimes, remainingSeconds, draftKey]);

  const triggerSubmit = async () => {
    if (submittedOnceRef.current) return;
    submittedOnceRef.current = true;
    setSubmitting(true);
    const taken = Math.max(1, durationSeconds - remainingRef.current);
    try {
      await onSubmit(answersRef.current, taken, questionTimesRef.current);
      try {
        window.localStorage.removeItem(`rankup:mock-draft:${draftKey}`);
      } catch {
        // Ignore
      }
    } catch {
      submittedOnceRef.current = false;
      setSubmitting(false);
    }
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      const qid = currentQIdRef.current;
      if (qid) {
        setQuestionTimes((prev) => ({
          ...prev,
          [qid]: (prev[qid] ?? 0) + 1,
        }));
      }
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void triggerSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Questions inside the selected Subject
  const subjectQuestions = useMemo(
    () => questions.filter((q) => q.subject === activeSubject),
    [questions, activeSubject]
  );

  const mcqCount = useMemo(
    () => subjectQuestions.filter((q) => q.question_type.toUpperCase() === "MCQ").length,
    [subjectQuestions]
  );
  const numericalCount = useMemo(
    () => subjectQuestions.filter((q) => q.question_type.toUpperCase() !== "MCQ").length,
    [subjectQuestions]
  );

  // Resolved section (fallback if selected subject only has MCQ or only Numerical)
  const effectiveSection: SectionTab =
    activeSection === "MCQ" && mcqCount === 0 && numericalCount > 0
      ? "NUMERICAL"
      : activeSection === "NUMERICAL" && numericalCount === 0 && mcqCount > 0
        ? "MCQ"
        : activeSection;

  // Questions inside the active Subject + Section (MCQ or Numerical)
  const sectionQuestions = useMemo(
    () =>
      subjectQuestions.filter((q) =>
        effectiveSection === "MCQ"
          ? q.question_type.toUpperCase() === "MCQ"
          : q.question_type.toUpperCase() !== "MCQ"
      ),
    [subjectQuestions, effectiveSection]
  );

  const safeIndex = Math.min(currentIndex, Math.max(0, sectionQuestions.length - 1));
  const currentQ = sectionQuestions[safeIndex];

  useEffect(() => {
    currentQIdRef.current = currentQ?.id ?? null;
  }, [currentQ?.id]);

  // Overall status counts across the entire mock test
  const statusCounts = useMemo(() => {
    let answered = 0;
    let reviewOnly = 0;
    let answeredAndReview = 0;
    let unattempted = 0;

    for (const q of questions) {
      const hasAns = Boolean((answers[q.id] ?? "").trim());
      const isMrk = Boolean(marked[q.id]);
      if (hasAns && isMrk) answeredAndReview += 1;
      else if (hasAns) answered += 1;
      else if (isMrk) reviewOnly += 1;
      else unattempted += 1;
    }
    return {
      answered,
      reviewOnly,
      answeredAndReview,
      unattempted,
      totalSubmitted: answered + answeredAndReview,
    };
  }, [questions, answers, marked]);

  const setAnswer = (qid: string, val: string) => {
    setAnswers((prev) => {
      const next = { ...prev, [qid]: val };
      const count = Object.values(next).filter((v) => v.trim().length > 0).length;
      onProgress?.(count);
      return next;
    });
  };

  const handleAddDoubt = async (q: PracticeQuestion) => {
    setDoubtQueued((prev) => ({ ...prev, [q.id]: true }));
    try {
      await addQuestionToDoubtQueue({
        questionId: q.id,
        source: mode === "friend_room" ? "friend_room" : "mock_test",
        sourceLabel: title,
      });
    } catch {
      setDoubtQueued((prev) => ({ ...prev, [q.id]: false }));
    }
  };

  const handleSubjectSwitch = (subj: string) => {
    setActiveSubject(subj);
    setCurrentIndex(0);
  };

  const handleSectionSwitch = (sec: SectionTab) => {
    setActiveSection(sec);
    setCurrentIndex(0);
  };

  if (!currentQ) return null;

  const currentAns = answers[currentQ.id] ?? "";
  const isMarked = Boolean(marked[currentQ.id]);
  const isQueued = Boolean(doubtQueued[currentQ.id]);
  const lowTime = remainingSeconds <= 120;

  return (
    <div className="space-y-4">
      {/* Top Exam Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#13151C] px-4 py-3">
        <div>
          <p className="text-xs font-bold text-white">{title}</p>
          <p className="text-[11px] text-zinc-400">
            {statusCounts.totalSubmitted} Attempted &bull; {statusCounts.unattempted} Unattempted &bull;{" "}
            {statusCounts.reviewOnly + statusCounts.answeredAndReview} In Review
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold tabular-nums",
              lowTime
                ? "border-red-500/40 bg-red-500/15 text-red-300"
                : "border-purple-500/30 bg-purple-500/10 text-purple-200"
            )}
          >
            <Clock className="size-3.5" />
            <span>{formatTimerClock(remainingSeconds)}</span>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void triggerSubmit()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
          >
            <Send className="size-3.5" />
            <span>{submitting ? "Submitting..." : "Submit Test"}</span>
          </button>
        </div>
      </header>

      {/* Top Subject Tabs + MCQ / Numerical Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#13151C] p-3">
        {/* Subject Switcher */}
        <div className="flex flex-wrap items-center gap-1.5">
          {subjects.map((subj) => {
            const count = questions.filter((q) => q.subject === subj).length;
            const active = subj === activeSubject;
            return (
              <button
                key={subj}
                type="button"
                onClick={() => handleSubjectSwitch(subj)}
                className={cn(
                  "rounded-xl px-3.5 py-2 text-xs font-bold transition-all",
                  active
                    ? "bg-purple-600 text-white shadow"
                    : "bg-[#0B0C10] text-zinc-300 hover:bg-white/[0.06]"
                )}
              >
                {subj} ({count})
              </button>
            );
          })}
        </div>

        {/* MCQ / Numerical Part inside Subject */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0C10] p-1">
          <button
            type="button"
            disabled={mcqCount === 0}
            onClick={() => handleSectionSwitch("MCQ")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40",
              effectiveSection === "MCQ"
                ? "bg-indigo-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            MCQs ({mcqCount})
          </button>
          <button
            type="button"
            disabled={numericalCount === 0}
            onClick={() => handleSectionSwitch("NUMERICAL")}
            className={cn(
              "rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-40",
              effectiveSection === "NUMERICAL"
                ? "bg-cyan-600 text-white"
                : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            Numerical ({numericalCount})
          </button>
        </div>
      </div>

      {/* Main 2-Column Symmetric Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Question Area */}
        <section className="flex flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#13151C] p-5 lg:col-span-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-purple-500/20 px-2.5 py-0.5 text-[11px] font-bold text-purple-200">
                  Q{safeIndex + 1} / {sectionQuestions.length} &bull; {effectiveSection}
                </span>
                <span className="rounded-md bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-300">
                  {currentQ.subject}
                </span>
                <span className="text-xs text-zinc-400">
                  {currentQ.chapter} &bull; {currentQ.year}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAddDoubt(currentQ)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    isQueued
                      ? "border-purple-500/50 bg-purple-500/15 text-purple-200"
                      : "border-white/10 bg-[#0B0C10] text-zinc-300 hover:border-white/25"
                  )}
                >
                  <HelpCircle className="size-3.5" />
                  <span>{isQueued ? "In Doubt Queue" : "Doubt Queue"}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setMarked((prev) => ({ ...prev, [currentQ.id]: !isMarked }))
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    isMarked
                      ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                      : "border-white/10 bg-[#0B0C10] text-zinc-300 hover:border-white/25"
                  )}
                >
                  <Flag className="size-3.5" />
                  <span>{isMarked ? "In Review" : "Keep in Review"}</span>
                </button>
              </div>
            </div>

            <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-zinc-100">
              {formatQuestionStem(currentQ.question_latex)}
            </p>

            {currentQ.options_json ? (
              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {Object.entries(currentQ.options_json).map(([key, val]) => {
                  const selected = currentAns === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setAnswer(currentQ.id, key)}
                      className={cn(
                        "flex items-start gap-2.5 rounded-xl border p-3.5 text-left text-xs transition-all",
                        selected
                          ? "border-emerald-500 bg-emerald-500/15 text-white"
                          : "border-white/[0.08] bg-[#0B0C10] text-zinc-200 hover:border-white/25"
                      )}
                    >
                      <span className="font-bold">{key}.</span>
                      <span>{val}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="mt-5">
                <label className="mb-1.5 block text-xs font-medium text-zinc-400">
                  Numerical Answer
                </label>
                <input
                  type="text"
                  value={currentAns}
                  onChange={(e) => setAnswer(currentQ.id, e.target.value)}
                  placeholder="Enter your numerical answer..."
                  className="w-full max-w-xs rounded-xl border border-white/10 bg-[#0B0C10] px-3.5 py-2.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-4">
            <button
              type="button"
              onClick={() => setAnswer(currentQ.id, "")}
              className="rounded-xl border border-white/10 bg-[#0B0C10] px-3.5 py-2 text-xs font-semibold text-zinc-300 hover:border-white/25"
            >
              Clear Response
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#0B0C10] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-white/25 disabled:opacity-40"
              >
                <ChevronLeft className="size-4" />
                <span>Previous</span>
              </button>

              <button
                type="button"
                disabled={safeIndex >= sectionQuestions.length - 1}
                onClick={() =>
                  setCurrentIndex((i) =>
                    Math.min(sectionQuestions.length - 1, i + 1)
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
              >
                <span>Save &amp; Next</span>
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Color-Coded Status Counts, Question Palette & Friend Progress */}
        <aside className="space-y-4 lg:col-span-4">
          {/* 4-Card Color-Coded Status Counts */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Status Summary ({questions.length} Qs)
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs">
                <span className="font-medium text-emerald-200">Answered</span>
                <span className="font-bold text-emerald-300">
                  {statusCounts.answered}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
                <span className="font-medium text-amber-200">In Review</span>
                <span className="font-bold text-amber-300">
                  {statusCounts.reviewOnly}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-purple-500/30 bg-purple-500/10 px-3 py-2 text-xs">
                <span className="font-medium text-purple-200">Ans + Review</span>
                <span className="font-bold text-purple-300">
                  {statusCounts.answeredAndReview}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0C10] px-3 py-2 text-xs">
                <span className="font-medium text-zinc-400">Unattempted</span>
                <span className="font-bold text-zinc-200">
                  {statusCounts.unattempted}
                </span>
              </div>
            </div>
          </div>

          {/* Section Question Palette */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              {activeSubject} &bull; {effectiveSection} Palette
            </p>
            <div className="mt-3 grid grid-cols-5 gap-2">
              {sectionQuestions.map((q, idx) => {
                const isAns = Boolean((answers[q.id] ?? "").trim());
                const isMrk = Boolean(marked[q.id]);
                const isCurr = idx === safeIndex;
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={cn(
                      "flex h-9 items-center justify-center rounded-lg border text-xs font-bold transition-all",
                      isCurr && "ring-2 ring-white",
                      isAns && isMrk
                        ? "border-purple-500/70 bg-purple-500/25 text-purple-200"
                        : isMrk
                          ? "border-amber-500/70 bg-amber-500/25 text-amber-200"
                          : isAns
                            ? "border-emerald-500/70 bg-emerald-500/25 text-emerald-200"
                            : "border-white/10 bg-[#0B0C10] text-zinc-400 hover:border-white/25"
                    )}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>

          {mode === "friend_room" && participants && participants.length > 0 && (
            <div className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
                <Users className="size-3.5 text-purple-400" />
                <span>Live Room Progress</span>
              </div>
              <div className="mt-3 space-y-2">
                {participants
                  .filter((p) => p.invite_status !== "invited")
                  .map((p) => (
                    <div
                      key={p.participant_key}
                      className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#0B0C10] px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-zinc-200">
                        {p.display_name}
                        {p.is_host ? " (Host)" : ""}
                      </span>
                      {p.invite_status === "submitted" ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                          <CheckCircle2 className="size-3.5" />
                          <span>Submitted</span>
                        </span>
                      ) : (
                        <span className="text-zinc-400">
                          {p.answered_count}/{questions.length}
                        </span>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
