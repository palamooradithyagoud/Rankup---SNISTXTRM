"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lightbulb,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import { addQuestionToDoubtQueue } from "@/lib/doubt-queue";
import { formatTimerClock } from "@/lib/mock-tests";
import { formatQuestionStem } from "@/lib/question-progress";
import { cn } from "@/lib/utils";
import type { MockRoomParticipant } from "@/types/mock-test";
import type { PracticeQuestion } from "@/types/questions";

type ReviewFilter = "all" | "wrong" | "correct" | "unattempted" | "friends-beat";

interface SubjectStats {
  subject: string;
  total: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
  accuracy: number;
}

interface ChapterStats {
  subject: string;
  chapter: string;
  total: number;
  correct: number;
  wrong: number;
  unattempted: number;
  accuracy: number;
}

function evaluateAnswers(
  questions: PracticeQuestion[],
  answers: Record<string, string>,
  posMarks: number,
  negMarks: number
) {
  let correct = 0;
  let wrong = 0;
  let unattempted = 0;
  const bySubjectMap = new Map<string, SubjectStats>();
  const byChapterMap = new Map<string, ChapterStats>();

  for (const q of questions) {
    const subj = q.subject || "General";
    const sStat = bySubjectMap.get(subj) ?? {
      subject: subj,
      total: 0,
      correct: 0,
      wrong: 0,
      unattempted: 0,
      score: 0,
      accuracy: 0,
    };
    sStat.total += 1;

    const cKey = `${subj}::${q.chapter}`;
    const cStat = byChapterMap.get(cKey) ?? {
      subject: subj,
      chapter: q.chapter,
      total: 0,
      correct: 0,
      wrong: 0,
      unattempted: 0,
      accuracy: 0,
    };
    cStat.total += 1;

    const raw = (answers[q.id] ?? "").trim();
    if (!raw) {
      unattempted += 1;
      sStat.unattempted += 1;
      cStat.unattempted += 1;
    } else if (raw.toLowerCase() === q.correct_option.trim().toLowerCase()) {
      correct += 1;
      sStat.correct += 1;
      sStat.score += posMarks;
      cStat.correct += 1;
    } else {
      wrong += 1;
      sStat.wrong += 1;
      sStat.score -= negMarks;
      cStat.wrong += 1;
    }

    const sAttempted = sStat.correct + sStat.wrong;
    sStat.accuracy = sAttempted > 0 ? Math.round((sStat.correct / sAttempted) * 100) : 0;
    const cAttempted = cStat.correct + cStat.wrong;
    cStat.accuracy = cAttempted > 0 ? Math.round((cStat.correct / cAttempted) * 100) : 0;

    bySubjectMap.set(subj, sStat);
    byChapterMap.set(cKey, cStat);
  }

  const score = correct * posMarks - wrong * negMarks;
  const potentialScore = correct * posMarks;
  const negativeLost = wrong * negMarks;
  const attempted = correct + wrong;
  const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;

  return {
    score,
    maxScore: questions.length * posMarks,
    potentialScore,
    negativeLost,
    correct,
    wrong,
    unattempted,
    accuracy,
    bySubject: Array.from(bySubjectMap.values()),
    byChapter: Array.from(byChapterMap.values()),
  };
}

export function MockReportView({
  title,
  source,
  questions,
  myAnswers,
  timeTakenSeconds,
  questionTimes,
  positiveMarks,
  negativeMarks,
  participants,
  viewerUserId,
}: {
  title: string;
  source: "mock_test" | "friend_room";
  questions: PracticeQuestion[];
  myAnswers: Record<string, string>;
  timeTakenSeconds: number;
  questionTimes?: Record<string, number>;
  positiveMarks: number;
  negativeMarks: number;
  participants?: MockRoomParticipant[];
  viewerUserId?: string;
}) {
  const subjects = useMemo(() => {
    const canonical = ["Physics", "Chemistry", "Mathematics"];
    const present = Array.from(new Set(questions.map((q) => q.subject)));
    return present.sort((a, b) => {
      const ia = canonical.indexOf(a);
      const ib = canonical.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [questions]);

  const [activeSubject, setActiveSubject] = useState<string>(() => subjects[0] ?? "Physics");
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");
  const [doubtQueued, setDoubtQueued] = useState<Record<string, boolean>>({});
  const [bulkQueueBusy, setBulkQueueBusy] = useState(false);

  const myStats = useMemo(
    () => evaluateAnswers(questions, myAnswers, positiveMarks, negativeMarks),
    [questions, myAnswers, positiveMarks, negativeMarks]
  );

  const weakChapters = useMemo(
    () =>
      [...myStats.byChapter]
        .filter((c) => c.wrong > 0 || c.unattempted > 0)
        .sort((a, b) => b.wrong - a.wrong || a.accuracy - b.accuracy)
        .slice(0, 5),
    [myStats.byChapter]
  );

  const wrongQuestions = useMemo(
    () =>
      questions.filter((q) => {
        const ans = (myAnswers[q.id] ?? "").trim();
        return ans.length > 0 && ans.toLowerCase() !== q.correct_option.trim().toLowerCase();
      }),
    [questions, myAnswers]
  );

  // Friend comparison analytics
  const activeFriends = useMemo(
    () =>
      (participants ?? []).filter(
        (p) => p.invite_status !== "invited"
      ),
    [participants]
  );

  const friendBreakdowns = useMemo(
    () =>
      activeFriends.map((p) => ({
        participant: p,
        stats: evaluateAnswers(questions, p.answers ?? {}, positiveMarks, negativeMarks),
      })),
    [activeFriends, questions, positiveMarks, negativeMarks]
  );

  const otherFriends = useMemo(
    () => activeFriends.filter((p) => p.participant_key !== viewerUserId),
    [activeFriends, viewerUserId]
  );

  // Actionable improvements list
  const improvements = useMemo(() => {
    const tips: string[] = [];
    if (myStats.negativeLost > 0) {
      tips.push(
        `You lost ${myStats.negativeLost} marks to negative marking across ${myStats.wrong} wrong answers. Skipping uncertain questions would lift your score from ${myStats.score} to ${myStats.potentialScore}.`
      );
    }
    const topWeak = weakChapters.filter((c) => c.wrong > 0).slice(0, 2);
    if (topWeak.length > 0) {
      tips.push(
        `Priority chapters to revise: ${topWeak.map((c) => `${c.chapter} (${c.wrong} wrong)`).join(", ")}.`
      );
    }
    if (myStats.unattempted > Math.ceil(questions.length * 0.35)) {
      tips.push(
        `${myStats.unattempted} questions were left unattempted. Practice timed sprints to improve question-selection speed.`
      );
    }
    if (questionTimes) {
      const timeTraps = wrongQuestions.filter((q) => (questionTimes[q.id] ?? 0) >= 180);
      if (timeTraps.length > 0) {
        tips.push(
          `Time Traps detected: You spent 3+ minutes on ${timeTraps.length} wrong question(s). Flag and move on after 2 minutes to protect your score.`
        );
      }
    }
    if (source === "friend_room" && friendBreakdowns.length > 1) {
      const sorted = [...friendBreakdowns].sort((a, b) => b.stats.score - a.stats.score);
      const leader = sorted[0];
      if (leader && leader.participant.participant_key !== viewerUserId) {
        const gap = leader.stats.score - myStats.score;
        tips.push(
          `${leader.participant.display_name} leads by ${gap} pts. Use the "Friends Solved, You Missed" filter below to review those exact questions.`
        );
      }
    }
    if (tips.length === 0) {
      tips.push("Strong accuracy and discipline! Keep challenging yourself with unattempted PYQs.");
    }
    return tips;
  }, [myStats, weakChapters, questions.length, source, friendBreakdowns, viewerUserId, questionTimes, wrongQuestions]);

  const handleQueueSingle = async (qId: string) => {
    setDoubtQueued((prev) => ({ ...prev, [qId]: true }));
    try {
      await addQuestionToDoubtQueue({
        questionId: qId,
        source,
        sourceLabel: title,
      });
    } catch {
      setDoubtQueued((prev) => ({ ...prev, [qId]: false }));
    }
  };

  const handleQueueAllMistakes = async () => {
    if (wrongQuestions.length === 0 || bulkQueueBusy) return;
    setBulkQueueBusy(true);
    try {
      for (const q of wrongQuestions) {
        await addQuestionToDoubtQueue({
          questionId: q.id,
          source,
          sourceLabel: title,
        });
        setDoubtQueued((prev) => ({ ...prev, [q.id]: true }));
      }
    } finally {
      setBulkQueueBusy(false);
    }
  };

  // Sectioned questions for the active Subject + ReviewFilter
  const subjectQuestions = useMemo(
    () => questions.filter((q) => q.subject === activeSubject),
    [questions, activeSubject]
  );

  const filteredSectionQuestions = useMemo(() => {
    return subjectQuestions.filter((q) => {
      const ans = (myAnswers[q.id] ?? "").trim();
      const isCorrect =
        ans.length > 0 && ans.toLowerCase() === q.correct_option.trim().toLowerCase();
      const isWrong = ans.length > 0 && !isCorrect;
      const isUnattempted = ans.length === 0;

      if (reviewFilter === "wrong") return isWrong;
      if (reviewFilter === "correct") return isCorrect;
      if (reviewFilter === "unattempted") return isUnattempted;
      if (reviewFilter === "friends-beat") {
        if (isCorrect) return false;
        return otherFriends.some((f) => {
          const fAns = (f.answers?.[q.id] ?? "").trim();
          return fAns.length > 0 && fAns.toLowerCase() === q.correct_option.trim().toLowerCase();
        });
      }
      return true;
    });
  }, [subjectQuestions, myAnswers, reviewFilter, otherFriends]);

  return (
    <div className="space-y-5">
      {/* 1. Symmetric 4-Card KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-purple-500/25 bg-[#13151C] p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-zinc-400">Your Score</p>
          <p className="mt-1 text-2xl font-bold text-purple-300">
            {myStats.score} / {myStats.maxScore}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-500/25 bg-[#13151C] p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-zinc-400">
            Potential (No &minus;{negativeMarks})
          </p>
          <p className="mt-1 text-2xl font-bold text-sky-300">
            {myStats.potentialScore}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-500/25 bg-[#13151C] p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-zinc-400">Accuracy</p>
          <p className="mt-1 text-2xl font-bold text-emerald-300">
            {myStats.accuracy}%
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#13151C] p-4 text-center">
          <p className="text-[11px] uppercase tracking-wider text-zinc-400">Time Taken</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {formatTimerClock(timeTakenSeconds)}
          </p>
        </div>
      </div>

      {/* 2. Mistakes & Improvements Report */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {/* Weak Chapters */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <AlertTriangle className="size-4" />
              <span>Mistake Breakdown by Chapter</span>
            </div>
            {wrongQuestions.length > 0 && (
              <button
                type="button"
                disabled={bulkQueueBusy}
                onClick={() => void handleQueueAllMistakes()}
                className="inline-flex items-center gap-1 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-500/25 disabled:opacity-50"
              >
                <HelpCircle className="size-3" />
                <span>
                  {bulkQueueBusy
                    ? "Adding..."
                    : `Queue All ${wrongQuestions.length} Mistakes`}
                </span>
              </button>
            )}
          </div>

          {weakChapters.length === 0 ? (
            <p className="mt-4 text-xs text-emerald-300">
              Zero chapter mistakes! Clean sweep.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {weakChapters.map((c) => (
                <div key={`${c.subject}-${c.chapter}`} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-zinc-200">
                      {c.chapter}{" "}
                      <span className="text-[10px] text-zinc-500">({c.subject})</span>
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      <strong className="text-red-300">{c.wrong} wrong</strong> &bull;{" "}
                      {c.accuracy}% acc
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        c.accuracy >= 70
                          ? "bg-emerald-500"
                          : c.accuracy >= 40
                            ? "bg-amber-500"
                            : "bg-red-500"
                      )}
                      style={{ width: `${Math.max(8, c.accuracy)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Actionable Improvements */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300">
            <Lightbulb className="size-4" />
            <span>Actionable Improvements</span>
          </div>
          <ul className="mt-4 space-y-2.5">
            {improvements.map((tip, i) => (
              <li
                key={i}
                className="flex items-start gap-2.5 rounded-xl border border-white/[0.06] bg-[#0B0C10] p-3 text-xs leading-relaxed text-zinc-200"
              >
                <TrendingUp className="mt-0.5 size-3.5 shrink-0 text-cyan-400" />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* 3. Subject-wise Performance & Friend Comparison */}
      <section className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-5">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
          {source === "friend_room" ? (
            <>
              <Users className="size-4 text-purple-400" />
              <span>Friend Standings &amp; Subject Differences</span>
            </>
          ) : (
            <>
              <Sparkles className="size-4 text-purple-400" />
              <span>Subject-wise Performance</span>
            </>
          )}
        </div>

        {/* Your Subject Cards */}
        <div
          className={cn(
            "mt-4 grid grid-cols-1 gap-3",
            myStats.bySubject.length === 2
              ? "sm:grid-cols-2"
              : myStats.bySubject.length >= 3
                ? "sm:grid-cols-3"
                : ""
          )}
        >
          {myStats.bySubject.map((s) => (
            <div
              key={s.subject}
              className="rounded-xl border border-white/[0.07] bg-[#0B0C10] p-3.5 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">{s.subject}</span>
                <span className="rounded bg-purple-500/20 px-2 py-0.5 font-bold text-purple-200">
                  {s.score} pts
                </span>
              </div>
              <p className="mt-2 text-[11px] text-zinc-400">
                <span className="text-emerald-300">{s.correct} Right</span> &bull;{" "}
                <span className="text-red-300">{s.wrong} Wrong</span> &bull;{" "}
                <span>{s.unattempted} Skip</span> &bull; {s.accuracy}% Acc
              </p>
            </div>
          ))}
        </div>

        {/* Friend Head-to-Head Comparison Table (Friend Mock Only) */}
        {source === "friend_room" && friendBreakdowns.length > 0 && (
          <div className="mt-4 space-y-2.5 border-t border-white/[0.06] pt-4">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
              <Trophy className="size-3.5" />
              <span>Live Friend Comparison</span>
            </div>
            {[...friendBreakdowns]
              .sort(
                (a, b) =>
                  b.stats.score - a.stats.score ||
                  a.participant.time_taken_seconds - b.participant.time_taken_seconds
              )
              .map(({ participant: p, stats }, rank) => {
                const isMe = p.participant_key === viewerUserId;
                return (
                  <div
                    key={p.participant_key}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs",
                      isMe
                        ? "border-purple-500/40 bg-purple-500/10"
                        : "border-white/[0.07] bg-[#0B0C10]"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-white/10 font-bold text-white">
                        #{rank + 1}
                      </span>
                      <div>
                        <p className="font-bold text-white">
                          {p.display_name}
                          {isMe ? " (You)" : ""}
                          {p.is_host ? " • Host" : ""}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {p.invite_status === "submitted"
                            ? stats.bySubject
                                .map((sb) => `${sb.subject.slice(0, 3)}: ${sb.score}`)
                                .join(" · ")
                            : `In progress (${p.answered_count}/${questions.length})`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {p.invite_status === "submitted" && (
                        <span className="text-[11px] text-zinc-400">
                          {stats.accuracy}% acc &bull;{" "}
                          {formatTimerClock(p.time_taken_seconds)}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-lg bg-purple-500/15 px-3 py-1 font-bold text-purple-200">
                        <Award className="size-3.5" />
                        <span>{stats.score} pts</span>
                      </span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}
      </section>

      {/* 4. Sectioned Question Review (Click Physics -> Only Physics!) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#13151C] p-3.5">
          {/* Subject Section Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {subjects.map((subj) => {
              const count = questions.filter((q) => q.subject === subj).length;
              const active = subj === activeSubject;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setActiveSubject(subj)}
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

          {/* Status Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "wrong", label: "Wrong" },
                { key: "correct", label: "Correct" },
                { key: "unattempted", label: "Unattempted" },
                ...(source === "friend_room" && otherFriends.length > 0
                  ? [{ key: "friends-beat", label: "Friends Solved, You Missed" }]
                  : []),
              ] as { key: ReviewFilter; label: string }[]
            ).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setReviewFilter(f.key)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  reviewFilter === f.key
                    ? "border-purple-500/70 bg-purple-500/20 text-purple-200"
                    : "border-white/[0.08] bg-[#0B0C10] text-zinc-400 hover:text-zinc-200"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {filteredSectionQuestions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/15 bg-[#13151C]/70 p-8 text-center text-xs text-zinc-400">
            No {activeSubject} questions match this filter.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredSectionQuestions.map((q, idx) => {
              const ans = (myAnswers[q.id] ?? "").trim();
              const isCorrect =
                ans.length > 0 &&
                ans.toLowerCase() === q.correct_option.trim().toLowerCase();
              const queued = Boolean(doubtQueued[q.id]);

              return (
                <article
                  key={q.id}
                  className="rounded-2xl border border-white/[0.08] bg-[#13151C] p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-white">
                        {activeSubject} Q{idx + 1}
                      </span>
                      <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-[10px] font-semibold text-indigo-300">
                        {q.question_type}
                      </span>
                      <span className="text-zinc-400">
                        {q.chapter} &bull; {q.year}
                      </span>
                      {questionTimes && (questionTimes[q.id] ?? 0) > 0 && (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-semibold",
                            !isCorrect && ans && (questionTimes[q.id] ?? 0) >= 180
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-white/[0.06] text-zinc-400"
                          )}
                        >
                          <Clock className="size-3" />
                          <span>
                            {formatTimerClock(questionTimes[q.id] ?? 0)}
                            {!isCorrect && ans && (questionTimes[q.id] ?? 0) >= 180
                              ? " • Time Trap"
                              : ""}
                          </span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {ans ? (
                        isCorrect ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                            <CheckCircle2 className="size-3.5" />
                            <span>Correct ({ans})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-xs font-semibold text-red-300">
                            <XCircle className="size-3.5" />
                            <span>
                              Your: {ans} &bull; Correct: {q.correct_option}
                            </span>
                          </span>
                        )
                      ) : (
                        <span className="rounded-full bg-white/[0.06] px-2.5 py-0.5 text-xs text-zinc-300">
                          Unattempted &bull; Correct: {q.correct_option}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleQueueSingle(q.id)}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold",
                          queued
                            ? "border-purple-500/50 bg-purple-500/20 text-purple-200"
                            : "border-white/10 bg-[#0B0C10] text-zinc-300 hover:border-white/25"
                        )}
                      >
                        <HelpCircle className="size-3" />
                        <span>{queued ? "In Doubt Queue" : "Add to Doubt Queue"}</span>
                      </button>
                    </div>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-zinc-200">
                    {formatQuestionStem(q.question_latex)}
                  </p>

                  {/* Per-Question Friend Differences */}
                  {source === "friend_room" && otherFriends.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-white/[0.06] pt-2.5">
                      {otherFriends.map((f) => {
                        const fAns = (f.answers?.[q.id] ?? "").trim();
                        const fRight =
                          fAns.length > 0 &&
                          fAns.toLowerCase() === q.correct_option.trim().toLowerCase();
                        return (
                          <span
                            key={f.participant_key}
                            className={cn(
                              "rounded-lg border px-2.5 py-1 text-[11px] font-medium",
                              !fAns
                                ? "border-white/10 bg-[#0B0C10] text-zinc-400"
                                : fRight
                                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                  : "border-red-500/30 bg-red-500/10 text-red-300"
                            )}
                          >
                            {f.display_name}: {fAns ? `${fAns} (${fRight ? "✓" : "✗"})` : "Skipped"}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
