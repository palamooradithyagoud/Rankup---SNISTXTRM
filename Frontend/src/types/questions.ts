export type SubjectTabKey = "phy" | "chem" | "math";

export type QuestionType = "MCQ" | "NUMERICAL";

export interface PracticeQuestion {
  id: string;
  exam: string;
  year: number;
  shift: string;
  subject: string;
  chapter: string;
  topic: string;
  question_type: string;
  question_latex: string;
  options_json: Record<string, string> | null;
  correct_option: string;
  video_url: string | null;
  source_tier: string;
}

export interface ChapterDetailSummary {
  chapter: string;
  total: number;
  by_year: Record<string, number>;
  by_type: Record<string, number>;
  topics_count: number;
  verified_count: number;
}

export interface QuestionsSummaryResponse {
  exam: string;
  total: number;
  by_subject: Record<string, number>;
  by_year: Record<string, number>;
  by_type: Record<string, number>;
  chapters_by_subject: Record<string, Record<string, number>>;
  chapter_details_by_subject?: Record<string, ChapterDetailSummary[]>;
  table_ready: boolean;
}

export interface QuestionsListResponse {
  items: PracticeQuestion[];
  total: number;
  limit: number;
  offset: number;
}

export type QuestionBucketFilter =
  "all" | "recommended" | "mcq" | "numerical" | "latest-2025" | "prior-years" | "must-do";

export type QuestionBankInitialTab = "all-pyqs" | "topic-wise";

export interface QuestionAttemptRecord {
  questionId: string;
  subject: string;
  chapter: string;
  selectedAnswer: string;
  isCorrect: boolean;
  updatedAt: string;
}

export interface ChapterTestHistoryRecord {
  id: string;
  subject: string;
  chapter: string;
  attemptedCount: number;
  correctCount: number;
  totalCount: number;
  completedAt: string;
}

export interface QuestionProgressStoreState {
  coins: number;
  attempts: Record<string, QuestionAttemptRecord>;
  bookmarks: Record<string, boolean>;
  lastOpenedChapter: { subject: string; chapter: string } | null;
  testHistory: ChapterTestHistoryRecord[];
}

export interface ServerProgressPayload {
  user_id: string;
  coins: number;
  streak_days: number;
  last_streak_date: string | null;
  first_login_date: string;
  last_active_date: string | null;
  current_date: string;
  solved_today: number;
  daily_goal: number;
  daily_history: Record<string, number>;
  last_opened_chapter: { subject: string; chapter: string } | null;
  attempts: Record<string, QuestionAttemptRecord>;
  bookmarks: Record<string, boolean>;
  test_history: ChapterTestHistoryRecord[];
}
