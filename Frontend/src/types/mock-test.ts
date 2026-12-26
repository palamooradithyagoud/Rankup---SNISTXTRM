import type { PracticeQuestion } from "@/types/questions";

export type MockAttemptFilter =
  | "all"
  | "unattempted"
  | "attempted"
  | "mistakes"
  | "doubt_queue";

export type MockPaceMode = "standard" | "speed";

export interface MockTestConfig {
  exam: string;
  subjects: string[];
  chapters: string[];
  topics: string[];
  years: number[];
  question_types: string[];
  attempt_filter: MockAttemptFilter;
  question_count: number;
  auto_count?: boolean;
  pace: MockPaceMode;
  duration_seconds: number;
  positive_marks: number;
  negative_marks: number;
  balanced_split: boolean;
}

export interface MockSubjectBreakdown {
  total: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
}

export interface MockTestSession {
  id: string;
  user_id: string;
  title: string;
  mode: "solo" | "friend_room";
  room_id: string | null;
  config: Partial<MockTestConfig>;
  question_ids: string[];
  answers: Record<string, string>;
  duration_seconds: number;
  time_taken_seconds: number;
  score: number;
  max_score: number;
  correct_count: number;
  wrong_count: number;
  unattempted_count: number;
  status: "in_progress" | "submitted";
  started_at: string;
  submitted_at: string | null;
  questions?: PracticeQuestion[];
  by_subject?: Record<string, MockSubjectBreakdown>;
}

export interface MockRoomParticipant {
  participant_key: string;
  user_id: string | null;
  email: string;
  display_name: string;
  is_host: boolean;
  invite_status: "invited" | "joined" | "in_progress" | "submitted";
  answered_count: number;
  score: number;
  correct_count: number;
  wrong_count: number;
  time_taken_seconds: number;
  answers: Record<string, string>;
  joined_at: string;
  submitted_at: string | null;
}

export interface MockRoom {
  id: string;
  room_code: string;
  host_user_id: string;
  host_name: string;
  title: string;
  config: Partial<MockTestConfig>;
  question_ids: string[];
  duration_seconds: number;
  status: "waiting" | "active" | "finished";
  started_at: string | null;
  created_at: string;
  participants: MockRoomParticipant[];
  questions?: PracticeQuestion[];
  by_subject?: Record<string, MockSubjectBreakdown>;
}

export interface InviteDispatchResult {
  email: string;
  sent?: boolean;
  skipped?: boolean;
  provider?: string;
  detail?: string;
  reason?: string;
}
