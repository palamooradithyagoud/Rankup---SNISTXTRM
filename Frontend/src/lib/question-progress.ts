import {
  COINS_PER_CORRECT_ANSWER,
  getQuestionProgressMemorySnapshot,
  getServerEmptyQuestionProgress,
  recordTestHistoryToDb,
  saveLastOpenedChapterToDb,
  submitAttemptToDb,
  subscribeProgressStore,
  toggleBookmarkInDb,
  type SubmitAttemptResult,
} from "@/lib/progress-db-store";
import type {
  ChapterDetailSummary,
  ChapterTestHistoryRecord,
  QuestionProgressStoreState,
  SubjectTabKey,
} from "@/types/questions";

export { COINS_PER_CORRECT_ANSWER };

export const SUBJECT_LABEL_BY_TAB: Record<SubjectTabKey, string> = {
  phy: "Physics",
  chem: "Chemistry",
  math: "Mathematics",
};

export const TAB_BY_SUBJECT_LABEL: Record<string, SubjectTabKey> = {
  Physics: "phy",
  Chemistry: "chem",
  Mathematics: "math",
};

export function getQuestionProgressSnapshot(): QuestionProgressStoreState {
  if (typeof window === "undefined") {
    return getServerEmptyQuestionProgress();
  }
  return getQuestionProgressMemorySnapshot();
}

export function getServerQuestionProgressSnapshot(): QuestionProgressStoreState {
  return getServerEmptyQuestionProgress();
}

export function getResolvedQuestionProgress(
  snapshot: QuestionProgressStoreState
): QuestionProgressStoreState {
  return snapshot;
}

export function subscribeQuestionProgress(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  return subscribeProgressStore(callback);
}

export function setLastOpenedChapter(subject: string, chapter: string): void {
  saveLastOpenedChapterToDb(subject, chapter);
}

export async function recordQuestionAttempt(params: {
  questionId: string;
  subject: string;
  chapter: string;
  selectedAnswer: string;
  isCorrect: boolean;
  todayKey?: string;
}): Promise<SubmitAttemptResult> {
  return submitAttemptToDb(params);
}

export function toggleQuestionBookmark(questionId: string): void {
  void toggleBookmarkInDb(questionId);
}

export function recordChapterTestHistory(
  entry: Omit<ChapterTestHistoryRecord, "id" | "completedAt">
): void {
  void recordTestHistoryToDb(entry);
}

export function getTotalCorrectAnswersCount(progress: QuestionProgressStoreState): number {
  let count = 0;
  for (const attempt of Object.values(progress.attempts)) {
    if (attempt.isCorrect) {
      count += 1;
    }
  }
  return count;
}

export function getSubjectSolvedCount(
  progress: QuestionProgressStoreState,
  subjectLabel: string
): number {
  let count = 0;
  for (const attempt of Object.values(progress.attempts)) {
    if (attempt.subject === subjectLabel) {
      count += 1;
    }
  }
  return count;
}

export function getChapterStats(
  progress: QuestionProgressStoreState,
  subjectLabel: string,
  chapter: string
): { solved: number; correct: number; accuracyPct: string } {
  let solved = 0;
  let correct = 0;
  for (const attempt of Object.values(progress.attempts)) {
    if (attempt.subject === subjectLabel && attempt.chapter === chapter) {
      solved += 1;
      if (attempt.isCorrect) {
        correct += 1;
      }
    }
  }
  const accuracyPct = solved > 0 ? ((correct / solved) * 100).toFixed(2) : "0.00";
  return { solved, correct, accuracyPct };
}

export function formatQuestionStem(rawLatex: string): string {
  return rawLatex
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export const FALLBACK_CHAPTER_DETAILS: Record<string, ChapterDetailSummary[]> = {
  Physics: [
    {
      chapter: "Moving charges and",
      total: 18,
      by_year: { "2025": 11, "2024": 7 },
      by_type: { MCQ: 13, NUMERICAL: 5 },
      topics_count: 5,
      verified_count: 7,
    },
    {
      chapter: "Work Power & Energy",
      total: 15,
      by_year: { "2025": 9, "2024": 6 },
      by_type: { MCQ: 10, NUMERICAL: 5 },
      topics_count: 4,
      verified_count: 5,
    },
    {
      chapter: "Ray Optics",
      total: 14,
      by_year: { "2025": 9, "2024": 5 },
      by_type: { MCQ: 10, NUMERICAL: 4 },
      topics_count: 5,
      verified_count: 6,
    },
    {
      chapter: "Current Electricity",
      total: 14,
      by_year: { "2025": 8, "2024": 6 },
      by_type: { MCQ: 10, NUMERICAL: 4 },
      topics_count: 4,
      verified_count: 5,
    },
    {
      chapter: "Electrostatics",
      total: 14,
      by_year: { "2025": 9, "2024": 5 },
      by_type: { MCQ: 9, NUMERICAL: 5 },
      topics_count: 4,
      verified_count: 6,
    },
  ],
  Chemistry: [
    {
      chapter: "Physical Chemistry",
      total: 90,
      by_year: { "2025": 54, "2024": 31, "2023": 5 },
      by_type: { MCQ: 52, NUMERICAL: 38 },
      topics_count: 10,
      verified_count: 30,
    },
    {
      chapter: "Inorganic Chemistry",
      total: 21,
      by_year: { "2025": 12, "2024": 7, "2023": 2 },
      by_type: { MCQ: 18, NUMERICAL: 3 },
      topics_count: 6,
      verified_count: 8,
    },
    {
      chapter: "Organic Chemistry",
      total: 18,
      by_year: { "2025": 10, "2024": 6, "2023": 2 },
      by_type: { MCQ: 16, NUMERICAL: 2 },
      topics_count: 6,
      verified_count: 6,
    },
  ],
  Mathematics: [
    {
      chapter: "Definite Integration",
      total: 51,
      by_year: { "2025": 32, "2024": 19 },
      by_type: { MCQ: 36, NUMERICAL: 15 },
      topics_count: 7,
      verified_count: 16,
    },
    {
      chapter: "Functions",
      total: 34,
      by_year: { "2025": 21, "2024": 13 },
      by_type: { MCQ: 26, NUMERICAL: 8 },
      topics_count: 5,
      verified_count: 11,
    },
    {
      chapter: "Series and progressions",
      total: 28,
      by_year: { "2025": 18, "2024": 10 },
      by_type: { MCQ: 20, NUMERICAL: 8 },
      topics_count: 4,
      verified_count: 9,
    },
  ],
};
