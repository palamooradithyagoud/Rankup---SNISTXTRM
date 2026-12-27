"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bookmark,
  Check,
  ChevronRight,
  ClipboardList,
  Clock,
  Flame,
  HelpCircle,
  History,
  ListOrdered,
  RotateCcw,
  Settings,
  Share2,
  SlidersHorizontal,
  Video,
  X,
} from "lucide-react";
import { AiHintPanel } from "@/components/practice/ai-hint-panel";
import { SyncedReactionImage } from "@/components/practice/synced-reaction-image";
import { getLocalDateKey } from "@/lib/daily-goal";
import {
  getConsecutiveCorrectMemorySnapshot,
  getServerConsecutiveCorrectSnapshot,
  subscribeProgressStore,
  type ComboMilestoneKind,
} from "@/lib/progress-db-store";
import {
  COINS_PER_CORRECT_ANSWER,
  formatQuestionStem,
  recordChapterTestHistory,
  recordQuestionAttempt,
  toggleQuestionBookmark,
} from "@/lib/question-progress";
import {
  addQuestionToDoubtQueue,
  fetchDoubtQueue,
  removeDoubtQueueItem,
  subscribeDoubtQueue,
} from "@/lib/doubt-queue";
import { preloadReactionAudio } from "@/lib/student-profile";
import { cn } from "@/lib/utils";
import type {
  PracticeQuestion,
  QuestionBankInitialTab,
  QuestionBucketFilter,
  QuestionProgressStoreState,
} from "@/types/questions";

interface ChapterQuestionsViewProps {
  examLabel: string;
  subjectLabel: string;
  chapterName: string;
  questions: PracticeQuestion[];
  loadingQuestions: boolean;
  progress: QuestionProgressStoreState;
  initialTab: QuestionBankInitialTab;
  initialBucket: QuestionBucketFilter;
  initialSolverOpen?: boolean;
  onBack: () => void;
  onGoAnalysis?: () => void;
}

type BottomSubView = "questions" | "history" | "bookmarks" | "mistakes";
type TopicFilterPill = "all" | "must-do" | "mcq" | "numerical";

export function ChapterQuestionsView({
  examLabel,
  subjectLabel,
  chapterName,
  questions,
  loadingQuestions,
  progress,
  initialTab,
  initialBucket,
  initialSolverOpen = false,
  onBack,
  onGoAnalysis,
}: ChapterQuestionsViewProps) {
  const [activeTab, setActiveTab] = useState<QuestionBankInitialTab>(initialTab);
  const [bottomView, setBottomView] = useState<BottomSubView>("questions");
  const [hideAttempted, setHideAttempted] = useState(false);
  const [bucketFilter, setBucketFilter] = useState<QuestionBucketFilter>(initialBucket);
  const [yearFilter, setYearFilter] = useState<string>(
    initialBucket === "latest-2025" ? "2025" : "all"
  );
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const [topicPill, setTopicPill] = useState<TopicFilterPill>("all");
  const [sortNewestFirst, setSortNewestFirst] = useState(true);

  const [activeQuestionIndex, setActiveQuestionIndex] = useState<number | null>(
    initialSolverOpen && questions.length > 0 ? 0 : null
  );
  const [draftAnswer, setDraftAnswer] = useState("");
  const [isChecked, setIsChecked] = useState(false);
  const [revealCorrectAnswer, setRevealCorrectAnswer] = useState(false);
  const [questionTimerSec, setQuestionTimerSec] = useState(0);
  const [copiedShare, setCopiedShare] = useState(false);
  const [showDetailsStrip, setShowDetailsStrip] = useState(false);
  const [timedMode, setTimedMode] = useState(false);
  const [timedScore, setTimedScore] = useState({ attempted: 0, correct: 0 });
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [doubtQuestionIds, setDoubtQuestionIds] = useState<Record<string, boolean>>({});
  const [doubtBusyId, setDoubtBusyId] = useState<string | null>(null);
  const [streakCelebration, setStreakCelebration] = useState<{
    streakDays: number;
    solvedToday: number;
    dailyGoal: number;
  } | null>(null);
  const [comboMilestone, setComboMilestone] = useState<{
    id: number;
    kind: ComboMilestoneKind;
  } | null>(null);
  const [answerReaction, setAnswerReaction] = useState<{
    id: number;
    kind: "correct" | "wrong";
  } | null>(null);
  const reactionSeqRef = useRef(0);
  const reactionDoneIdRef = useRef(0);
  const reactionTimerRef = useRef<number | null>(null);
  const comboTimerRef = useRef<number | null>(null);
  const pendingStreakRef = useRef<{
    reactionId: number;
    data: { streakDays: number; solvedToday: number; dailyGoal: number };
  } | null>(null);
  const pendingComboRef = useRef<{
    reactionId: number;
    kind: ComboMilestoneKind;
  } | null>(null);

  const consecutiveCorrect = useSyncExternalStore(
    subscribeProgressStore,
    getConsecutiveCorrectMemorySnapshot,
    getServerConsecutiveCorrectSnapshot
  );

  useEffect(() => {
    let cancelled = false;
    const loadDoubtIds = () => {
      fetchDoubtQueue()
        .then((res) => {
          if (cancelled) return;
          const map: Record<string, boolean> = {};
          for (const item of res.items) {
            map[item.question_id] = true;
          }
          setDoubtQuestionIds(map);
        })
        .catch(() => {});
    };
    loadDoubtIds();
    const unsubscribe = subscribeDoubtQueue(loadDoubtIds);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleToggleDoubtQueue = useCallback(
    async (question: PracticeQuestion) => {
      if (doubtBusyId === question.id) return;
      const currentlyQueued = Boolean(doubtQuestionIds[question.id]);
      setDoubtBusyId(question.id);
      setDoubtQuestionIds((prev) => ({
        ...prev,
        [question.id]: !currentlyQueued,
      }));
      try {
        if (currentlyQueued) {
          await removeDoubtQueueItem(question.id);
        } else {
          await addQuestionToDoubtQueue({
            questionId: question.id,
            source: "pyq",
            sourceLabel: `${examLabel} ${question.year}`,
          });
        }
      } catch {
        setDoubtQuestionIds((prev) => ({
          ...prev,
          [question.id]: currentlyQueued,
        }));
      } finally {
        setDoubtBusyId((curr) => (curr === question.id ? null : curr));
      }
    },
    [doubtBusyId, doubtQuestionIds, examLabel]
  );

  const launchComboMilestone = useCallback((kind: ComboMilestoneKind) => {
    if (comboTimerRef.current !== null) {
      window.clearTimeout(comboTimerRef.current);
      comboTimerRef.current = null;
    }
    const id = (reactionSeqRef.current += 1);
    setComboMilestone({ id, kind });
    comboTimerRef.current = window.setTimeout(() => {
      comboTimerRef.current = null;
      setComboMilestone((curr) => (curr?.id === id ? null : curr));
    }, 4500);
  }, []);

  const scheduleComboDismiss = useCallback((comboId: number) => {
    if (comboTimerRef.current !== null) {
      window.clearTimeout(comboTimerRef.current);
    }
    comboTimerRef.current = window.setTimeout(() => {
      comboTimerRef.current = null;
      setComboMilestone((curr) => (curr?.id === comboId ? null : curr));
    }, 2800);
  }, []);

  const closeStreakAndAdvance = () => {
    setStreakCelebration(null);
    const pendingCombo = pendingComboRef.current;
    if (pendingCombo) {
      pendingComboRef.current = null;
      launchComboMilestone(pendingCombo.kind);
    }
  };

  // Preload all 6 reaction WebPs and decoded AudioBuffers immediately on chapter entry
  useEffect(() => {
    preloadReactionAudio();
  }, []);

  useEffect(() => {
    return () => {
      if (reactionTimerRef.current !== null) {
        window.clearTimeout(reactionTimerRef.current);
      }
      if (comboTimerRef.current !== null) {
        window.clearTimeout(comboTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!streakCelebration) return;
    const timer = window.setTimeout(() => {
      setStreakCelebration(null);
      const pendingCombo = pendingComboRef.current;
      if (pendingCombo) {
        pendingComboRef.current = null;
        launchComboMilestone(pendingCombo.kind);
      }
    }, 4400);
    return () => window.clearTimeout(timer);
  }, [streakCelebration, launchComboMilestone]);

  useEffect(() => {
    if (!timedMode) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timedMode]);

  useEffect(() => {
    if (activeQuestionIndex === null || isChecked) return;
    const id = window.setInterval(() => {
      setQuestionTimerSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeQuestionIndex, isChecked]);

  const topicGroups = useMemo(() => {
    const map = new Map<string, { topic: string; count: number; mcq: number; numerical: number }>();
    for (const q of questions) {
      const name = q.topic || "General";
      const existing = map.get(name) ?? { topic: name, count: 0, mcq: 0, numerical: 0 };
      existing.count += 1;
      if (q.question_type.toUpperCase() === "NUMERICAL") {
        existing.numerical += 1;
      } else {
        existing.mcq += 1;
      }
      map.set(name, existing);
    }
    const list = Array.from(map.values()).sort((a, b) => b.count - a.count);
    const threshold =
      list.length > 1 ? list[Math.max(0, Math.floor(list.length * 0.4) - 1)].count : 1;
    return list.map((item) => ({
      ...item,
      mustDo: item.count >= threshold && item.count >= 2,
    }));
  }, [questions]);

  const filteredTopics = useMemo(() => {
    if (topicPill === "must-do") return topicGroups.filter((t) => t.mustDo);
    if (topicPill === "mcq") return topicGroups.filter((t) => t.mcq > 0);
    if (topicPill === "numerical") return topicGroups.filter((t) => t.numerical > 0);
    return topicGroups;
  }, [topicGroups, topicPill]);

  const filteredQuestions = useMemo(() => {
    let list = [...questions];

    if (bottomView === "bookmarks") {
      list = list.filter((q) => Boolean(progress.bookmarks[q.id]));
    } else if (bottomView === "mistakes") {
      list = list.filter((q) => {
        const attempt = progress.attempts[q.id];
        return Boolean(attempt && !attempt.isCorrect);
      });
    }

    if (selectedTopic) {
      list = list.filter((q) => (q.topic || "General") === selectedTopic);
    }

    if (bucketFilter === "mcq") {
      list = list.filter((q) => q.question_type.toUpperCase() === "MCQ");
    } else if (bucketFilter === "numerical") {
      list = list.filter((q) => q.question_type.toUpperCase() === "NUMERICAL");
    } else if (bucketFilter === "recommended") {
      const verified = list.filter((q) => q.source_tier === "clean_verified");
      if (verified.length > 0) {
        list = verified;
      } else {
        const latest = list.filter((q) => q.year === 2025);
        if (latest.length > 0) list = latest;
      }
    } else if (bucketFilter === "prior-years") {
      const prior = list.filter((q) => q.year < 2025);
      if (prior.length > 0) list = prior;
    } else if (bucketFilter === "must-do") {
      const mustTopics = new Set(topicGroups.filter((t) => t.mustDo).map((t) => t.topic));
      const subset = list.filter((q) => mustTopics.has(q.topic || "General") || q.year === 2025);
      if (subset.length > 0) list = subset;
    }

    if (yearFilter !== "all") {
      list = list.filter((q) => String(q.year) === yearFilter);
    }

    if (hideAttempted) {
      list = list.filter((q) => !progress.attempts[q.id]);
    }

    list.sort((a, b) => (sortNewestFirst ? b.year - a.year : a.year - b.year));
    return list;
  }, [
    questions,
    bottomView,
    progress.bookmarks,
    progress.attempts,
    selectedTopic,
    bucketFilter,
    yearFilter,
    hideAttempted,
    sortNewestFirst,
    topicGroups,
  ]);

  const chapterHistory = useMemo(
    () =>
      progress.testHistory.filter((h) => h.subject === subjectLabel && h.chapter === chapterName),
    [progress.testHistory, subjectLabel, chapterName]
  );

  const activeQuestion =
    activeQuestionIndex !== null && filteredQuestions[activeQuestionIndex]
      ? filteredQuestions[activeQuestionIndex]
      : null;

  const openQuestionAt = (idx: number) => {
    const q = filteredQuestions[idx];
    if (!q) return;
    const prevAttempt = progress.attempts[q.id];
    setAnswerReaction(null);
    setDraftAnswer(prevAttempt?.selectedAnswer ?? "");
    setIsChecked(Boolean(prevAttempt));
    setRevealCorrectAnswer(false);
    setQuestionTimerSec(0);
    setCopiedShare(false);
    setActiveQuestionIndex(idx);
  };

  const advanceAfterCornerReaction = useCallback(
    (reactionId: number) => {
      if (reactionSeqRef.current !== reactionId) return;

      const pendingStreak = pendingStreakRef.current;
      if (pendingStreak && pendingStreak.reactionId === reactionId) {
        pendingStreakRef.current = null;
        setStreakCelebration(pendingStreak.data);
        return;
      }

      const pendingCombo = pendingComboRef.current;
      if (pendingCombo && pendingCombo.reactionId === reactionId) {
        pendingComboRef.current = null;
        launchComboMilestone(pendingCombo.kind);
      }
    },
    [launchComboMilestone]
  );

  const scheduleCornerDismiss = useCallback(
    (reactionId: number) => {
      if (reactionTimerRef.current !== null) {
        window.clearTimeout(reactionTimerRef.current);
      }
      reactionTimerRef.current = window.setTimeout(() => {
        reactionTimerRef.current = null;
        reactionDoneIdRef.current = reactionId;
        setAnswerReaction((curr) => (curr?.id === reactionId ? null : curr));
        advanceAfterCornerReaction(reactionId);
      }, 2150);
    },
    [advanceAfterCornerReaction]
  );

  const handleCheckAnswer = async (q: PracticeQuestion, rawAnswer: string) => {
    const cleaned = rawAnswer.trim();
    if (!cleaned) return;
    const isCorrect = cleaned.toLowerCase() === q.correct_option.trim().toLowerCase();
    const prevAttempt = progress.attempts[q.id];
    const alreadyAttempted = Boolean(prevAttempt);

    const nextReactionId = (reactionSeqRef.current += 1);
    if (reactionTimerRef.current !== null) {
      window.clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = null;
    }
    pendingStreakRef.current = null;
    pendingComboRef.current = null;

    setAnswerReaction({ id: nextReactionId, kind: isCorrect ? "correct" : "wrong" });

    // Safety fallback if image loading ever takes abnormally long
    reactionTimerRef.current = window.setTimeout(() => {
      reactionTimerRef.current = null;
      reactionDoneIdRef.current = nextReactionId;
      setAnswerReaction((curr) => (curr?.id === nextReactionId ? null : curr));
      advanceAfterCornerReaction(nextReactionId);
    }, 3600);

    setDraftAnswer(cleaned);
    setIsChecked(true);
    setRevealCorrectAnswer(false);

    if (timedMode && !alreadyAttempted) {
      setTimedScore((prev) => ({
        attempted: prev.attempted + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
      }));
    }

    const result = await recordQuestionAttempt({
      questionId: q.id,
      subject: subjectLabel,
      chapter: chapterName,
      selectedAnswer: cleaned,
      isCorrect,
      todayKey: getLocalDateKey(),
    });

    if (reactionSeqRef.current !== nextReactionId && reactionDoneIdRef.current !== nextReactionId) {
      return;
    }

    if (result.streakIncreased) {
      pendingStreakRef.current = {
        reactionId: nextReactionId,
        data: {
          streakDays: result.streakDays,
          solvedToday: result.solvedToday,
          dailyGoal: result.dailyGoal,
        },
      };
    }

    if (result.comboMilestone) {
      pendingComboRef.current = {
        reactionId: nextReactionId,
        kind: result.comboMilestone,
      };
    }

    if (reactionDoneIdRef.current === nextReactionId && reactionTimerRef.current === null) {
      advanceAfterCornerReaction(nextReactionId);
    }
  };

  const handleTryAgain = () => {
    setAnswerReaction(null);
    setDraftAnswer("");
    setIsChecked(false);
    setRevealCorrectAnswer(false);
    setQuestionTimerSec(0);
  };

  const finishTimedMode = () => {
    if (timedMode && timedScore.attempted > 0) {
      recordChapterTestHistory({
        subject: subjectLabel,
        chapter: chapterName,
        attemptedCount: timedScore.attempted,
        correctCount: timedScore.correct,
        totalCount: filteredQuestions.length,
      });
    }
    setTimedMode(false);
    setElapsedSeconds(0);
    setActiveQuestionIndex(null);
  };

  // Interactive Question Solver Overlay View (Matches Answering & Wrong States)
  if (activeQuestion && activeQuestionIndex !== null) {
    const attempt = progress.attempts[activeQuestion.id];
    const effectiveSelected = (
      isChecked ? (attempt?.selectedAnswer ?? draftAnswer) : draftAnswer
    ).trim();
    const isAttemptCorrect =
      isChecked &&
      effectiveSelected.length > 0 &&
      effectiveSelected.toLowerCase() === activeQuestion.correct_option.trim().toLowerCase();
    const isAttemptWrong = isChecked && !isAttemptCorrect;

    const isBookmarked = Boolean(progress.bookmarks[activeQuestion.id]);
    const isInDoubtQueue = Boolean(doubtQuestionIds[activeQuestion.id]);
    const optionEntries = activeQuestion.options_json
      ? Object.entries(activeQuestion.options_json)
      : [];

    const timerSecText =
      questionTimerSec < 60
        ? `${String(questionTimerSec).padStart(2, "0")}s`
        : `${Math.floor(questionTimerSec / 60)}m ${String(questionTimerSec % 60).padStart(2, "0")}s`;

    const fireNavbarActive = consecutiveCorrect >= 2;
    const fireProgressPct = Math.min(100, Math.round((consecutiveCorrect / 10) * 100));

    return (
      <div data-testid="question-solver-view" className="flex min-h-screen flex-col pb-24">
        {/* Top Bar: Normal Navbar OR Fire Progress Bar (>= 2 consecutive right answers) */}
        <div
          data-testid="solver-top-navbar"
          data-fire-active={fireNavbarActive ? "true" : "false"}
          data-streak-count={consecutiveCorrect}
          className={cn(
            "sticky top-0 z-20 border-b px-4 transition-colors duration-300",
            fireNavbarActive
              ? "border-[#ea580c]/45 bg-[#1b1411] pt-2.5 pb-2.5"
              : "border-[#22262f] bg-[#13161b] py-3"
          )}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setActiveQuestionIndex(null)}
              aria-label="Back to question list"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-zinc-100 transition-colors hover:bg-[#1e222b]"
            >
              <ArrowLeft className="size-4.5" />
            </button>

            {fireNavbarActive ? (
              <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5">
                <Flame className="size-4 shrink-0 fill-[#fb923c] text-[#f97316]" />
                <span
                  data-testid="solver-fire-streak-label"
                  className="text-xs font-extrabold tracking-tight text-white tabular-nums"
                >
                  {consecutiveCorrect} Correct
                </span>
                <span className="text-[11px] font-semibold text-[#fdba74] tabular-nums">
                  &middot; {consecutiveCorrect}/10
                </span>
              </div>
            ) : (
              <p className="min-w-0 flex-1 truncate text-center text-xs font-medium text-zinc-200">
                {examLabel} &gt; {chapterName}
              </p>
            )}

            <button
              type="button"
              onClick={() => setShowDetailsStrip((prev) => !prev)}
              aria-label="Question details"
              className={cn(
                "inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors",
                showDetailsStrip
                  ? "bg-[#1e2636] text-[#60a5fa]"
                  : "text-zinc-200 hover:bg-[#1e222b]"
              )}
            >
              <Settings className="size-4.5" />
            </button>
          </div>

          {fireNavbarActive && (
            <div data-testid="solver-fire-progressbar" className="mt-2 flex items-center gap-2.5">
              <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-[#2e1e17]">
                <div
                  data-testid="solver-fire-progress-fill"
                  className="h-full rounded-full bg-gradient-to-r from-[#f59e0b] via-[#f97316] to-[#ef4444] transition-[width] duration-500 ease-out"
                  style={{ width: `${fireProgressPct}%` }}
                />
                <span
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 left-[30%] w-px bg-[#1b1411]/70"
                />
                <span
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 left-[50%] w-px bg-[#1b1411]/70"
                />
              </div>
              <span className="shrink-0 text-[10.5px] font-bold text-[#fb923c] tabular-nums">
                {consecutiveCorrect >= 10
                  ? "Lift Off!"
                  : consecutiveCorrect < 3
                    ? "3 Fire"
                    : consecutiveCorrect < 5
                      ? "5 Kiss"
                      : "10 Rocket"}
              </span>
            </div>
          )}
        </div>

        <div className="flex-1 px-4 pt-3.5">
          {/* Meta Action Row: Q 1 / N  |  Dashed Timer  |  Share + Bookmark */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs text-zinc-400 tabular-nums">
              <span>
                Q {activeQuestionIndex + 1} / {filteredQuestions.length}
              </span>
              <span aria-hidden="true">&bull;</span>
              <Video className="size-3.5 text-zinc-400" />
            </div>

            <span
              data-testid="solver-timer-pill"
              className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#2b446e] bg-[#141d2e] px-3 py-1 text-xs font-semibold text-[#60a5fa] tabular-nums"
            >
              <Clock className="size-3.5" />
              <span>{timerSecText}</span>
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Share question"
                onClick={() => {
                  if (typeof navigator !== "undefined" && navigator.clipboard) {
                    navigator.clipboard
                      .writeText(formatQuestionStem(activeQuestion.question_latex))
                      .catch(() => {});
                  }
                  setCopiedShare(true);
                }}
                className="inline-flex size-8 items-center justify-center rounded-full border border-[#2d323c] bg-[#181b21] text-zinc-200 transition-colors hover:border-[#434a59]"
              >
                {copiedShare ? (
                  <Check className="size-3.5 text-[#4ade80]" />
                ) : (
                  <Share2 className="size-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleDoubtQueue(activeQuestion)}
                disabled={doubtBusyId === activeQuestion.id}
                aria-label={isInDoubtQueue ? "Remove from Doubt Queue" : "Add to Doubt Queue"}
                title={isInDoubtQueue ? "In Doubt Queue (click to remove)" : "Add to Doubt Queue"}
                data-testid="solver-doubt-queue-btn"
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition-colors",
                  isInDoubtQueue
                    ? "border-[#a855f7]/60 bg-[#2a1b3d] text-[#d8b4fe]"
                    : "border-[#2d323c] bg-[#181b21] text-zinc-200 hover:border-[#434a59]"
                )}
              >
                <HelpCircle className="size-3.5" />
                <span>{isInDoubtQueue ? "In Doubt Queue" : "Doubt Queue"}</span>
              </button>

              <button
                type="button"
                onClick={() => toggleQuestionBookmark(activeQuestion.id)}
                aria-label="Toggle bookmark"
                className={cn(
                  "inline-flex size-8 items-center justify-center rounded-full border transition-colors",
                  isBookmarked
                    ? "border-[#eab308] bg-[#38280d] text-[#facc15]"
                    : "border-[#2d323c] bg-[#181b21] text-zinc-200 hover:border-[#434a59]"
                )}
              >
                <Bookmark className={cn("size-3.5", isBookmarked && "fill-current")} />
              </button>
            </div>
          </div>

          {/* Question Area with Corner Reaction Mascot (70% outside / 30% inside, no card/glow) */}
          <div className="relative mt-3">
            {answerReaction && (
              <div
                key={answerReaction.id}
                data-testid="answer-reaction-peek"
                data-reaction={answerReaction.kind}
                aria-hidden="true"
                className="answer-corner-peek pointer-events-none absolute -top-6 -right-4 z-30 w-[164px] select-none sm:w-[196px]"
              >
                <SyncedReactionImage
                  kind={answerReaction.kind === "correct" ? "correct" : "wrong"}
                  src={
                    answerReaction.kind === "correct"
                      ? "/animations/exie-correct-answer.webp"
                      : "/animations/sadie-wrong-answer.webp"
                  }
                  alt={
                    answerReaction.kind === "correct"
                      ? "Exie correct answer reaction"
                      : "Sadie wrong answer reaction"
                  }
                  width={512}
                  height={512}
                  restartAudio
                  onSyncedStart={() => scheduleCornerDismiss(answerReaction.id)}
                  className="aspect-square h-auto w-full object-contain"
                />
              </div>
            )}

            {/* Shift Line + Optional Gear Metadata */}
            <p className="text-xs font-medium text-zinc-400">
              {examLabel} {activeQuestion.year} ({activeQuestion.shift})
            </p>

            {showDetailsStrip && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                <span className="rounded-md border border-[#2d323c] bg-[#1c1f24] px-2 py-0.5 text-zinc-200">
                  {activeQuestion.question_type}
                </span>
                <span className="rounded-md border border-[#2d323c] bg-[#1c1f24] px-2 py-0.5 text-[#60a5fa]">
                  {activeQuestion.topic}
                </span>
                {timedMode && (
                  <span className="rounded-md border border-[#2d323c] bg-[#1c1f24] px-2 py-0.5 text-zinc-300 tabular-nums">
                    Sprint {Math.floor(elapsedSeconds / 60)}m {elapsedSeconds % 60}s
                  </span>
                )}
              </div>
            )}

            {/* Question Stem Directly on Background (Clean Serif Math Look) */}
            <div className="mt-4">
              <p className="font-serif text-[17px] leading-[1.65] whitespace-pre-line text-zinc-100">
                {formatQuestionStem(activeQuestion.question_latex)}
              </p>
              <AiHintPanel questionId={activeQuestion.id} />
            </div>
          </div>

          {/* Show Correct Answer Toggle Pill (Img 2 when wrong) */}
          {isAttemptWrong && (
            <button
              type="button"
              data-testid="show-correct-answer-btn"
              onClick={() => setRevealCorrectAnswer((prev) => !prev)}
              className="mt-5 w-full rounded-full border border-[#2a4a7f] bg-[#162540] py-2 text-center text-xs font-semibold text-[#60a5fa] transition-colors hover:border-[#3b82f6]"
            >
              {revealCorrectAnswer
                ? activeQuestion.question_type.toUpperCase() === "NUMERICAL"
                  ? `Correct Answer: ${activeQuestion.correct_option}`
                  : `Correct Answer: Option ${activeQuestion.correct_option} (tap to hide)`
                : "Show correct answer"}
            </button>
          )}

          {/* Options or Numerical Field */}
          {optionEntries.length > 0 ? (
            <div className="mt-6 space-y-3.5">
              {optionEntries.map(([key, label]) => {
                const keyNorm = key.trim().toUpperCase();
                const isSelected = effectiveSelected.toUpperCase() === keyNorm;
                const isRightOption =
                  activeQuestion.correct_option.trim().toUpperCase() === keyNorm;

                const showAsWrong = isAttemptWrong && isSelected && !isRightOption;
                const showAsCorrect =
                  (isAttemptCorrect && isSelected && isRightOption) ||
                  (isAttemptWrong && revealCorrectAnswer && isRightOption);
                const showAsDraftSelected = !isChecked && isSelected;

                return (
                  <button
                    key={key}
                    type="button"
                    data-testid={`solver-option-${keyNorm}`}
                    disabled={isChecked}
                    onClick={() => setDraftAnswer(keyNorm)}
                    className={cn(
                      "relative flex w-full items-center gap-3.5 rounded-xl border px-4 py-4 text-left transition-colors",
                      showAsWrong
                        ? "border-[#b91c1c] bg-[#16181e]"
                        : showAsCorrect
                          ? "border-[#16a34a] bg-[#122219]"
                          : showAsDraftSelected
                            ? "border-[#3b82f6] bg-[#162238]"
                            : "border-[#282d36] bg-[#15181e] hover:border-[#3f4654]"
                    )}
                  >
                    {showAsWrong && (
                      <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1.5 bg-[#13161b] px-1.5 text-[11px] font-semibold text-[#f87171]">
                        <span>Your answer</span>
                        <span className="flex size-4 items-center justify-center rounded-full bg-[#dc2626] text-white">
                          <X className="size-2.5 stroke-[3]" />
                        </span>
                      </span>
                    )}

                    {showAsCorrect && (
                      <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1.5 bg-[#13161b] px-1.5 text-[11px] font-semibold text-[#4ade80]">
                        <span>{isAttemptCorrect ? "Your answer" : "Correct answer"}</span>
                        <span className="flex size-4 items-center justify-center rounded-full bg-[#16a34a] text-white">
                          <Check className="size-2.5 stroke-[3]" />
                        </span>
                      </span>
                    )}

                    <span
                      className={cn(
                        "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
                        showAsWrong
                          ? "bg-[#dc2626]"
                          : showAsCorrect
                            ? "bg-[#16a34a]"
                            : showAsDraftSelected
                              ? "bg-[#2563eb]"
                              : "bg-[#4b515d]"
                      )}
                    >
                      {keyNorm}
                    </span>

                    <span className="flex-1 font-serif text-[16px] leading-snug text-zinc-100">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              className={cn(
                "relative mt-6 rounded-xl border p-4",
                isAttemptWrong
                  ? "border-[#b91c1c] bg-[#16181e]"
                  : isAttemptCorrect
                    ? "border-[#16a34a] bg-[#122219]"
                    : "border-[#282d36] bg-[#15181e]"
              )}
            >
              {isAttemptWrong && (
                <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1.5 bg-[#13161b] px-1.5 text-[11px] font-semibold text-[#f87171]">
                  <span>Your answer</span>
                  <span className="flex size-4 items-center justify-center rounded-full bg-[#dc2626] text-white">
                    <X className="size-2.5 stroke-[3]" />
                  </span>
                </span>
              )}
              {isAttemptCorrect && (
                <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1.5 bg-[#13161b] px-1.5 text-[11px] font-semibold text-[#4ade80]">
                  <span>Your answer</span>
                  <span className="flex size-4 items-center justify-center rounded-full bg-[#16a34a] text-white">
                    <Check className="size-2.5 stroke-[3]" />
                  </span>
                </span>
              )}
              <label className="block text-xs font-semibold text-zinc-300">Numerical Answer</label>
              <input
                type="text"
                disabled={isChecked}
                value={effectiveSelected}
                onChange={(e) => setDraftAnswer(e.target.value)}
                placeholder="Type your numerical answer..."
                className="mt-2 h-11 w-full rounded-lg border border-[#323846] bg-[#13161b] px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#60a5fa] focus:outline-none disabled:opacity-90"
              />
            </div>
          )}
        </div>

        {/* Sticky Bottom Bar: Previous | Check Answer / Try Again / Correct | Next */}
        <div className="fixed right-0 bottom-0 left-0 z-20 flex justify-center">
          <div className="grid w-full max-w-[460px] grid-cols-3 items-center gap-3 border-t border-[#22262f] bg-[#13161b] px-4 py-3">
            <button
              type="button"
              disabled={activeQuestionIndex === 0}
              onClick={() => openQuestionAt(activeQuestionIndex - 1)}
              className="flex h-10 items-center justify-center rounded-full border border-[#2d323c] bg-[#181b21] text-xs font-semibold text-zinc-200 transition-colors hover:border-[#434a59] disabled:opacity-40"
            >
              Previous
            </button>

            {isAttemptWrong ? (
              <button
                key="try-again-btn"
                type="button"
                data-testid="try-again-btn"
                onClick={handleTryAgain}
                className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-white text-xs font-bold text-[#101216] transition-colors hover:bg-zinc-200"
              >
                <RotateCcw className="size-3.5" />
                <span>Try Again</span>
              </button>
            ) : isAttemptCorrect ? (
              timedMode ? (
                <button
                  key="finish-sprint-btn"
                  type="button"
                  onClick={finishTimedMode}
                  className="flex h-10 items-center justify-center rounded-full border border-[#16a34a] bg-[#15803d] text-xs font-bold text-white"
                >
                  Finish ({timedScore.correct}/{timedScore.attempted})
                </button>
              ) : (
                <button
                  key="correct-done-btn"
                  type="button"
                  disabled
                  className="flex h-10 items-center justify-center gap-1 rounded-full border border-[#16a34a] bg-[#12291c] text-xs font-bold text-[#4ade80]"
                >
                  <Check className="size-3.5" />
                  <span>Correct · +{COINS_PER_CORRECT_ANSWER}</span>
                </button>
              )
            ) : (
              <button
                key="check-answer-btn"
                type="button"
                data-testid="check-answer-btn"
                disabled={!effectiveSelected}
                onClick={() => handleCheckAnswer(activeQuestion, effectiveSelected)}
                className={cn(
                  "flex h-10 items-center justify-center rounded-full border text-xs font-semibold transition-colors",
                  effectiveSelected
                    ? "border-[#3b82f6] bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                    : "border-[#2a3446] bg-[#1c2330] text-zinc-400 opacity-75"
                )}
              >
                Check Answer
              </button>
            )}

            <button
              key="next-question-btn"
              type="button"
              disabled={activeQuestionIndex >= filteredQuestions.length - 1}
              onClick={() => openQuestionAt(activeQuestionIndex + 1)}
              className="flex h-10 items-center justify-center rounded-full border border-[#2d323c] bg-[#181b21] text-xs font-semibold text-zinc-100 transition-colors hover:border-[#434a59] disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>

        {/* Card-Free Blurred Daily Streak Celebration Overlay (Hepi-Streak Animation + Audio) */}
        {streakCelebration && (
          <div
            data-testid="streak-celebration-modal"
            role="dialog"
            aria-label="Daily streak increased"
            onClick={closeStreakAndAdvance}
            className="fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-[#121214]/65 px-4 text-center backdrop-blur-md"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex cursor-default flex-col items-center"
            >
              <SyncedReactionImage
                kind="streak"
                src="/animations/hepi-streak.webp"
                alt="Hepi streak mascot"
                width={480}
                height={480}
                restartAudio
                className="-mt-6 -mb-4 aspect-square h-auto w-[min(86vw,340px)] object-contain select-none"
              />
              <p className="text-xl font-bold tracking-tight text-white">
                {streakCelebration.streakDays}-Day Streak!
              </p>
              <p className="mt-1 text-sm text-zinc-200">
                Daily goal ({streakCelebration.solvedToday}/{streakCelebration.dailyGoal} Qs)
                &middot; +{COINS_PER_CORRECT_ANSWER} Coins
              </p>
              <button
                type="button"
                onClick={closeStreakAndAdvance}
                className="mt-5 rounded-full bg-[#2563eb] px-7 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1d4ed8]"
              >
                Keep Going
              </button>
            </div>
          </div>
        )}

        {/* Card-Free, Glow-Free Center-Expand-to-Fullscreen Combo Celebration (3 = Angie On Fire, 5 = Sadie Blown Kiss, 10 = Hepi Lift Off) */}
        {comboMilestone && (
          <div
            key={comboMilestone.id}
            data-testid="combo-milestone-overlay"
            data-combo={comboMilestone.kind}
            onClick={() => {
              if (comboTimerRef.current !== null) {
                window.clearTimeout(comboTimerRef.current);
                comboTimerRef.current = null;
              }
              setComboMilestone(null);
            }}
            className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center overflow-hidden bg-[#121214]/45 backdrop-blur-sm"
          >
            <div className="combo-fullscreen-burst pointer-events-none flex flex-col items-center justify-center px-4 text-center select-none">
              <SyncedReactionImage
                kind={
                  comboMilestone.kind === "angie-on-fire"
                    ? "angieFire"
                    : comboMilestone.kind === "sadie-blown-kiss"
                      ? "sadieKiss"
                      : "hepiLiftOff"
                }
                src={
                  comboMilestone.kind === "angie-on-fire"
                    ? "/animations/angie-on-fire.webp"
                    : comboMilestone.kind === "sadie-blown-kiss"
                      ? "/animations/sadie-blown-kiss.webp"
                      : "/animations/hepi-lift-off.webp"
                }
                alt={
                  comboMilestone.kind === "angie-on-fire"
                    ? "3-in-a-row fire streak"
                    : comboMilestone.kind === "sadie-blown-kiss"
                      ? "5-in-a-row blown kiss streak"
                      : "10-in-a-row lift off streak"
                }
                width={512}
                height={512}
                restartAudio
                onSyncedStart={() => scheduleComboDismiss(comboMilestone.id)}
                className="aspect-square max-h-[76vh] w-[min(92vw,520px)] object-contain"
              />
              {comboMilestone.kind === "hepi-lift-off" && (
                <p
                  data-testid="rocking-milestone-text"
                  className="mt-1 text-center text-3xl font-black tracking-wide text-white uppercase sm:text-4xl"
                >
                  YOU&apos;RE ROCKING!
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="chapter-questions-view" className="flex min-h-screen flex-col pb-20">
      {/* Top Sticky Bar + 2-Tab Navigation */}
      <div className="sticky top-0 z-20 border-b border-[#242830] bg-[#13161b]">
        <div className="flex items-center gap-3 px-4 pt-3 pb-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to chapter overview"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[#2d323c] bg-[#1a1d23] text-zinc-100 transition-colors hover:border-[#434a59]"
          >
            <ArrowLeft className="size-4" />
          </button>
          <h1 className="truncate text-[16px] font-bold tracking-tight text-white">
            {chapterName}
          </h1>
        </div>

        <div className="grid grid-cols-2 px-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab("all-pyqs");
              setBottomView("questions");
            }}
            className={cn(
              "relative flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors",
              activeTab === "all-pyqs" ? "text-[#60a5fa]" : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            <History className="size-4" />
            <span>All PYQs</span>
            {activeTab === "all-pyqs" && (
              <span className="absolute right-4 bottom-0 left-4 h-0.5 bg-[#60a5fa]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("topic-wise")}
            className={cn(
              "relative flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition-colors",
              activeTab === "topic-wise" ? "text-[#60a5fa]" : "text-zinc-400 hover:text-zinc-200"
            )}
          >
            <ListOrdered className="size-4" />
            <span>Topic-Wise PYQs</span>
            {activeTab === "topic-wise" && (
              <span className="absolute right-4 bottom-0 left-4 h-0.5 bg-[#60a5fa]" />
            )}
          </button>
        </div>
      </div>

      {/* Topic-Wise PYQs Tab (Image 5) */}
      {activeTab === "topic-wise" && (
        <div data-testid="topic-wise-panel" className="space-y-3 px-4 pt-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: "all", label: "As per syllabus" },
                { id: "must-do", label: "Must Do" },
                { id: "mcq", label: "MCQ Heavy" },
                { id: "numerical", label: "Numerical" },
              ] as { id: TopicFilterPill; label: string }[]
            ).map((pill) => {
              const selected = topicPill === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTopicPill(pill.id)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                    selected
                      ? "border-[#3b82f6] bg-[#162238] text-[#60a5fa]"
                      : "border-[#2d323c] bg-[#1c1f24] text-zinc-300 hover:border-[#434a59]"
                  )}
                >
                  <span>{pill.label}</span>
                  {selected && <Check className="size-3.5" />}
                </button>
              );
            })}
          </div>

          {loadingQuestions ? (
            <div className="rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-4 text-xs text-zinc-400">
              Loading topics from Supabase...
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTopics.map((item) => (
                <button
                  key={item.topic}
                  type="button"
                  onClick={() => {
                    setSelectedTopic(item.topic);
                    setActiveTab("all-pyqs");
                    setBottomView("questions");
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#2a2f38] bg-[#1c1f24] px-4 py-3.5 text-left transition-colors hover:border-[#434a59]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[14px] font-semibold text-white">{item.topic}</p>
                    <p className="mt-1 text-xs text-zinc-400 tabular-nums">
                      {item.count} {item.count === 1 ? "Question" : "Questions"}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    {item.mustDo && (
                      <span className="rounded-full border border-[#dc2626] px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-[#f87171]">
                        MUST DO
                      </span>
                    )}
                    <ChevronRight className="size-4 text-zinc-400" />
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* All PYQs Tab (Image 4) */}
      {activeTab === "all-pyqs" && (
        <div data-testid="all-pyqs-panel" className="space-y-3.5 px-4 pt-3.5">
          {/* 2 Quick Mode Cards: Practice Chapter -> | Take Chapter Test -> */}
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={filteredQuestions.length === 0}
              onClick={() => {
                setTimedMode(false);
                openQuestionAt(0);
              }}
              className="flex flex-col justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#434a59] disabled:opacity-50"
            >
              <p className="inline-flex items-center gap-1 text-[13px] font-bold text-white">
                <span>Practice Chapter</span>
                <ArrowRight className="size-3.5" />
              </p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] text-zinc-400">Solve Qs &amp; view...</span>
                <span className="flex size-7 items-center justify-center rounded-md border border-[#16a34a] bg-[#12291c] text-[#4ade80]">
                  <ListOrdered className="size-3.5" />
                </span>
              </div>
            </button>

            <button
              type="button"
              disabled={filteredQuestions.length === 0}
              onClick={() => {
                setTimedMode(true);
                setTimedScore({ attempted: 0, correct: 0 });
                setElapsedSeconds(0);
                openQuestionAt(0);
              }}
              className="flex flex-col justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-3 text-left transition-colors hover:border-[#434a59] disabled:opacity-50"
            >
              <p className="inline-flex items-center gap-1 text-[13px] font-bold text-white">
                <span>Take Chapter Test</span>
                <ArrowRight className="size-3.5" />
              </p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] text-zinc-400">Attempt as a tim...</span>
                <span className="flex size-7 items-center justify-center rounded-md border border-[#dc2626] bg-[#2e1417] text-[#f87171]">
                  <Clock className="size-3.5" />
                </span>
              </div>
            </button>
          </div>

          {/* Filter Strip (matching Image 4) */}
          <div className="flex [scrollbar-width:none] items-center gap-2 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full border border-[#2d323c] bg-[#1c1f24] text-zinc-300">
              <SlidersHorizontal className="size-3.5" />
            </span>

            <button
              type="button"
              onClick={() => setHideAttempted((prev) => !prev)}
              className="inline-flex shrink-0 items-center gap-2 rounded-full border border-[#2d323c] bg-[#1c1f24] px-3 py-1 text-xs font-medium text-zinc-200"
            >
              <span>Hide Attempted</span>
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-4 w-7 items-center rounded-full p-0.5 transition-colors",
                  hideAttempted ? "bg-[#2563eb]" : "bg-[#343a46]"
                )}
              >
                <span
                  className={cn(
                    "size-3 rounded-full bg-white transition-transform",
                    hideAttempted ? "translate-x-3" : "translate-x-0"
                  )}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={() => setBucketFilter((prev) => (prev === "mcq" ? "all" : "mcq"))}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                bucketFilter === "mcq"
                  ? "border-[#ea580c] bg-[#2b180e] text-[#fb923c]"
                  : "border-[#2d323c] bg-[#1c1f24] text-zinc-300"
              )}
            >
              MCQ
            </button>

            <button
              type="button"
              onClick={() =>
                setBucketFilter((prev) => (prev === "numerical" ? "all" : "numerical"))
              }
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                bucketFilter === "numerical"
                  ? "border-[#ea580c] bg-[#2b180e] text-[#fb923c]"
                  : "border-[#2d323c] bg-[#1c1f24] text-zinc-300"
              )}
            >
              Numerical
            </button>

            {(["2025", "2024", "2023"] as const).map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setYearFilter((prev) => (prev === yr ? "all" : yr))}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  yearFilter === yr
                    ? "border-[#3b82f6] bg-[#162238] text-[#60a5fa]"
                    : "border-[#2d323c] bg-[#1c1f24] text-zinc-300"
                )}
              >
                {yr}
              </button>
            ))}

            {selectedTopic && (
              <button
                type="button"
                onClick={() => setSelectedTopic(null)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3b82f6] bg-[#162238] px-3 py-1 text-xs font-semibold text-[#60a5fa]"
              >
                <span>{selectedTopic}</span>
                <X className="size-3" />
              </button>
            )}
          </div>

          {bottomView === "history" ? (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold text-white">Chapter Sprint History</h2>
                <button
                  type="button"
                  onClick={() => setBottomView("questions")}
                  className="text-xs font-semibold text-[#60a5fa]"
                >
                  View All Qs
                </button>
              </div>
              {chapterHistory.length === 0 ? (
                <div className="rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-4 text-xs text-zinc-400">
                  No timed sprints recorded yet. Tap &ldquo;Take Chapter Test&rdquo; above to start
                  one.
                </div>
              ) : (
                chapterHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl border border-[#2a2f38] bg-[#1c1f24] px-4 py-3 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-white">
                        Score: {item.correctCount}/{item.attemptedCount}
                      </p>
                      <p className="text-zinc-400">
                        {new Date(item.completedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="font-semibold text-[#60a5fa] tabular-nums">
                      {item.attemptedCount} solved
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              {/* Count + Sort Row */}
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs font-semibold text-white tabular-nums">
                  {bottomView === "bookmarks"
                    ? `Bookmarked (${filteredQuestions.length})`
                    : bottomView === "mistakes"
                      ? `My Mistakes (${filteredQuestions.length})`
                      : `All Questions (${filteredQuestions.length}/${questions.length})`}
                </span>

                <button
                  type="button"
                  onClick={() => setSortNewestFirst((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#60a5fa]"
                >
                  <ArrowDownUp className="size-3.5" />
                  <span>
                    {sortNewestFirst ? "Year-wise (New to Old)" : "Year-wise (Old to New)"}
                  </span>
                </button>
              </div>

              {/* Questions Feed (Image 4) */}
              {loadingQuestions ? (
                <div className="rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-4 text-xs text-zinc-400">
                  Loading questions from Supabase...
                </div>
              ) : filteredQuestions.length === 0 ? (
                <div className="rounded-xl border border-[#2a2f38] bg-[#1c1f24] p-4 text-xs text-zinc-400">
                  No questions match the current filters.
                </div>
              ) : (
                <div className="divide-y divide-[#22262f]">
                  {filteredQuestions.map((q, idx) => {
                    const attempt = progress.attempts[q.id];
                    const isBookmarked = Boolean(progress.bookmarks[q.id]);
                    const isInDoubtQueue = Boolean(doubtQuestionIds[q.id]);
                    const serial = String(idx + 1).padStart(2, "0");

                    return (
                      <div key={q.id} className="flex items-start gap-3 py-3.5">
                        <div className="flex w-6 shrink-0 flex-col items-center gap-1 pt-0.5 text-center">
                          <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                            {serial}
                          </span>
                          {attempt && (
                            <span
                              className={cn(
                                "text-[11px] font-bold",
                                attempt.isCorrect ? "text-[#22c55e]" : "text-[#ef4444]"
                              )}
                            >
                              {attempt.isCorrect ? "✓" : "✕"}
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => openQuestionAt(idx)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="line-clamp-3 text-[13px] leading-relaxed text-zinc-200">
                            {formatQuestionStem(q.question_latex)}
                          </p>
                          <p className="mt-1.5 text-[11px] text-zinc-500">
                            {examLabel} {q.year} ({q.shift}) &middot; {q.question_type}
                          </p>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleToggleDoubtQueue(q)}
                            disabled={doubtBusyId === q.id}
                            aria-label={isInDoubtQueue ? "Remove from Doubt Queue" : "Add to Doubt Queue"}
                            title={isInDoubtQueue ? "In Doubt Queue" : "Add to Doubt Queue"}
                            className={cn(
                              "p-1 transition-colors",
                              isInDoubtQueue
                                ? "text-[#c084fc] hover:text-[#d8b4fe]"
                                : "text-zinc-500 hover:text-zinc-200"
                            )}
                          >
                            <HelpCircle className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleQuestionBookmark(q.id)}
                            aria-label="Bookmark question"
                            className={cn(
                              "p-1 text-zinc-500 transition-colors hover:text-zinc-200",
                              isBookmarked && "text-[#facc15]"
                            )}
                          >
                            <Bookmark className={cn("size-4", isBookmarked && "fill-current")} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Bottom Sticky Action Bar (Image 4 & 5) */}
      <div className="fixed right-0 bottom-0 left-0 z-20 flex justify-center">
        <div className="grid w-full max-w-[460px] grid-cols-4 border-t border-[#242830] bg-[#13161b] py-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab("all-pyqs");
              setBottomView("history");
            }}
            className={cn(
              "flex flex-col items-center gap-1 text-[11px] font-medium",
              bottomView === "history" ? "text-[#60a5fa]" : "text-zinc-400"
            )}
          >
            <ClipboardList className="size-4" />
            <span>Test History</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (onGoAnalysis) {
                onGoAnalysis();
              } else {
                setBottomView("questions");
              }
            }}
            className="flex flex-col items-center gap-1 text-[11px] font-medium text-zinc-400 hover:text-white"
          >
            <BarChart3 className="size-4" />
            <span>Analysis</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("all-pyqs");
              setBottomView((prev) => (prev === "bookmarks" ? "questions" : "bookmarks"));
            }}
            className={cn(
              "flex flex-col items-center gap-1 text-[11px] font-medium",
              bottomView === "bookmarks" ? "text-[#60a5fa]" : "text-zinc-400"
            )}
          >
            <Bookmark className="size-4" />
            <span>Bookmarks</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("all-pyqs");
              setBottomView((prev) => (prev === "mistakes" ? "questions" : "mistakes"));
            }}
            className={cn(
              "flex flex-col items-center gap-1 text-[11px] font-medium",
              bottomView === "mistakes" ? "text-[#60a5fa]" : "text-zinc-400"
            )}
          >
            <AlertTriangle className="size-4" />
            <span>My Mistakes</span>
          </button>
        </div>
      </div>
    </div>
  );
}
