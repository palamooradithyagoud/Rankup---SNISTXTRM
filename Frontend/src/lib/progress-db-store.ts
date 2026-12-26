import type { QuestionProgressStoreState, ServerProgressPayload } from "@/types/questions";

export const COINS_PER_CORRECT_ANSWER = 5;
export const DEFAULT_DAILY_GOAL = 30;

export interface DailyGoalStateSnapshot {
  firstLoginDate: string;
  lastActiveDate: string | null;
  currentDate: string;
  solvedToday: number;
  dailyGoal: number;
  streakDays?: number;
  history?: Record<string, number>;
}

const EMPTY_QUESTION_PROGRESS: QuestionProgressStoreState = {
  coins: 0,
  attempts: {},
  bookmarks: {},
  lastOpenedChapter: null,
  testHistory: [],
};

function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildBaselinePayload(todayKey: string = getTodayDateKey()): ServerProgressPayload {
  return {
    user_id: "",
    coins: 0,
    streak_days: 0,
    last_streak_date: null,
    first_login_date: todayKey,
    last_active_date: null,
    current_date: todayKey,
    solved_today: 0,
    daily_goal: DEFAULT_DAILY_GOAL,
    daily_history: {},
    last_opened_chapter: null,
    attempts: {},
    bookmarks: {},
    test_history: [],
  };
}

let serverProgress: ServerProgressPayload | null = null;
let cachedQuestionProgress: QuestionProgressStoreState = EMPTY_QUESTION_PROGRESS;
let cachedDailyGoalState: DailyGoalStateSnapshot | null = null;
let hasHydrated = false;
let lastHydratedDateKey: string | null = null;
let inflightFetch: Promise<ServerProgressPayload | null> | null = null;
let mutationEpoch = 0;
let consecutiveCorrectCount = 0;

export type ComboMilestoneKind = "angie-on-fire" | "sadie-blown-kiss" | "hepi-lift-off";

const storeListeners = new Set<() => void>();

function syncDerivedCaches(payload: ServerProgressPayload | null): void {
  serverProgress = payload;
  if (!payload) {
    cachedQuestionProgress = EMPTY_QUESTION_PROGRESS;
    cachedDailyGoalState = null;
    return;
  }

  cachedQuestionProgress = {
    coins: Number.isFinite(payload.coins) ? payload.coins : 0,
    attempts: payload.attempts ?? {},
    bookmarks: payload.bookmarks ?? {},
    lastOpenedChapter: payload.last_opened_chapter ?? null,
    testHistory: Array.isArray(payload.test_history) ? payload.test_history : [],
  };

  cachedDailyGoalState = {
    firstLoginDate: payload.first_login_date || payload.current_date || getTodayDateKey(),
    lastActiveDate: payload.last_active_date ?? null,
    currentDate: payload.current_date || getTodayDateKey(),
    solvedToday: Math.max(0, payload.solved_today || 0),
    dailyGoal: Math.max(5, payload.daily_goal || DEFAULT_DAILY_GOAL),
    streakDays: Math.max(0, payload.streak_days || 0),
    history: payload.daily_history ?? {},
  };
}

function notifyStoreListeners(): void {
  for (const listener of storeListeners) {
    listener();
  }
}

export function subscribeProgressStore(callback: () => void): () => void {
  storeListeners.add(callback);
  return () => {
    storeListeners.delete(callback);
  };
}

export function getQuestionProgressMemorySnapshot(): QuestionProgressStoreState {
  return cachedQuestionProgress;
}

export function getServerEmptyQuestionProgress(): QuestionProgressStoreState {
  return EMPTY_QUESTION_PROGRESS;
}

export function getDailyGoalMemorySnapshot(): DailyGoalStateSnapshot | null {
  return cachedDailyGoalState;
}

export function getConsecutiveCorrectMemorySnapshot(): number {
  return consecutiveCorrectCount;
}

export function getServerConsecutiveCorrectSnapshot(): number {
  return 0;
}

export function resetProgressMemory(): void {
  mutationEpoch += 1;
  consecutiveCorrectCount = 0;
  hasHydrated = false;
  lastHydratedDateKey = null;
  inflightFetch = null;
  syncDerivedCaches(null);
  notifyStoreListeners();
}

export function applyServerProgressPayload(payload: ServerProgressPayload): void {
  hasHydrated = true;
  lastHydratedDateKey = payload.current_date || getTodayDateKey();
  syncDerivedCaches(payload);
  notifyStoreListeners();
}

export async function fetchProgressFromDb(
  todayKey: string = getTodayDateKey(),
  force = false
): Promise<ServerProgressPayload | null> {
  if (typeof window === "undefined") {
    return null;
  }
  if (!force && hasHydrated && lastHydratedDateKey === todayKey && serverProgress) {
    return serverProgress;
  }
  if (!force && inflightFetch && lastHydratedDateKey === todayKey) {
    return inflightFetch;
  }

  lastHydratedDateKey = todayKey;
  const startEpoch = mutationEpoch;

  let task: Promise<ServerProgressPayload | null> | null = null;
  task = (async () => {
    try {
      const response = await fetch(`/api/progress?today_key=${encodeURIComponent(todayKey)}`, {
        method: "GET",
        cache: "no-store",
      });
      if (!response.ok) {
        return null;
      }
      const data = (await response.json()) as ServerProgressPayload;
      if (mutationEpoch === startEpoch) {
        applyServerProgressPayload(data);
      }
      return data;
    } catch {
      return null;
    } finally {
      if (inflightFetch === task) {
        inflightFetch = null;
      }
    }
  })();

  inflightFetch = task;
  return task;
}

export interface SubmitAttemptResult {
  isCorrect: boolean;
  coinsAwarded: number;
  streakIncreased: boolean;
  streakDays: number;
  solvedToday: number;
  dailyGoal: number;
  consecutiveCorrect: number;
  comboMilestone: ComboMilestoneKind | null;
}

export async function submitAttemptToDb(params: {
  questionId: string;
  subject: string;
  chapter: string;
  selectedAnswer: string;
  isCorrect: boolean;
  todayKey?: string;
}): Promise<SubmitAttemptResult> {
  const todayKey = params.todayKey || getTodayDateKey();
  mutationEpoch += 1;

  const current = serverProgress ?? buildBaselinePayload(todayKey);
  const existingAttempt = current.attempts[params.questionId];
  const wasAlreadyCorrect = Boolean(existingAttempt?.isCorrect);

  let comboMilestone: ComboMilestoneKind | null = null;
  if (!params.isCorrect) {
    consecutiveCorrectCount = 0;
  } else if (!wasAlreadyCorrect) {
    consecutiveCorrectCount = consecutiveCorrectCount >= 10 ? 1 : consecutiveCorrectCount + 1;
    if (consecutiveCorrectCount === 3) {
      comboMilestone = "angie-on-fire";
    } else if (consecutiveCorrectCount === 5) {
      comboMilestone = "sadie-blown-kiss";
    } else if (consecutiveCorrectCount === 10) {
      comboMilestone = "hepi-lift-off";
    }
  }
  const firstSolveToday = current.last_streak_date !== todayKey;
  const nextStreakDays =
    params.isCorrect && !wasAlreadyCorrect && firstSolveToday
      ? (current.streak_days || 0) + 1
      : current.streak_days || 0;
  const nextSolvedToday =
    params.isCorrect && !wasAlreadyCorrect
      ? (current.current_date === todayKey ? current.solved_today : 0) + 1
      : current.current_date === todayKey
        ? current.solved_today
        : 0;
  const nextCoins =
    params.isCorrect && !wasAlreadyCorrect
      ? (current.coins || 0) + COINS_PER_CORRECT_ANSWER
      : current.coins || 0;

  const optimistic: ServerProgressPayload = {
    ...current,
    coins: nextCoins,
    streak_days: nextStreakDays,
    last_streak_date: params.isCorrect && !wasAlreadyCorrect ? todayKey : current.last_streak_date,
    last_active_date: params.isCorrect && !wasAlreadyCorrect ? todayKey : current.last_active_date,
    current_date: todayKey,
    solved_today: nextSolvedToday,
    daily_history:
      params.isCorrect && !wasAlreadyCorrect
        ? { ...current.daily_history, [todayKey]: nextSolvedToday }
        : current.daily_history,
    last_opened_chapter: { subject: params.subject, chapter: params.chapter },
    attempts: {
      ...current.attempts,
      [params.questionId]: {
        questionId: params.questionId,
        subject: params.subject,
        chapter: params.chapter,
        selectedAnswer: params.selectedAnswer,
        isCorrect: params.isCorrect,
        updatedAt: new Date().toISOString(),
      },
    },
  };
  applyServerProgressPayload(optimistic);

  const fallbackResult: SubmitAttemptResult = {
    isCorrect: params.isCorrect,
    coinsAwarded: params.isCorrect && !wasAlreadyCorrect ? COINS_PER_CORRECT_ANSWER : 0,
    streakIncreased: params.isCorrect && !wasAlreadyCorrect && firstSolveToday,
    streakDays: nextStreakDays,
    solvedToday: nextSolvedToday,
    dailyGoal: optimistic.daily_goal,
    consecutiveCorrect: consecutiveCorrectCount,
    comboMilestone,
  };

  try {
    const response = await fetch("/api/progress/attempt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question_id: params.questionId,
        selected_answer: params.selectedAnswer,
        today_key: todayKey,
      }),
    });
    if (!response.ok) {
      return fallbackResult;
    }
    const payload = (await response.json()) as {
      is_correct?: boolean;
      coins_awarded?: number;
      streak_increased?: boolean;
      progress?: ServerProgressPayload;
    };
    if (payload.progress) {
      applyServerProgressPayload(payload.progress);
      return {
        isCorrect: Boolean(payload.is_correct),
        coinsAwarded: Number(payload.coins_awarded ?? 0),
        streakIncreased: Boolean(payload.streak_increased),
        streakDays: payload.progress.streak_days,
        solvedToday: payload.progress.solved_today,
        dailyGoal: payload.progress.daily_goal,
        consecutiveCorrect: consecutiveCorrectCount,
        comboMilestone,
      };
    }
    return fallbackResult;
  } catch {
    return fallbackResult;
  }
}

export async function toggleBookmarkInDb(
  questionId: string,
  todayKey: string = getTodayDateKey()
): Promise<void> {
  mutationEpoch += 1;
  const current = serverProgress ?? buildBaselinePayload(todayKey);
  const nextBookmarks = { ...current.bookmarks };
  if (nextBookmarks[questionId]) {
    delete nextBookmarks[questionId];
  } else {
    nextBookmarks[questionId] = true;
  }
  applyServerProgressPayload({ ...current, bookmarks: nextBookmarks });

  try {
    const response = await fetch("/api/progress/bookmark", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question_id: questionId, today_key: todayKey }),
    });
    if (!response.ok) return;
    const payload = (await response.json()) as { progress?: ServerProgressPayload };
    if (payload.progress) {
      applyServerProgressPayload(payload.progress);
    }
  } catch {
    // Keep optimistic update on transient network hiccup
  }
}

export async function saveDailyGoalTargetToDb(
  nextGoal: number,
  todayKey: string = getTodayDateKey()
): Promise<void> {
  const safeGoal = Math.max(5, Math.min(200, Math.round(nextGoal)));
  mutationEpoch += 1;
  const current = serverProgress ?? buildBaselinePayload(todayKey);
  applyServerProgressPayload({ ...current, daily_goal: safeGoal });

  try {
    const response = await fetch("/api/progress/daily-goal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ daily_goal: safeGoal, today_key: todayKey }),
    });
    if (!response.ok) return;
    const payload = (await response.json()) as ServerProgressPayload;
    if (payload && typeof payload.daily_goal === "number") {
      applyServerProgressPayload(payload);
    }
  } catch {
    // Keep optimistic goal target in memory
  }
}

export function saveLastOpenedChapterToDb(
  subject: string,
  chapter: string,
  todayKey: string = getTodayDateKey()
): void {
  const current = serverProgress ?? buildBaselinePayload(todayKey);
  if (
    current.last_opened_chapter?.subject === subject &&
    current.last_opened_chapter?.chapter === chapter
  ) {
    return;
  }
  mutationEpoch += 1;
  applyServerProgressPayload({
    ...current,
    last_opened_chapter: { subject, chapter },
  });

  if (typeof window === "undefined") return;
  void fetch("/api/progress/last-chapter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject, chapter, today_key: todayKey }),
    keepalive: true,
  }).catch(() => {});
}

export async function recordTestHistoryToDb(entry: {
  subject: string;
  chapter: string;
  attemptedCount: number;
  correctCount: number;
  totalCount: number;
  todayKey?: string;
}): Promise<void> {
  const todayKey = entry.todayKey || getTodayDateKey();
  mutationEpoch += 1;
  const current = serverProgress ?? buildBaselinePayload(todayKey);
  const optimisticItem = {
    id: `${Date.now()}`,
    subject: entry.subject,
    chapter: entry.chapter,
    attemptedCount: entry.attemptedCount,
    correctCount: entry.correctCount,
    totalCount: entry.totalCount,
    completedAt: new Date().toISOString(),
  };
  applyServerProgressPayload({
    ...current,
    test_history: [optimisticItem, ...current.test_history].slice(0, 20),
  });

  try {
    const response = await fetch("/api/progress/test-history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: entry.subject,
        chapter: entry.chapter,
        attempted_count: entry.attemptedCount,
        correct_count: entry.correctCount,
        total_count: entry.totalCount,
        today_key: todayKey,
      }),
    });
    if (!response.ok) return;
    const payload = (await response.json()) as ServerProgressPayload;
    if (payload && Array.isArray(payload.test_history)) {
      applyServerProgressPayload(payload);
    }
  } catch {
    // Keep optimistic test history entry in memory
  }
}
