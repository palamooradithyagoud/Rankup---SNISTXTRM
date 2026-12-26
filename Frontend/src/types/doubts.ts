import type { PracticeQuestion } from "@/types/questions";

export type DoubtQueueOrder = "fifo" | "lifo";
export type DoubtQueueSource = "pyq" | "mock_test" | "friend_room";
export type DoubtQueueStatus = "unresolved" | "resolved";

export interface DoubtSubmissionRecord {
  attempt_no: number;
  selected_answer: string;
  is_correct: boolean;
  submitted_at: string;
}

export interface DoubtQueueItem {
  id: string;
  user_id: string;
  question_id: string;
  source: DoubtQueueSource;
  source_label: string;
  status: DoubtQueueStatus;
  solve_count: number;
  attempt_count: number;
  is_solved: boolean;
  submissions: DoubtSubmissionRecord[];
  note: string;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  question: PracticeQuestion | null;
}

export interface DoubtQueueSummary {
  total: number;
  by_subject: Record<string, number>;
  by_chapter: Record<string, number>;
  by_topic: Record<string, number>;
  by_source: Record<string, number>;
  by_status: Record<string, number>;
  by_solved?: Record<string, number>;
  chapters_by_subject: Record<string, Record<string, number>>;
  topics_by_chapter: Record<string, Record<string, number>>;
}

export interface DoubtQueueListResponse {
  items: DoubtQueueItem[];
  summary: DoubtQueueSummary;
  total: number;
}
