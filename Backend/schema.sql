-- Run this in Supabase SQL Editor if port 5432 is blocked on your current network
CREATE TABLE IF NOT EXISTS rankup_users (
  id VARCHAR(36) PRIMARY KEY,
  google_sub VARCHAR(128) UNIQUE,
  email VARCHAR(255) UNIQUE,
  name VARCHAR(120),
  picture VARCHAR(512),
  phone VARCHAR(20) UNIQUE,
  phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
  stream VARCHAR(32),
  class_level VARCHAR(64),
  exam_year VARCHAR(16),
  exams JSONB,
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  coins INTEGER NOT NULL DEFAULT 0,
  streak_days INTEGER NOT NULL DEFAULT 0,
  last_streak_date VARCHAR(10),
  first_login_date VARCHAR(10),
  last_active_date VARCHAR(10),
  daily_goal INTEGER NOT NULL DEFAULT 30,
  daily_history JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_opened_subject VARCHAR(32),
  last_opened_chapter VARCHAR(128),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS coins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS streak_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_streak_date VARCHAR(10);
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS first_login_date VARCHAR(10);
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_active_date VARCHAR(10);
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS daily_goal INTEGER NOT NULL DEFAULT 30;
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS daily_history JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_opened_subject VARCHAR(32);
ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_opened_chapter VARCHAR(128);

CREATE INDEX IF NOT EXISTS ix_rankup_users_google_sub ON rankup_users (google_sub);
CREATE INDEX IF NOT EXISTS ix_rankup_users_email ON rankup_users (email);
CREATE INDEX IF NOT EXISTS ix_rankup_users_phone ON rankup_users (phone);

CREATE TABLE IF NOT EXISTS rankup_otp_codes (
  phone VARCHAR(20) PRIMARY KEY,
  otp_hash VARCHAR(64) NOT NULL,
  expires_at DOUBLE PRECISION NOT NULL,
  sent_at DOUBLE PRECISION NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rankup_questions (
  id VARCHAR(36) PRIMARY KEY,
  exam VARCHAR(64) NOT NULL DEFAULT 'jee-main',
  year INTEGER NOT NULL,
  shift VARCHAR(64) NOT NULL,
  subject VARCHAR(32) NOT NULL,
  chapter VARCHAR(128) NOT NULL,
  topic VARCHAR(128) NOT NULL,
  question_type VARCHAR(16) NOT NULL,
  question_latex TEXT NOT NULL,
  options_json JSONB,
  correct_option VARCHAR(64) NOT NULL,
  video_url VARCHAR(512),
  source_tier VARCHAR(32) NOT NULL DEFAULT 'clean_verified',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_rankup_questions_exam_subject ON rankup_questions (exam, subject);
CREATE INDEX IF NOT EXISTS ix_rankup_questions_subject_chapter ON rankup_questions (subject, chapter);
CREATE INDEX IF NOT EXISTS ix_rankup_questions_year ON rankup_questions (year);
CREATE INDEX IF NOT EXISTS ix_rankup_questions_type ON rankup_questions (question_type);

CREATE TABLE IF NOT EXISTS rankup_user_attempts (
  user_id VARCHAR(36) NOT NULL REFERENCES rankup_users(id) ON DELETE CASCADE,
  question_id VARCHAR(36) NOT NULL REFERENCES rankup_questions(id) ON DELETE CASCADE,
  selected_answer VARCHAR(64),
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  is_bookmarked BOOLEAN NOT NULL DEFAULT FALSE,
  attempted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS ix_rankup_user_attempts_user_correct
  ON rankup_user_attempts (user_id, is_correct);

CREATE TABLE IF NOT EXISTS rankup_test_history (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES rankup_users(id) ON DELETE CASCADE,
  subject VARCHAR(32) NOT NULL,
  chapter VARCHAR(128) NOT NULL,
  attempted_count INTEGER NOT NULL,
  correct_count INTEGER NOT NULL,
  total_count INTEGER NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_rankup_test_history_user_time
  ON rankup_test_history (user_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS rankup_saved_videos (
  user_id VARCHAR(36) NOT NULL REFERENCES rankup_users(id) ON DELETE CASCADE,
  item_id VARCHAR(64) NOT NULL,
  item_type VARCHAR(16) NOT NULL DEFAULT 'video',
  title TEXT NOT NULL,
  channel_title TEXT NOT NULL DEFAULT '',
  thumbnail_url TEXT NOT NULL DEFAULT '',
  duration_label VARCHAR(32) NOT NULL DEFAULT '',
  video_count INTEGER NOT NULL DEFAULT 1,
  completed_video_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  last_video_id VARCHAR(32),
  last_video_title TEXT,
  watched_seconds INTEGER NOT NULL DEFAULT 0,
  progress_percent INTEGER NOT NULL DEFAULT 0,
  is_saved BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, item_id)
);

CREATE INDEX IF NOT EXISTS ix_rankup_saved_videos_user_updated
  ON rankup_saved_videos (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS rankup_doubt_queue (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES rankup_users(id) ON DELETE CASCADE,
  question_id VARCHAR(36) NOT NULL REFERENCES rankup_questions(id) ON DELETE CASCADE,
  source VARCHAR(32) NOT NULL DEFAULT 'pyq',
  source_label VARCHAR(128) NOT NULL DEFAULT '',
  status VARCHAR(24) NOT NULL DEFAULT 'unresolved',
  solve_count INTEGER NOT NULL DEFAULT 0,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  submissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  UNIQUE (user_id, question_id)
);

ALTER TABLE rankup_doubt_queue ADD COLUMN IF NOT EXISTS solve_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rankup_doubt_queue ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rankup_doubt_queue ADD COLUMN IF NOT EXISTS submissions_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS ix_rankup_doubt_queue_user_created
  ON rankup_doubt_queue (user_id, created_at ASC);

CREATE TABLE IF NOT EXISTS rankup_mock_tests (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL REFERENCES rankup_users(id) ON DELETE CASCADE,
  title VARCHAR(160) NOT NULL DEFAULT 'Custom Mock Test',
  mode VARCHAR(24) NOT NULL DEFAULT 'solo',
  room_id VARCHAR(36),
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  question_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  answers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  duration_seconds INTEGER NOT NULL,
  time_taken_seconds INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  max_score INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  unattempted_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'in_progress',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ix_rankup_mock_tests_user_started
  ON rankup_mock_tests (user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS rankup_mock_rooms (
  id VARCHAR(36) PRIMARY KEY,
  room_code VARCHAR(16) NOT NULL UNIQUE,
  host_user_id VARCHAR(36) NOT NULL REFERENCES rankup_users(id) ON DELETE CASCADE,
  host_name VARCHAR(120) NOT NULL DEFAULT 'Host',
  title VARCHAR(160) NOT NULL DEFAULT 'Friend Mock Room',
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  question_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  duration_seconds INTEGER NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'waiting',
  started_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_rankup_mock_rooms_code
  ON rankup_mock_rooms (room_code);

CREATE TABLE IF NOT EXISTS rankup_mock_room_participants (
  room_id VARCHAR(36) NOT NULL REFERENCES rankup_mock_rooms(id) ON DELETE CASCADE,
  participant_key VARCHAR(128) NOT NULL,
  user_id VARCHAR(36),
  email VARCHAR(255) NOT NULL DEFAULT '',
  display_name VARCHAR(120) NOT NULL DEFAULT 'Student',
  is_host BOOLEAN NOT NULL DEFAULT FALSE,
  invite_status VARCHAR(24) NOT NULL DEFAULT 'joined',
  answered_count INTEGER NOT NULL DEFAULT 0,
  score INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  wrong_count INTEGER NOT NULL DEFAULT 0,
  time_taken_seconds INTEGER NOT NULL DEFAULT 0,
  answers_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at TIMESTAMPTZ,
  PRIMARY KEY (room_id, participant_key)
);

ALTER TABLE rankup_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_otp_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_user_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_test_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_saved_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_doubt_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_mock_tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_mock_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE rankup_mock_room_participants ENABLE ROW LEVEL SECURITY;
