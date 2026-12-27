from __future__ import annotations

from contextlib import contextmanager
from datetime import date, datetime, timezone
import logging
import os
from pathlib import Path
import re
import threading
import time
from typing import Any, Callable, Iterator, TypeVar
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit
import uuid

from cache import RedisCache, hash_cache_key, redis_cache
import httpx
from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Engine,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    create_engine,
    desc,
    func,
    or_,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import InterfaceError, OperationalError, ProgrammingError
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    Session,
    mapped_column,
    relationship,
    selectinload,
    sessionmaker,
)

logger = logging.getLogger("rankup.db")
T = TypeVar("T")

COINS_PER_CORRECT_ANSWER = 5
DEFAULT_DAILY_GOAL = 30
SUMMARY_CACHE_TTL_SECONDS = 300.0
REDIS_QUESTION_TTL_SECONDS = 900
REDIS_USER_TTL_SECONDS = 300
REDIS_PROGRESS_TTL_SECONDS = 300
REDIS_VIDEOS_TTL_SECONDS = 300
REDIS_OTP_TTL_SECONDS = 330
_DATE_KEY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

LOCAL_FALLBACK_URL = (
    f"sqlite:///{(Path(__file__).resolve().parent / 'rankup_local.db').as_posix()}"
)

_USER_PUBLIC_COLUMNS = (
    "id,email,name,picture,phone,phone_verified,stream,class_level,"
    "exam_year,exams,onboarding_completed"
)
_USER_PROGRESS_COLUMNS = (
    "id,coins,streak_days,last_streak_date,first_login_date,last_active_date,"
    "daily_goal,daily_history,last_opened_subject,last_opened_chapter"
)


class ProgressSchemaNotReadyError(RuntimeError):
    """Raised when rankup_user_attempts / progress columns have not been applied in Supabase."""


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _utcnow_iso() -> str:
    return _utcnow().isoformat()


def _normalize_date_key(raw_key: str | None) -> str:
    cleaned = (raw_key or "").strip()
    if _DATE_KEY_RE.match(cleaned):
        return cleaned
    return _utcnow().strftime("%Y-%m-%d")


def _diff_date_keys(from_key: str | None, to_key: str) -> int | None:
    if not from_key or not _DATE_KEY_RE.match(from_key):
        return None
    try:
        d1 = date.fromisoformat(from_key)
        d2 = date.fromisoformat(to_key)
        return (d2 - d1).days
    except ValueError:
        return None


def _compute_effective_streak(
    stored_streak: int, last_streak_date: str | None, today_key: str
) -> int:
    if stored_streak <= 0 or not last_streak_date:
        return 0
    gap = _diff_date_keys(last_streak_date, today_key)
    if gap is None:
        return 0
    return stored_streak if gap in (0, 1) else 0


def _compute_next_progress_fields(
    user_data: dict[str, Any],
    today_key: str,
    award_correct_solve: bool,
) -> tuple[dict[str, Any], int, bool]:
    coins = int(user_data.get("coins") or 0)
    streak_days = int(user_data.get("streak_days") or 0)
    last_streak_date = user_data.get("last_streak_date")
    first_login_date = user_data.get("first_login_date") or today_key
    last_active_date = user_data.get("last_active_date")
    daily_goal = max(5, min(200, int(user_data.get("daily_goal") or DEFAULT_DAILY_GOAL)))
    history_raw = user_data.get("daily_history")
    daily_history: dict[str, int] = (
        {str(k): int(v) for k, v in history_raw.items()}
        if isinstance(history_raw, dict)
        else {}
    )

    coins_awarded = 0
    streak_increased = False

    if award_correct_solve:
        coins_awarded = COINS_PER_CORRECT_ANSWER
        coins += coins_awarded
        daily_history[today_key] = int(daily_history.get(today_key, 0)) + 1
        last_active_date = today_key

        if last_streak_date != today_key:
            gap = _diff_date_keys(last_streak_date, today_key)
            streak_days = (streak_days + 1) if (gap == 1 and streak_days > 0) else 1
            last_streak_date = today_key
            streak_increased = True

    updates = {
        "coins": coins,
        "streak_days": streak_days,
        "last_streak_date": last_streak_date,
        "first_login_date": first_login_date,
        "last_active_date": last_active_date,
        "daily_goal": daily_goal,
        "daily_history": daily_history,
    }
    return updates, coins_awarded, streak_increased


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "rankup_users"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    google_sub: Mapped[str | None] = mapped_column(String(128), unique=True, index=True)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str | None] = mapped_column(String(120))
    picture: Mapped[str | None] = mapped_column(String(512))
    phone: Mapped[str | None] = mapped_column(String(20), unique=True, index=True)
    phone_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    stream: Mapped[str | None] = mapped_column(String(32))
    class_level: Mapped[str | None] = mapped_column(String(64))
    exam_year: Mapped[str | None] = mapped_column(String(16))
    exams: Mapped[list[str] | None] = mapped_column(JSON)
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    coins: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    streak_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_streak_date: Mapped[str | None] = mapped_column(String(10))
    first_login_date: Mapped[str | None] = mapped_column(String(10))
    last_active_date: Mapped[str | None] = mapped_column(String(10))
    daily_goal: Mapped[int] = mapped_column(Integer, default=DEFAULT_DAILY_GOAL, nullable=False)
    daily_history: Mapped[dict[str, int] | None] = mapped_column(JSON, default=dict)
    last_opened_subject: Mapped[str | None] = mapped_column(String(32))
    last_opened_chapter: Mapped[str | None] = mapped_column(String(128))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    # Explicit lazy="noload" avoids accidental N+1 loads on auth lookups; progress loaders use selectinload / JOIN.
    attempts: Mapped[list[UserAttempt]] = relationship(
        "UserAttempt",
        back_populates="user",
        cascade="all, delete-orphan",
        lazy="noload",
    )
    test_history: Mapped[list[ChapterTestHistory]] = relationship(
        "ChapterTestHistory",
        back_populates="user",
        cascade="all, delete-orphan",
        order_by="desc(ChapterTestHistory.completed_at)",
        lazy="noload",
    )


class OtpCode(Base):
    __tablename__ = "rankup_otp_codes"

    phone: Mapped[str] = mapped_column(String(20), primary_key=True)
    otp_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    expires_at: Mapped[float] = mapped_column(Float, nullable=False)
    sent_at: Mapped[float] = mapped_column(Float, nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class Question(Base):
    __tablename__ = "rankup_questions"
    __table_args__ = (
        Index("ix_rankup_questions_exam_subject", "exam", "subject"),
        Index("ix_rankup_questions_subject_chapter", "subject", "chapter"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    exam: Mapped[str] = mapped_column(String(64), default="jee-main", nullable=False)
    year: Mapped[int] = mapped_column(Integer, index=True, nullable=False)
    shift: Mapped[str] = mapped_column(String(64), nullable=False)
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    chapter: Mapped[str] = mapped_column(String(128), nullable=False)
    topic: Mapped[str] = mapped_column(String(128), nullable=False)
    question_type: Mapped[str] = mapped_column(String(16), index=True, nullable=False)
    question_latex: Mapped[str] = mapped_column(Text, nullable=False)
    options_json: Mapped[dict[str, Any] | None] = mapped_column(JSON)
    correct_option: Mapped[str] = mapped_column(String(64), nullable=False)
    video_url: Mapped[str | None] = mapped_column(String(512))
    source_tier: Mapped[str] = mapped_column(String(32), default="clean_verified", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )


class UserAttempt(Base):
    __tablename__ = "rankup_user_attempts"
    __table_args__ = (Index("ix_rankup_user_attempts_user_correct", "user_id", "is_correct"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_users.id", ondelete="CASCADE"), primary_key=True
    )
    question_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_questions.id", ondelete="CASCADE"), primary_key=True
    )
    selected_answer: Mapped[str | None] = mapped_column(String(64))
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_bookmarked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    attempted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    user: Mapped[User] = relationship("User", back_populates="attempts", lazy="noload")
    question: Mapped[Question] = relationship("Question", lazy="noload")



class ChapterTestHistory(Base):
    __tablename__ = "rankup_test_history"
    __table_args__ = (Index("ix_rankup_test_history_user_time", "user_id", "completed_at"),)

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    subject: Mapped[str] = mapped_column(String(32), nullable=False)
    chapter: Mapped[str] = mapped_column(String(128), nullable=False)
    attempted_count: Mapped[int] = mapped_column(Integer, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, nullable=False)
    total_count: Mapped[int] = mapped_column(Integer, nullable=False)
    completed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )

    user: Mapped[User] = relationship("User", back_populates="test_history", lazy="noload")


class SavedVideo(Base):
    __tablename__ = "rankup_saved_videos"
    __table_args__ = (Index("ix_rankup_saved_videos_user_updated", "user_id", "updated_at"),)

    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_users.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    item_type: Mapped[str] = mapped_column(String(16), default="video", nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    channel_title: Mapped[str] = mapped_column(Text, default="", nullable=False)
    thumbnail_url: Mapped[str] = mapped_column(Text, default="", nullable=False)
    duration_label: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    video_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    completed_video_ids: Mapped[list[str] | None] = mapped_column(JSON, default=list)
    last_video_id: Mapped[str | None] = mapped_column(String(32))
    last_video_title: Mapped[str | None] = mapped_column(Text)
    watched_seconds: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    progress_percent: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_saved: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class DoubtQueueItem(Base):
    __tablename__ = "rankup_doubt_queue"
    __table_args__ = (
        Index("ix_rankup_doubt_queue_user_created", "user_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_users.id", ondelete="CASCADE"), nullable=False
    )
    question_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_questions.id", ondelete="CASCADE"), nullable=False
    )
    source: Mapped[str] = mapped_column(String(32), default="pyq", nullable=False)
    source_label: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="unresolved", nullable=False)
    solve_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    submissions_json: Mapped[list[dict[str, Any]] | None] = mapped_column(JSON, default=list)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    question: Mapped[Question] = relationship("Question", lazy="noload")


class MockTestSession(Base):
    __tablename__ = "rankup_mock_tests"
    __table_args__ = (
        Index("ix_rankup_mock_tests_user_started", "user_id", "started_at"),
    )

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_users.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(160), default="Custom Mock Test", nullable=False)
    mode: Mapped[str] = mapped_column(String(24), default="solo", nullable=False)
    room_id: Mapped[str | None] = mapped_column(String(36))
    config_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    question_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    answers_json: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    time_taken_seconds: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    wrong_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    unattempted_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="in_progress", nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class MockRoom(Base):
    __tablename__ = "rankup_mock_rooms"
    __table_args__ = (Index("ix_rankup_mock_rooms_code", "room_code"),)

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    room_code: Mapped[str] = mapped_column(String(16), unique=True, nullable=False)
    host_user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_users.id", ondelete="CASCADE"), nullable=False
    )
    host_name: Mapped[str] = mapped_column(String(120), default="Host", nullable=False)
    title: Mapped[str] = mapped_column(String(160), default="Friend Mock Room", nullable=False)
    config_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    question_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    duration_seconds: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="waiting", nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )


class MockRoomParticipant(Base):
    __tablename__ = "rankup_mock_room_participants"

    room_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("rankup_mock_rooms.id", ondelete="CASCADE"), primary_key=True
    )
    participant_key: Mapped[str] = mapped_column(String(128), primary_key=True)
    user_id: Mapped[str | None] = mapped_column(String(36))
    email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    display_name: Mapped[str] = mapped_column(String(120), default="Student", nullable=False)
    is_host: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    invite_status: Mapped[str] = mapped_column(String(24), default="joined", nullable=False)
    answered_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    score: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    correct_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    wrong_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    time_taken_seconds: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    answers_json: Mapped[dict[str, str]] = mapped_column(JSON, default=dict, nullable=False)
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, nullable=False
    )
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


def _generate_room_code() -> str:
    raw = uuid.uuid4().hex[:6].upper()
    return f"RNK-{raw}"


def _compute_mock_duration_seconds(
    question_count: int,
    subjects: list[str] | None = None,
    pace: str = "standard",
) -> int:
    safe_count = max(1, int(question_count))
    if (pace or "standard").lower() == "speed":
        return max(60, round(safe_count * 90))
    subj_count = len(subjects or [])
    if safe_count == 75 and (subj_count == 3 or subj_count == 0):
        return 180 * 60
    if safe_count == 50 and subj_count == 2:
        return 120 * 60
    if safe_count == 25 and subj_count == 1:
        return 60 * 60
    return max(60, round(safe_count * 144))


_JEE_MAX_MCQ_PER_SUBJECT = 20
_JEE_MAX_NUMERICAL_PER_SUBJECT = 5


def _select_mock_questions_from_pool(
    pool: list[dict[str, Any]],
    *,
    config: dict[str, Any],
    attempted_ids: set[str],
    wrong_ids: set[str],
    doubt_ids: set[str],
) -> list[dict[str, Any]]:
    import random

    exam = (config.get("exam") or "jee-main").strip().lower()
    subjects = [str(s).strip() for s in (config.get("subjects") or []) if str(s).strip()]
    chapters = {str(c).strip().lower() for c in (config.get("chapters") or []) if str(c).strip()}
    topics = {str(t).strip().lower() for t in (config.get("topics") or []) if str(t).strip()}
    years = {int(y) for y in (config.get("years") or []) if str(y).isdigit()}
    q_types = {str(qt).strip().upper() for qt in (config.get("question_types") or []) if str(qt).strip()}
    attempt_filter = (config.get("attempt_filter") or "all").strip().lower()

    subj_lower = {s.lower() for s in subjects}
    candidates: list[dict[str, Any]] = []

    for q in pool:
        if exam and str(q.get("exam") or "jee-main").lower() != exam:
            continue
        if subj_lower and str(q.get("subject") or "").lower() not in subj_lower:
            continue
        if chapters and str(q.get("chapter") or "").lower() not in chapters:
            continue
        if topics and str(q.get("topic") or "").lower() not in topics:
            continue
        if years and int(q.get("year") or 0) not in years:
            continue
        if q_types and str(q.get("question_type") or "").upper() not in q_types:
            continue

        qid = str(q["id"])
        if attempt_filter == "unattempted" and qid in attempted_ids:
            continue
        if attempt_filter == "attempted" and qid not in attempted_ids:
            continue
        if attempt_filter == "mistakes" and qid not in wrong_ids:
            continue
        if attempt_filter == "doubt_queue" and qid not in doubt_ids:
            continue
        candidates.append(q)

    if not candidates:
        return []

    rng = random.Random()
    rng.shuffle(candidates)

    canonical_order = ["Physics", "Chemistry", "Mathematics"]
    ordered_subjects = subjects if subjects else canonical_order
    by_subject: dict[str, list[dict[str, Any]]] = {}
    for q in candidates:
        subj = str(q.get("subject") or "General")
        by_subject.setdefault(subj, []).append(q)

    selected: list[dict[str, Any]] = []
    # Enforce independent per-subject section caps: max 25 MCQs + max 5 Numericals.
    # If a subject has fewer than 25 MCQs, never pad with extra Numericals.
    mcq_only = q_types == {"MCQ"}
    numerical_only = q_types == {"NUMERICAL"}

    subject_keys = [s for s in ordered_subjects if s in by_subject] + [
        s for s in by_subject if s not in ordered_subjects
    ]
    for subj in subject_keys:
        subj_pool = by_subject[subj]
        mcqs = [q for q in subj_pool if str(q.get("question_type") or "").upper() == "MCQ"]
        numericals = [
            q for q in subj_pool if str(q.get("question_type") or "").upper() != "MCQ"
        ]
        if mcq_only:
            selected.extend(mcqs[:_JEE_MAX_MCQ_PER_SUBJECT])
        elif numerical_only:
            selected.extend(numericals[:_JEE_MAX_MCQ_PER_SUBJECT])
        else:
            selected.extend(mcqs[:_JEE_MAX_MCQ_PER_SUBJECT])
            selected.extend(numericals[:_JEE_MAX_NUMERICAL_PER_SUBJECT])

    return selected


def _grade_mock_answers(
    questions: list[dict[str, Any]],
    answers_map: dict[str, str],
    positive_marks: int = 4,
    negative_marks: int = 1,
) -> dict[str, Any]:
    correct_count = 0
    wrong_count = 0
    unattempted_count = 0
    by_subject: dict[str, dict[str, int]] = {}

    for q in questions:
        qid = str(q["id"])
        subj = str(q.get("subject") or "General")
        bucket = by_subject.setdefault(
            subj, {"total": 0, "correct": 0, "wrong": 0, "unattempted": 0, "score": 0}
        )
        bucket["total"] += 1

        raw_ans = str(answers_map.get(qid) or "").strip()
        if not raw_ans:
            unattempted_count += 1
            bucket["unattempted"] += 1
            continue

        expected = str(q.get("correct_option") or "").strip()
        if raw_ans.lower() == expected.lower():
            correct_count += 1
            bucket["correct"] += 1
            bucket["score"] += positive_marks
        else:
            wrong_count += 1
            bucket["wrong"] += 1
            bucket["score"] -= negative_marks

    score = correct_count * positive_marks - wrong_count * negative_marks
    max_score = len(questions) * positive_marks
    return {
        "score": score,
        "max_score": max_score,
        "correct_count": correct_count,
        "wrong_count": wrong_count,
        "unattempted_count": unattempted_count,
        "by_subject": by_subject,
    }


def serialize_mock_test(
    row: MockTestSession | dict[str, Any],
    questions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if isinstance(row, dict):
        return {
            "id": str(row["id"]),
            "user_id": str(row["user_id"]),
            "title": str(row.get("title") or "Custom Mock Test"),
            "mode": str(row.get("mode") or "solo"),
            "room_id": row.get("room_id"),
            "config": row.get("config_json") or {},
            "question_ids": row.get("question_ids_json") or [],
            "answers": row.get("answers_json") or {},
            "duration_seconds": int(row.get("duration_seconds") or 0),
            "time_taken_seconds": int(row.get("time_taken_seconds") or 0),
            "score": int(row.get("score") or 0),
            "max_score": int(row.get("max_score") or 0),
            "correct_count": int(row.get("correct_count") or 0),
            "wrong_count": int(row.get("wrong_count") or 0),
            "unattempted_count": int(row.get("unattempted_count") or 0),
            "status": str(row.get("status") or "in_progress"),
            "started_at": str(row.get("started_at") or _utcnow_iso()),
            "submitted_at": str(row["submitted_at"]) if row.get("submitted_at") else None,
            **({"questions": questions} if questions is not None else {}),
        }
    return {
        "id": row.id,
        "user_id": row.user_id,
        "title": row.title,
        "mode": row.mode,
        "room_id": row.room_id,
        "config": row.config_json or {},
        "question_ids": row.question_ids_json or [],
        "answers": row.answers_json or {},
        "duration_seconds": int(row.duration_seconds),
        "time_taken_seconds": int(row.time_taken_seconds),
        "score": int(row.score),
        "max_score": int(row.max_score),
        "correct_count": int(row.correct_count),
        "wrong_count": int(row.wrong_count),
        "unattempted_count": int(row.unattempted_count),
        "status": row.status,
        "started_at": row.started_at.isoformat() if row.started_at else _utcnow_iso(),
        "submitted_at": row.submitted_at.isoformat() if row.submitted_at else None,
        **({"questions": questions} if questions is not None else {}),
    }


def serialize_mock_participant(row: MockRoomParticipant | dict[str, Any]) -> dict[str, Any]:
    if isinstance(row, dict):
        return {
            "participant_key": str(row["participant_key"]),
            "user_id": row.get("user_id"),
            "email": str(row.get("email") or ""),
            "display_name": str(row.get("display_name") or "Student"),
            "is_host": bool(row.get("is_host", False)),
            "invite_status": str(row.get("invite_status") or "joined"),
            "answered_count": int(row.get("answered_count") or 0),
            "score": int(row.get("score") or 0),
            "correct_count": int(row.get("correct_count") or 0),
            "wrong_count": int(row.get("wrong_count") or 0),
            "time_taken_seconds": int(row.get("time_taken_seconds") or 0),
            "answers": row.get("answers_json") or {},
            "joined_at": str(row.get("joined_at") or _utcnow_iso()),
            "submitted_at": str(row["submitted_at"]) if row.get("submitted_at") else None,
        }
    return {
        "participant_key": row.participant_key,
        "user_id": row.user_id,
        "email": row.email or "",
        "display_name": row.display_name,
        "is_host": bool(row.is_host),
        "invite_status": row.invite_status,
        "answered_count": int(row.answered_count),
        "score": int(row.score),
        "correct_count": int(row.correct_count),
        "wrong_count": int(row.wrong_count),
        "time_taken_seconds": int(row.time_taken_seconds),
        "answers": row.answers_json or {},
        "joined_at": row.joined_at.isoformat() if row.joined_at else _utcnow_iso(),
        "submitted_at": row.submitted_at.isoformat() if row.submitted_at else None,
    }


def serialize_mock_room(
    row: MockRoom | dict[str, Any],
    participants: list[dict[str, Any]],
    questions: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    if isinstance(row, dict):
        return {
            "id": str(row["id"]),
            "room_code": str(row["room_code"]),
            "host_user_id": str(row["host_user_id"]),
            "host_name": str(row.get("host_name") or "Host"),
            "title": str(row.get("title") or "Friend Mock Room"),
            "config": row.get("config_json") or {},
            "question_ids": row.get("question_ids_json") or [],
            "duration_seconds": int(row.get("duration_seconds") or 0),
            "status": str(row.get("status") or "waiting"),
            "started_at": str(row["started_at"]) if row.get("started_at") else None,
            "created_at": str(row.get("created_at") or _utcnow_iso()),
            "participants": participants,
            **({"questions": questions} if questions is not None else {}),
        }
    return {
        "id": row.id,
        "room_code": row.room_code,
        "host_user_id": row.host_user_id,
        "host_name": row.host_name,
        "title": row.title,
        "config": row.config_json or {},
        "question_ids": row.question_ids_json or [],
        "duration_seconds": int(row.duration_seconds),
        "status": row.status,
        "started_at": row.started_at.isoformat() if row.started_at else None,
        "created_at": row.created_at.isoformat() if row.created_at else _utcnow_iso(),
        "participants": participants,
        **({"questions": questions} if questions is not None else {}),
    }


_VALID_DOUBT_SOURCES = {"pyq", "mock_test", "friend_room"}
_VALID_DOUBT_STATUSES = {"unresolved", "resolved"}


def _normalize_doubt_source(raw: str | None) -> str:
    val = (raw or "pyq").strip().lower()
    return val if val in _VALID_DOUBT_SOURCES else "pyq"


def _normalize_doubt_status(raw: str | None) -> str:
    val = (raw or "unresolved").strip().lower()
    return val if val in _VALID_DOUBT_STATUSES else "unresolved"


def serialize_doubt_item(
    row: DoubtQueueItem | dict[str, Any],
    question_row: Question | dict[str, Any] | None = None,
) -> dict[str, Any]:
    if isinstance(row, dict):
        q_data = question_row or row.get("question")
        raw_subs = row.get("submissions_json") or []
        subs = list(raw_subs) if isinstance(raw_subs, list) else []
        subs.reverse()
        return {
            "id": str(row.get("id") or ""),
            "user_id": str(row.get("user_id") or ""),
            "question_id": str(row.get("question_id") or ""),
            "source": _normalize_doubt_source(row.get("source")),
            "source_label": str(row.get("source_label") or ""),
            "status": _normalize_doubt_status(row.get("status")),
            "solve_count": int(row.get("solve_count") or 0),
            "attempt_count": int(row.get("attempt_count") or 0),
            "is_solved": int(row.get("solve_count") or 0) > 0,
            "submissions": subs,
            "note": str(row.get("note") or ""),
            "created_at": str(row.get("created_at") or _utcnow_iso()),
            "updated_at": str(row.get("updated_at") or _utcnow_iso()),
            "resolved_at": str(row["resolved_at"]) if row.get("resolved_at") else None,
            "question": serialize_question_row(q_data) if q_data else None,
        }
    raw_subs = row.submissions_json or []
    subs = list(raw_subs) if isinstance(raw_subs, list) else []
    subs.reverse()
    return {
        "id": row.id,
        "user_id": row.user_id,
        "question_id": row.question_id,
        "source": _normalize_doubt_source(row.source),
        "source_label": row.source_label or "",
        "status": _normalize_doubt_status(row.status),
        "solve_count": int(row.solve_count or 0),
        "attempt_count": int(row.attempt_count or 0),
        "is_solved": int(row.solve_count or 0) > 0,
        "submissions": subs,
        "note": row.note or "",
        "created_at": row.created_at.isoformat() if row.created_at else _utcnow_iso(),
        "updated_at": row.updated_at.isoformat() if row.updated_at else _utcnow_iso(),
        "resolved_at": row.resolved_at.isoformat() if row.resolved_at else None,
        "question": serialize_question_row(question_row) if question_row else None,
    }


def _build_doubt_summary(items: list[dict[str, Any]]) -> dict[str, Any]:
    by_subject: dict[str, int] = {}
    by_chapter: dict[str, int] = {}
    by_topic: dict[str, int] = {}
    by_source: dict[str, int] = {"pyq": 0, "mock_test": 0, "friend_room": 0}
    by_status: dict[str, int] = {"unresolved": 0, "resolved": 0}
    by_solved: dict[str, int] = {"solved": 0, "unsolved": 0}
    chapters_by_subject: dict[str, dict[str, int]] = {}
    topics_by_chapter: dict[str, dict[str, int]] = {}

    for item in items:
        src = item.get("source") or "pyq"
        st = item.get("status") or "unresolved"
        is_solved = int(item.get("solve_count") or 0) > 0
        by_source[src] = by_source.get(src, 0) + 1
        by_status[st] = by_status.get(st, 0) + 1
        if is_solved:
            by_solved["solved"] += 1
        else:
            by_solved["unsolved"] += 1

        q = item.get("question")
        if not isinstance(q, dict):
            continue
        subj = str(q.get("subject") or "Unknown")
        chap = str(q.get("chapter") or "General")
        topic = str(q.get("topic") or "General")

        by_subject[subj] = by_subject.get(subj, 0) + 1
        by_chapter[chap] = by_chapter.get(chap, 0) + 1
        by_topic[topic] = by_topic.get(topic, 0) + 1

        subj_chaps = chapters_by_subject.setdefault(subj, {})
        subj_chaps[chap] = subj_chaps.get(chap, 0) + 1

        chap_topics = topics_by_chapter.setdefault(chap, {})
        chap_topics[topic] = chap_topics.get(topic, 0) + 1

    return {
        "total": len(items),
        "by_subject": by_subject,
        "by_chapter": by_chapter,
        "by_topic": by_topic,
        "by_source": by_source,
        "by_status": by_status,
        "by_solved": by_solved,
        "chapters_by_subject": chapters_by_subject,
        "topics_by_chapter": topics_by_chapter,
    }


def _filter_doubt_items(
    items: list[dict[str, Any]],
    *,
    subject: str | None = None,
    chapter: str | None = None,
    topic: str | None = None,
    source: str | None = None,
    status: str | None = None,
    solved: str | None = None,
    search: str | None = None,
) -> list[dict[str, Any]]:
    search_lower = (search or "").strip().lower()
    filtered: list[dict[str, Any]] = []
    for item in items:
        if source and item.get("source") != source:
            continue
        if status and item.get("status") != status:
            continue
        if solved == "solved" and int(item.get("solve_count") or 0) <= 0:
            continue
        if solved == "unsolved" and int(item.get("solve_count") or 0) > 0:
            continue
        q = item.get("question") or {}
        if subject and str(q.get("subject") or "").lower() != subject.lower():
            continue
        if chapter and str(q.get("chapter") or "").lower() != chapter.lower():
            continue
        if topic and str(q.get("topic") or "").lower() != topic.lower():
            continue
        if search_lower:
            haystack = " ".join(
                [
                    str(q.get("question_latex") or ""),
                    str(q.get("chapter") or ""),
                    str(q.get("topic") or ""),
                    str(item.get("note") or ""),
                    str(item.get("source_label") or ""),
                ]
            ).lower()
            if search_lower not in haystack:
                continue
        filtered.append(item)
    return filtered


def serialize_saved_video_row(row: SavedVideo | dict[str, Any]) -> dict[str, Any]:
    if isinstance(row, dict):
        upd = row.get("updated_at")
        completed = row.get("completed_video_ids") or []
        return {
            "item_id": str(row["item_id"]),
            "item_type": str(row.get("item_type") or "video"),
            "title": str(row.get("title") or ""),
            "channel_title": str(row.get("channel_title") or ""),
            "thumbnail_url": str(row.get("thumbnail_url") or ""),
            "duration_label": str(row.get("duration_label") or ""),
            "video_count": int(row.get("video_count") or 1),
            "completed_video_ids": [str(v) for v in completed] if isinstance(completed, list) else [],
            "last_video_id": row.get("last_video_id"),
            "last_video_title": row.get("last_video_title"),
            "watched_seconds": int(row.get("watched_seconds") or 0),
            "progress_percent": int(row.get("progress_percent") or 0),
            "is_saved": bool(row.get("is_saved", True)),
            "updated_at": str(upd or _utcnow_iso()),
        }
    return {
        "item_id": row.item_id,
        "item_type": row.item_type,
        "title": row.title,
        "channel_title": row.channel_title,
        "thumbnail_url": row.thumbnail_url,
        "duration_label": row.duration_label,
        "video_count": int(row.video_count or 1),
        "completed_video_ids": list(row.completed_video_ids or []),
        "last_video_id": row.last_video_id,
        "last_video_title": row.last_video_title,
        "watched_seconds": int(row.watched_seconds or 0),
        "progress_percent": int(row.progress_percent or 0),
        "is_saved": bool(row.is_saved),
        "updated_at": (
            row.updated_at.isoformat() if isinstance(row.updated_at, datetime) else str(row.updated_at)
        ),
    }


def serialize_question_row(row: Question | dict[str, Any]) -> dict[str, Any]:
    if isinstance(row, dict):
        return {
            "id": row["id"],
            "exam": row.get("exam") or "jee-main",
            "year": int(row["year"]),
            "shift": row["shift"],
            "subject": row["subject"],
            "chapter": row["chapter"],
            "topic": row["topic"],
            "question_type": row["question_type"],
            "question_latex": row["question_latex"],
            "options_json": row.get("options_json"),
            "correct_option": row["correct_option"],
            "video_url": row.get("video_url"),
            "source_tier": row.get("source_tier") or "clean_verified",
        }
    return {
        "id": row.id,
        "exam": row.exam,
        "year": row.year,
        "shift": row.shift,
        "subject": row.subject,
        "chapter": row.chapter,
        "topic": row.topic,
        "question_type": row.question_type,
        "question_latex": row.question_latex,
        "options_json": row.options_json,
        "correct_option": row.correct_option,
        "video_url": row.video_url,
        "source_tier": row.source_tier,
    }


def _build_question_summary_from_aggregates(
    exam: str,
    agg_rows: list[tuple[str, str, int, str, str, int]],
    topic_counts: dict[tuple[str, str], int],
) -> dict[str, Any]:
    total = 0
    by_subject: dict[str, int] = {}
    by_year: dict[str, int] = {}
    by_type: dict[str, int] = {}
    chapters_by_subject: dict[str, dict[str, int]] = {}
    details_acc: dict[str, dict[str, dict[str, Any]]] = {}

    for subj, chap, yr, qtype, tier, cnt in agg_rows:
        count = int(cnt)
        total += count
        yr_str = str(yr)

        by_subject[subj] = by_subject.get(subj, 0) + count
        by_year[yr_str] = by_year.get(yr_str, 0) + count
        by_type[qtype] = by_type.get(qtype, 0) + count

        subj_chaps = chapters_by_subject.setdefault(subj, {})
        subj_chaps[chap] = subj_chaps.get(chap, 0) + count

        entry = details_acc.setdefault(subj, {}).setdefault(
            chap,
            {
                "chapter": chap,
                "total": 0,
                "by_year": {},
                "by_type": {},
                "topics_count": topic_counts.get((subj, chap), 1),
                "verified_count": 0,
            },
        )
        entry["total"] += count
        entry["by_year"][yr_str] = entry["by_year"].get(yr_str, 0) + count
        entry["by_type"][qtype] = entry["by_type"].get(qtype, 0) + count
        if tier == "clean_verified":
            entry["verified_count"] += count

    chapter_details_by_subject: dict[str, list[dict[str, Any]]] = {}
    for subj, entries in sorted(details_acc.items()):
        formatted = [
            {
                "chapter": item["chapter"],
                "total": item["total"],
                "by_year": dict(sorted(item["by_year"].items(), reverse=True)),
                "by_type": item["by_type"],
                "topics_count": item["topics_count"],
                "verified_count": item["verified_count"],
            }
            for item in entries.values()
        ]
        formatted.sort(key=lambda item: (-int(item["total"]), str(item["chapter"]).lower()))
        chapter_details_by_subject[subj] = formatted

    return {
        "exam": exam,
        "total": total,
        "by_subject": by_subject,
        "by_year": dict(sorted(by_year.items(), reverse=True)),
        "by_type": by_type,
        "chapters_by_subject": {
            subj: dict(sorted(chaps.items())) for subj, chaps in sorted(chapters_by_subject.items())
        },
        "chapter_details_by_subject": chapter_details_by_subject,
        "table_ready": True,
    }


def _build_question_summary_from_rows(
    exam: str, meta_rows: list[dict[str, Any]]
) -> dict[str, Any]:
    grouped: dict[tuple[str, str, int, str, str], int] = {}
    topics_acc: dict[tuple[str, str], set[str]] = {}
    for row in meta_rows:
        subj = str(row.get("subject") or "Other")
        chap = str(row.get("chapter") or "General")
        yr = int(row.get("year") or 0)
        qtype = str(row.get("question_type") or "MCQ")
        tier = str(row.get("source_tier") or "clean_verified")
        topic = str(row.get("topic") or "General")
        key = (subj, chap, yr, qtype, tier)
        grouped[key] = grouped.get(key, 0) + 1
        topics_acc.setdefault((subj, chap), set()).add(topic)

    agg_rows = [(s, c, y, qt, tr, cnt) for (s, c, y, qt, tr), cnt in grouped.items()]
    topic_counts = {k: len(v) for k, v in topics_acc.items()}
    return _build_question_summary_from_aggregates(exam, agg_rows, topic_counts)


def serialize_user_row(row: User | dict[str, Any]) -> dict[str, Any]:
    if isinstance(row, dict):
        return {
            "id": row["id"],
            "email": row.get("email"),
            "name": row.get("name"),
            "picture": row.get("picture"),
            "phone": row.get("phone"),
            "phone_verified": bool(row.get("phone_verified", False)),
            "stream": row.get("stream"),
            "class_level": row.get("class_level"),
            "exam_year": row.get("exam_year"),
            "exams": row.get("exams") or [],
            "onboarding_completed": bool(row.get("onboarding_completed", False)),
        }
    return {
        "id": row.id,
        "email": row.email,
        "name": row.name,
        "picture": row.picture,
        "phone": row.phone,
        "phone_verified": row.phone_verified,
        "stream": row.stream,
        "class_level": row.class_level,
        "exam_year": row.exam_year,
        "exams": row.exams or [],
        "onboarding_completed": row.onboarding_completed,
    }


def _format_user_progress_payload(
    user_id: str,
    user_meta: dict[str, Any],
    attempt_rows: list[dict[str, Any]],
    history_rows: list[dict[str, Any]],
    today_key: str,
) -> dict[str, Any]:
    daily_history = (
        {str(k): int(v) for k, v in (user_meta.get("daily_history") or {}).items()}
        if isinstance(user_meta.get("daily_history"), dict)
        else {}
    )
    solved_today = int(daily_history.get(today_key, 0))
    daily_goal = max(5, min(200, int(user_meta.get("daily_goal") or DEFAULT_DAILY_GOAL)))
    streak_days = _compute_effective_streak(
        int(user_meta.get("streak_days") or 0),
        user_meta.get("last_streak_date"),
        today_key,
    )

    attempts_map: dict[str, dict[str, Any]] = {}
    bookmarks_map: dict[str, bool] = {}
    for item in attempt_rows:
        qid = str(item["question_id"])
        if item.get("is_bookmarked"):
            bookmarks_map[qid] = True
        if item.get("selected_answer") is not None:
            attempts_map[qid] = {
                "questionId": qid,
                "subject": item.get("subject") or "Physics",
                "chapter": item.get("chapter") or "General",
                "selectedAnswer": str(item["selected_answer"]),
                "isCorrect": bool(item.get("is_correct", False)),
                "updatedAt": str(item.get("updated_at") or _utcnow_iso()),
            }

    last_subj = user_meta.get("last_opened_subject")
    last_chap = user_meta.get("last_opened_chapter")
    last_opened = (
        {"subject": str(last_subj), "chapter": str(last_chap)}
        if last_subj and last_chap
        else None
    )

    test_history = [
        {
            "id": str(rec["id"]),
            "subject": str(rec["subject"]),
            "chapter": str(rec["chapter"]),
            "attemptedCount": int(rec["attempted_count"]),
            "correctCount": int(rec["correct_count"]),
            "totalCount": int(rec["total_count"]),
            "completedAt": str(rec["completed_at"]),
        }
        for rec in history_rows
    ]

    return {
        "user_id": user_id,
        "coins": int(user_meta.get("coins") or 0),
        "streak_days": streak_days,
        "last_streak_date": user_meta.get("last_streak_date"),
        "first_login_date": user_meta.get("first_login_date") or today_key,
        "last_active_date": user_meta.get("last_active_date"),
        "current_date": today_key,
        "solved_today": solved_today,
        "daily_goal": daily_goal,
        "daily_history": daily_history,
        "last_opened_chapter": last_opened,
        "attempts": attempts_map,
        "bookmarks": bookmarks_map,
        "test_history": test_history,
    }


def _prepare_sync_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    cleaned = raw_url.strip()
    if cleaned.startswith("postgres://"):
        cleaned = "postgresql+psycopg://" + cleaned[len("postgres://") :]
    elif cleaned.startswith("postgresql://"):
        cleaned = "postgresql+psycopg://" + cleaned[len("postgresql://") :]

    parts = urlsplit(cleaned)
    connect_args: dict[str, Any] = {}
    if cleaned.startswith("postgresql+psycopg://"):
        query = dict(parse_qsl(parts.query))
        host = (parts.hostname or "").lower()
        query.setdefault("connect_timeout", "3")
        if host and host not in ("localhost", "127.0.0.1"):
            query.setdefault("sslmode", "require")
        cleaned = urlunsplit((parts.scheme, parts.netloc, parts.path, urlencode(query), ""))

    return cleaned, connect_args


def _is_missing_relation_rest(resp: httpx.Response) -> bool:
    if resp.status_code == 404:
        return True
    if resp.status_code >= 400:
        body = resp.text
        return (
            "PGRST205" in body
            or "PGRST204" in body
            or "42703" in body
            or "Could not find" in body
        )
    return False


class _SupabaseRestAdapter:
    """Supabase PostgREST client over HTTPS port 443."""

    def __init__(self, url: str, service_key: str) -> None:
        self.base_url = url.rstrip("/")
        self.headers = {
            "apikey": service_key,
            "Authorization": f"Bearer {service_key}",
            "Content-Type": "application/json",
        }
        self.client = httpx.Client(timeout=10.0, headers=self.headers)

    def verify_tables(self) -> None:
        self.client.get(f"{self.base_url}/rest/v1/rankup_users?select=id&limit=1").raise_for_status()
        self.client.get(
            f"{self.base_url}/rest/v1/rankup_otp_codes?select=phone&limit=1"
        ).raise_for_status()

    def close(self) -> None:
        self.client.close()

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_users",
            params={"id": f"eq.{user_id}", "select": _USER_PUBLIC_COLUMNS, "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json()
        return serialize_user_row(rows[0]) if rows else None

    def upsert_google_user_with_status(
        self, google_sub: str, email: str, name: str, picture: str | None
    ) -> tuple[dict[str, Any], bool]:
        # Single OR query replaces 2 sequential lookups.
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_users",
            params={
                "or": f"(google_sub.eq.{google_sub},email.eq.{email})",
                "select": f"{_USER_PUBLIC_COLUMNS},google_sub",
                "limit": "2",
            },
        )
        resp.raise_for_status()
        matches = resp.json()
        existing = next((r for r in matches if r.get("google_sub") == google_sub), None) or (
            matches[0] if matches else None
        )

        is_first_google_login = (existing is None) or (not existing.get("google_sub"))
        now_iso = _utcnow_iso()
        if existing:
            patch_data: dict[str, Any] = {
                "google_sub": google_sub,
                "email": email,
                "picture": picture,
                "updated_at": now_iso,
            }
            if not existing.get("name"):
                patch_data["name"] = name
            patch_resp = self.client.patch(
                f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(existing['id'], safe='')}",
                json=patch_data,
                headers={"Prefer": "return=representation"},
            )
            patch_resp.raise_for_status()
            return serialize_user_row(patch_resp.json()[0]), is_first_google_login

        new_row = {
            "id": str(uuid.uuid4()),
            "google_sub": google_sub,
            "email": email,
            "name": name,
            "picture": picture,
            "phone_verified": False,
            "onboarding_completed": False,
            "created_at": now_iso,
            "updated_at": now_iso,
        }
        create_resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_users",
            json=new_row,
            headers={"Prefer": "return=representation"},
        )
        create_resp.raise_for_status()
        return serialize_user_row(create_resp.json()[0]), True

    def link_verified_phone(
        self, full_phone: str, active_user_id: str | None
    ) -> dict[str, Any]:
        now_iso = _utcnow_iso()
        if active_user_id:
            resp = self.client.get(
                f"{self.base_url}/rest/v1/rankup_users",
                params={
                    "or": f"(id.eq.{active_user_id},phone.eq.{full_phone})",
                    "select": f"{_USER_PUBLIC_COLUMNS},google_sub",
                    "limit": "2",
                },
            )
        else:
            resp = self.client.get(
                f"{self.base_url}/rest/v1/rankup_users",
                params={
                    "phone": f"eq.{full_phone}",
                    "select": f"{_USER_PUBLIC_COLUMNS},google_sub",
                    "limit": "1",
                },
            )
        resp.raise_for_status()
        rows = resp.json()
        current_user = (
            next((r for r in rows if r.get("id") == active_user_id), None)
            if active_user_id
            else None
        )
        phone_user = next((r for r in rows if r.get("phone") == full_phone), None)

        if current_user:
            if (
                phone_user
                and phone_user["id"] != current_user["id"]
                and not phone_user.get("google_sub")
            ):
                self.client.delete(
                    f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(phone_user['id'], safe='')}"
                ).raise_for_status()
            patch_resp = self.client.patch(
                f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(current_user['id'], safe='')}",
                json={
                    "phone": full_phone,
                    "phone_verified": True,
                    "updated_at": now_iso,
                },
                headers={"Prefer": "return=representation"},
            )
            patch_resp.raise_for_status()
            return serialize_user_row(patch_resp.json()[0])

        if phone_user:
            patch_resp = self.client.patch(
                f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(phone_user['id'], safe='')}",
                json={"phone_verified": True, "updated_at": now_iso},
                headers={"Prefer": "return=representation"},
            )
            patch_resp.raise_for_status()
            return serialize_user_row(patch_resp.json()[0])

        create_resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_users",
            json={
                "id": str(uuid.uuid4()),
                "phone": full_phone,
                "phone_verified": True,
                "onboarding_completed": False,
                "created_at": now_iso,
                "updated_at": now_iso,
            },
            headers={"Prefer": "return=representation"},
        )
        create_resp.raise_for_status()
        return serialize_user_row(create_resp.json()[0])

    def update_user_profile(
        self,
        user_id: str,
        name: str,
        stream: str,
        class_level: str,
        exam_year: str,
        exams: list[str],
    ) -> dict[str, Any] | None:
        resp = self.client.patch(
            f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(user_id, safe='')}",
            json={
                "name": name,
                "stream": stream,
                "class_level": class_level,
                "exam_year": exam_year,
                "exams": exams,
                "onboarding_completed": True,
                "updated_at": _utcnow_iso(),
            },
            headers={"Prefer": "return=representation"},
        )
        resp.raise_for_status()
        rows = resp.json()
        return serialize_user_row(rows[0]) if rows else None

    def get_otp(self, full_phone: str) -> dict[str, Any] | None:
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_otp_codes",
            params={
                "phone": f"eq.{full_phone}",
                "select": "phone,otp_hash,expires_at,sent_at,attempts",
                "limit": "1",
            },
        )
        resp.raise_for_status()
        rows = resp.json()
        return rows[0] if rows else None

    def upsert_otp(
        self, full_phone: str, otp_hash: str, expires_at: float, sent_at: float
    ) -> None:
        resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_otp_codes?on_conflict=phone",
            json={
                "phone": full_phone,
                "otp_hash": otp_hash,
                "expires_at": expires_at,
                "sent_at": sent_at,
                "attempts": 0,
            },
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        )
        resp.raise_for_status()

    def set_otp_attempts(self, full_phone: str, attempts: int) -> None:
        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_otp_codes?phone=eq.{quote(full_phone, safe='')}",
            json={"attempts": attempts},
        ).raise_for_status()

    def delete_otp(self, full_phone: str) -> None:
        self.client.delete(
            f"{self.base_url}/rest/v1/rankup_otp_codes?phone=eq.{quote(full_phone, safe='')}"
        ).raise_for_status()

    def questions_table_exists(self) -> bool:
        resp = self.client.get(f"{self.base_url}/rest/v1/rankup_questions?select=id&limit=1")
        if _is_missing_relation_rest(resp):
            return False
        resp.raise_for_status()
        return True

    def upsert_questions(self, rows: list[dict[str, Any]], batch_size: int = 100) -> int:
        if not rows:
            return 0
        now_iso = _utcnow_iso()
        total_sent = 0
        for start in range(0, len(rows), batch_size):
            chunk = [
                {
                    "id": item["id"],
                    "exam": item.get("exam") or "jee-main",
                    "year": int(item["year"]),
                    "shift": item["shift"],
                    "subject": item["subject"],
                    "chapter": item["chapter"],
                    "topic": item["topic"],
                    "question_type": item["question_type"],
                    "question_latex": item["question_latex"],
                    "options_json": item.get("options_json"),
                    "correct_option": item["correct_option"],
                    "video_url": item.get("video_url"),
                    "source_tier": item.get("source_tier") or "clean_verified",
                    "created_at": item.get("created_at") or now_iso,
                }
                for item in rows[start : start + batch_size]
            ]
            resp = self.client.post(
                f"{self.base_url}/rest/v1/rankup_questions?on_conflict=id",
                json=chunk,
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            )
            resp.raise_for_status()
            total_sent += len(chunk)
        return total_sent

    def count_questions(self, exam: str | None = None) -> int:
        params: dict[str, str] = {"select": "id", "limit": "1"}
        if exam:
            params["exam"] = f"eq.{exam}"
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params=params,
            headers={"Prefer": "count=exact"},
        )
        if _is_missing_relation_rest(resp):
            return 0
        resp.raise_for_status()
        content_range = resp.headers.get("Content-Range", "")
        if "/" in content_range:
            total_str = content_range.split("/", 1)[1].strip()
            if total_str.isdigit():
                return int(total_str)
        return len(resp.json())

    def get_question_summary(self, exam: str = "jee-main") -> dict[str, Any]:
        rows: list[dict[str, Any]] = []
        offset = 0
        page_size = 1000
        while True:
            params: dict[str, str] = {
                "select": "subject,chapter,topic,year,question_type,source_tier",
                "order": "subject.asc,year.desc",
                "limit": str(page_size),
                "offset": str(offset),
            }
            if exam:
                params["exam"] = f"eq.{exam}"
            resp = self.client.get(f"{self.base_url}/rest/v1/rankup_questions", params=params)
            if _is_missing_relation_rest(resp):
                return {
                    "exam": exam,
                    "total": 0,
                    "by_subject": {},
                    "by_year": {},
                    "by_type": {},
                    "chapters_by_subject": {},
                    "chapter_details_by_subject": {},
                    "table_ready": False,
                }
            resp.raise_for_status()
            batch = resp.json()
            if not batch:
                break
            rows.extend(batch)
            if len(batch) < page_size:
                break
            offset += page_size
        return _build_question_summary_from_rows(exam, rows)

    def list_questions(
        self,
        exam: str = "jee-main",
        subject: str | None = None,
        chapter: str | None = None,
        year: int | None = None,
        question_type: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any] | None:
        params: dict[str, str] = {
            "select": "id,exam,year,shift,subject,chapter,topic,question_type,question_latex,options_json,correct_option,video_url,source_tier",
            "exam": f"eq.{exam}",
            "order": "year.desc,subject.asc,id.asc",
            "limit": str(limit),
            "offset": str(offset),
        }
        if subject:
            params["subject"] = f"eq.{subject}"
        if chapter:
            params["chapter"] = f"eq.{chapter}"
        if year is not None:
            params["year"] = f"eq.{year}"
        if question_type:
            params["question_type"] = f"eq.{question_type}"

        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params=params,
            headers={"Prefer": "count=exact"},
        )
        if _is_missing_relation_rest(resp):
            return None
        resp.raise_for_status()
        content_range = resp.headers.get("Content-Range", "")
        total = None
        if "/" in content_range:
            total_str = content_range.split("/", 1)[1].strip()
            if total_str.isdigit():
                total = int(total_str)
        items = [serialize_question_row(row) for row in resp.json()]
        return {
            "items": items,
            "total": total if total is not None else len(items),
            "limit": limit,
            "offset": offset,
        }

    def _ensure_progress_user(self, user_id: str, today_key: str) -> dict[str, Any]:
        user_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_users",
            params={"id": f"eq.{user_id}", "select": _USER_PROGRESS_COLUMNS, "limit": "1"},
        )
        if _is_missing_relation_rest(user_resp):
            raise ProgressSchemaNotReadyError(
                "Progress columns on rankup_users are missing in Supabase. Run Backend/schema.sql."
            )
        user_resp.raise_for_status()
        rows = user_resp.json()
        if rows:
            return rows[0]

        now_iso = _utcnow_iso()
        new_guest = {
            "id": user_id,
            "phone_verified": False,
            "onboarding_completed": False,
            "coins": 0,
            "streak_days": 0,
            "first_login_date": today_key,
            "daily_goal": DEFAULT_DAILY_GOAL,
            "daily_history": {},
            "created_at": now_iso,
            "updated_at": now_iso,
        }
        create_resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_users?on_conflict=id",
            json=new_guest,
            headers={"Prefer": "resolution=ignore-duplicates,return=representation"},
        )
        if _is_missing_relation_rest(create_resp):
            raise ProgressSchemaNotReadyError(
                "Progress schema is missing in Supabase. Run Backend/schema.sql."
            )
        create_resp.raise_for_status()
        created = create_resp.json()
        if created:
            return created[0]
        retry = self.client.get(
            f"{self.base_url}/rest/v1/rankup_users",
            params={"id": f"eq.{user_id}", "select": _USER_PROGRESS_COLUMNS, "limit": "1"},
        )
        retry.raise_for_status()
        return retry.json()[0]

    def get_user_progress(self, user_id: str, today_key: str) -> dict[str, Any]:
        user_meta = self._ensure_progress_user(user_id, today_key)

        # Single embedded JOIN fetches all attempts + question subject/chapter without N+1 calls.
        attempts_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_user_attempts",
            params={
                "user_id": f"eq.{user_id}",
                "select": "question_id,selected_answer,is_correct,is_bookmarked,attempted_at,updated_at,rankup_questions(subject,chapter)",
            },
        )
        if _is_missing_relation_rest(attempts_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_user_attempts table is missing in Supabase. Run Backend/schema.sql."
            )
        attempts_resp.raise_for_status()
        attempt_rows = []
        for raw in attempts_resp.json():
            joined_q = raw.get("rankup_questions") or {}
            attempt_rows.append(
                {
                    "question_id": raw["question_id"],
                    "subject": joined_q.get("subject"),
                    "chapter": joined_q.get("chapter"),
                    "selected_answer": raw.get("selected_answer"),
                    "is_correct": raw.get("is_correct", False),
                    "is_bookmarked": raw.get("is_bookmarked", False),
                    "updated_at": raw.get("updated_at"),
                }
            )

        hist_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_test_history",
            params={
                "user_id": f"eq.{user_id}",
                "select": "id,subject,chapter,attempted_count,correct_count,total_count,completed_at",
                "order": "completed_at.desc",
                "limit": "20",
            },
        )
        if _is_missing_relation_rest(hist_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_test_history table is missing in Supabase. Run Backend/schema.sql."
            )
        hist_resp.raise_for_status()

        return _format_user_progress_payload(
            user_id=user_id,
            user_meta=user_meta,
            attempt_rows=attempt_rows,
            history_rows=hist_resp.json(),
            today_key=today_key,
        )

    def record_question_attempt(
        self,
        user_id: str,
        question_id: str,
        selected_answer: str,
        today_key: str,
    ) -> dict[str, Any]:
        user_meta = self._ensure_progress_user(user_id, today_key)

        q_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={
                "id": f"eq.{question_id}",
                "select": "id,subject,chapter,correct_option",
                "limit": "1",
            },
        )
        q_resp.raise_for_status()
        q_rows = q_resp.json()
        if not q_rows:
            raise ValueError(f"Question '{question_id}' not found.")
        q_row = q_rows[0]

        cleaned_answer = selected_answer.strip()
        is_correct = cleaned_answer.lower() == str(q_row["correct_option"]).strip().lower()

        prev_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_user_attempts",
            params={
                "user_id": f"eq.{user_id}",
                "question_id": f"eq.{question_id}",
                "select": "is_correct,is_bookmarked",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(prev_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_user_attempts table is missing in Supabase. Run Backend/schema.sql."
            )
        prev_resp.raise_for_status()
        prev_rows = prev_resp.json()
        was_already_correct = bool(prev_rows and prev_rows[0].get("is_correct"))
        is_bookmarked = bool(prev_rows and prev_rows[0].get("is_bookmarked"))

        now_iso = _utcnow_iso()
        upsert_attempt = self.client.post(
            f"{self.base_url}/rest/v1/rankup_user_attempts?on_conflict=user_id,question_id",
            json={
                "user_id": user_id,
                "question_id": question_id,
                "selected_answer": cleaned_answer,
                "is_correct": is_correct,
                "is_bookmarked": is_bookmarked,
                "attempted_at": now_iso,
                "updated_at": now_iso,
            },
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        )
        upsert_attempt.raise_for_status()

        award_correct = is_correct and (not was_already_correct)
        updates, coins_awarded, streak_increased = _compute_next_progress_fields(
            user_meta, today_key, award_correct_solve=award_correct
        )
        updates["last_opened_subject"] = q_row["subject"]
        updates["last_opened_chapter"] = q_row["chapter"]
        updates["updated_at"] = now_iso

        patch_user = self.client.patch(
            f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(user_id, safe='')}",
            json=updates,
            headers={"Prefer": "return=minimal"},
        )
        patch_user.raise_for_status()

        return {
            "attempt": {
                "questionId": question_id,
                "subject": q_row["subject"],
                "chapter": q_row["chapter"],
                "selectedAnswer": cleaned_answer,
                "isCorrect": is_correct,
                "updatedAt": now_iso,
            },
            "is_correct": is_correct,
            "correct_option": str(q_row["correct_option"]),
            "coins_awarded": coins_awarded,
            "streak_increased": streak_increased,
            "progress": self.get_user_progress(user_id, today_key),
        }

    def toggle_bookmark(self, user_id: str, question_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        prev_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_user_attempts",
            params={
                "user_id": f"eq.{user_id}",
                "question_id": f"eq.{question_id}",
                "select": "selected_answer,is_correct,is_bookmarked,attempted_at",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(prev_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_user_attempts table is missing in Supabase. Run Backend/schema.sql."
            )
        prev_resp.raise_for_status()
        prev_rows = prev_resp.json()
        prev = prev_rows[0] if prev_rows else {}
        next_bookmarked = not bool(prev.get("is_bookmarked", False))
        now_iso = _utcnow_iso()

        self.client.post(
            f"{self.base_url}/rest/v1/rankup_user_attempts?on_conflict=user_id,question_id",
            json={
                "user_id": user_id,
                "question_id": question_id,
                "selected_answer": prev.get("selected_answer"),
                "is_correct": bool(prev.get("is_correct", False)),
                "is_bookmarked": next_bookmarked,
                "attempted_at": prev.get("attempted_at"),
                "updated_at": now_iso,
            },
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        ).raise_for_status()

        return {"bookmarked": next_bookmarked, "progress": self.get_user_progress(user_id, today_key)}

    def update_daily_goal_target(
        self, user_id: str, daily_goal: int, today_key: str
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        safe_goal = max(5, min(200, int(daily_goal)))
        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(user_id, safe='')}",
            json={"daily_goal": safe_goal, "updated_at": _utcnow_iso()},
            headers={"Prefer": "return=minimal"},
        ).raise_for_status()
        return self.get_user_progress(user_id, today_key)

    def update_last_opened_chapter(
        self, user_id: str, subject: str, chapter: str, today_key: str
    ) -> None:
        self._ensure_progress_user(user_id, today_key)
        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_users?id=eq.{quote(user_id, safe='')}",
            json={
                "last_opened_subject": subject,
                "last_opened_chapter": chapter,
                "updated_at": _utcnow_iso(),
            },
            headers={"Prefer": "return=minimal"},
        ).raise_for_status()

    def record_test_history(
        self,
        user_id: str,
        subject: str,
        chapter: str,
        attempted_count: int,
        correct_count: int,
        total_count: int,
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_test_history",
            json={
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "subject": subject,
                "chapter": chapter,
                "attempted_count": attempted_count,
                "correct_count": correct_count,
                "total_count": total_count,
                "completed_at": _utcnow_iso(),
            },
            headers={"Prefer": "return=minimal"},
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_test_history table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        return self.get_user_progress(user_id, today_key)

    def list_saved_videos(self, user_id: str) -> list[dict[str, Any]]:
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_saved_videos",
            params={
                "user_id": f"eq.{user_id}",
                "select": "item_id,item_type,title,channel_title,thumbnail_url,duration_label,video_count,completed_video_ids,last_video_id,last_video_title,watched_seconds,progress_percent,is_saved,updated_at",
                "order": "updated_at.desc",
                "limit": "100",
            },
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_saved_videos table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        return [serialize_saved_video_row(row) for row in (resp.json() or [])]

    def save_video_item(
        self,
        user_id: str,
        item_id: str,
        item_type: str,
        title: str,
        channel_title: str,
        thumbnail_url: str,
        duration_label: str,
        video_count: int,
        is_saved: bool,
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        existing_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_saved_videos",
            params={
                "user_id": f"eq.{user_id}",
                "item_id": f"eq.{item_id}",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(existing_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_saved_videos table is missing in Supabase. Run Backend/schema.sql."
            )
        existing_resp.raise_for_status()
        existing_rows = existing_resp.json() or []
        existing = existing_rows[0] if existing_rows else None

        payload = {
            "user_id": user_id,
            "item_id": item_id,
            "item_type": item_type,
            "title": title,
            "channel_title": channel_title,
            "thumbnail_url": thumbnail_url,
            "duration_label": duration_label,
            "video_count": max(1, int(video_count or 1)),
            "completed_video_ids": (existing or {}).get("completed_video_ids") or [],
            "last_video_id": (existing or {}).get("last_video_id"),
            "last_video_title": (existing or {}).get("last_video_title"),
            "watched_seconds": int((existing or {}).get("watched_seconds") or 0),
            "progress_percent": int((existing or {}).get("progress_percent") or 0),
            "is_saved": bool(is_saved),
            "updated_at": _utcnow_iso(),
        }
        up = self.client.post(
            f"{self.base_url}/rest/v1/rankup_saved_videos",
            params={"on_conflict": "user_id,item_id"},
            json=payload,
            headers={"Prefer": "resolution=merge-duplicates,return=representation"},
        )
        if _is_missing_relation_rest(up):
            raise ProgressSchemaNotReadyError(
                "rankup_saved_videos table is missing in Supabase. Run Backend/schema.sql."
            )
        up.raise_for_status()
        rows = up.json() or [payload]
        return serialize_saved_video_row(rows[0])

    def list_doubt_queue(
        self,
        user_id: str,
        today_key: str,
        *,
        order: str = "fifo",
        subject: str | None = None,
        chapter: str | None = None,
        topic: str | None = None,
        source: str | None = None,
        status: str | None = None,
        solved: str | None = None,
        search: str | None = None,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        sort_dir = "created_at.asc" if order.lower() == "fifo" else "created_at.desc"
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={
                "user_id": f"eq.{user_id}",
                "select": "*",
                "order": sort_dir,
                "limit": "500",
            },
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        doubt_rows = resp.json() or []
        q_ids = [str(r["question_id"]) for r in doubt_rows if r.get("question_id")]
        q_map: dict[str, dict[str, Any]] = {}
        if q_ids:
            q_resp = self.client.get(
                f"{self.base_url}/rest/v1/rankup_questions",
                params={"id": f"in.({','.join(q_ids)})", "select": "*"},
            )
            if q_resp.status_code == 200:
                for q_row in q_resp.json() or []:
                    q_map[str(q_row["id"])] = q_row

        all_items = [
            serialize_doubt_item(r, q_map.get(str(r.get("question_id"))))
            for r in doubt_rows
            if str(r.get("question_id")) in q_map
        ]
        summary = _build_doubt_summary(all_items)
        filtered = _filter_doubt_items(
            all_items,
            subject=subject,
            chapter=chapter,
            topic=topic,
            source=source,
            status=status,
            solved=solved,
            search=search,
        )
        return {"items": filtered, "summary": summary, "total": len(filtered)}

    def add_doubt_item(
        self,
        user_id: str,
        question_id: str,
        today_key: str,
        *,
        source: str = "pyq",
        source_label: str = "",
        note: str = "",
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        q_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"id": f"eq.{question_id}", "select": "*", "limit": "1"},
        )
        q_resp.raise_for_status()
        q_rows = q_resp.json() or []
        if not q_rows:
            raise ValueError(f"Question '{question_id}' not found")

        existing_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={
                "user_id": f"eq.{user_id}",
                "question_id": f"eq.{question_id}",
                "select": "*",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(existing_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        existing_resp.raise_for_status()
        existing_rows = existing_resp.json() or []
        existing = existing_rows[0] if existing_rows else {}

        now_iso = _utcnow_iso()
        payload = {
            "id": str(existing.get("id") or uuid.uuid4()),
            "user_id": user_id,
            "question_id": question_id,
            "source": _normalize_doubt_source(source or existing.get("source")),
            "source_label": (source_label or existing.get("source_label") or "")[:128],
            "status": existing.get("status") or "unresolved",
            "solve_count": int(existing.get("solve_count") or 0),
            "attempt_count": int(existing.get("attempt_count") or 0),
            "submissions_json": existing.get("submissions_json") or [],
            "note": note if note else str(existing.get("note") or ""),
            "created_at": existing.get("created_at") or now_iso,
            "updated_at": now_iso,
            "resolved_at": existing.get("resolved_at"),
        }
        up = self.client.post(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"on_conflict": "user_id,question_id"},
            json=payload,
            headers={"Prefer": "resolution=merge-duplicates,return=representation"},
        )
        up.raise_for_status()
        rows = up.json() or [payload]
        return serialize_doubt_item(rows[0], q_rows[0])

    def update_doubt_item(
        self,
        user_id: str,
        question_id: str,
        today_key: str,
        *,
        status: str | None = None,
        note: str | None = None,
        increment_solve: bool = False,
        selected_answer: str | None = None,
        is_correct: bool | None = None,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        existing_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={
                "user_id": f"eq.{user_id}",
                "question_id": f"eq.{question_id}",
                "select": "*",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(existing_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        existing_resp.raise_for_status()
        rows = existing_resp.json() or []
        if not rows:
            raise ValueError("Doubt item not found")

        current = rows[0]
        now_iso = _utcnow_iso()
        next_solve_count = int(current.get("solve_count") or 0)
        next_attempt_count = int(current.get("attempt_count") or 0)
        subs = list(current.get("submissions_json") or [])

        patch_data: dict[str, Any] = {"updated_at": now_iso}
        if selected_answer is not None and is_correct is not None:
            next_attempt_count += 1
            if is_correct:
                next_solve_count += 1
            subs.append(
                {
                    "attempt_no": next_attempt_count,
                    "selected_answer": selected_answer,
                    "is_correct": bool(is_correct),
                    "submitted_at": now_iso,
                }
            )
            patch_data["attempt_count"] = next_attempt_count
            patch_data["solve_count"] = next_solve_count
            patch_data["submissions_json"] = subs
        elif increment_solve:
            next_solve_count += 1
            patch_data["solve_count"] = next_solve_count

        if status is not None:
            norm_status = _normalize_doubt_status(status)
            if norm_status == "resolved" and next_solve_count <= 0:
                raise ValueError("Solve the question at least once before marking it resolved")
            patch_data["status"] = norm_status
            patch_data["resolved_at"] = now_iso if norm_status == "resolved" else None
        if note is not None:
            patch_data["note"] = note

        upd = self.client.patch(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"user_id": f"eq.{user_id}", "question_id": f"eq.{question_id}"},
            json=patch_data,
            headers={"Prefer": "return=representation"},
        )
        upd.raise_for_status()
        updated = (upd.json() or [rows[0]])[0]

        q_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"id": f"eq.{question_id}", "select": "*", "limit": "1"},
        )
        q_row = (q_resp.json() or [None])[0] if q_resp.status_code == 200 else None
        return serialize_doubt_item(updated, q_row)

    def delete_doubt_item(self, user_id: str, question_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.delete(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"user_id": f"eq.{user_id}", "question_id": f"eq.{question_id}"},
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        return {"deleted": True, "question_id": question_id}

    def _rest_load_question_pool(self, exam: str = "jee-main") -> list[dict[str, Any]]:
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"exam": f"eq.{exam}", "select": "*", "limit": "5000"},
        )
        resp.raise_for_status()
        return [serialize_question_row(r) for r in (resp.json() or [])]

    def _rest_load_questions_by_ids(self, q_ids: list[str]) -> list[dict[str, Any]]:
        if not q_ids:
            return []
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"id": f"in.({','.join(q_ids)})", "select": "*"},
        )
        resp.raise_for_status()
        by_id = {str(r["id"]): serialize_question_row(r) for r in (resp.json() or [])}
        return [by_id[qid] for qid in q_ids if qid in by_id]

    def _rest_load_user_filter_sets(self, user_id: str) -> tuple[set[str], set[str], set[str]]:
        att_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_user_attempts",
            params={"user_id": f"eq.{user_id}", "select": "question_id,is_correct,attempted_at"},
        )
        attempted_ids: set[str] = set()
        wrong_ids: set[str] = set()
        if att_resp.status_code == 200:
            for r in att_resp.json() or []:
                if r.get("attempted_at"):
                    qid = str(r["question_id"])
                    attempted_ids.add(qid)
                    if not r.get("is_correct"):
                        wrong_ids.add(qid)

        dq_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"user_id": f"eq.{user_id}", "status": "eq.unresolved", "select": "question_id"},
        )
        doubt_ids: set[str] = set()
        if dq_resp.status_code == 200:
            for r in dq_resp.json() or []:
                doubt_ids.add(str(r["question_id"]))
        return attempted_ids, wrong_ids, doubt_ids

    def get_question_by_id(self, question_id: str) -> dict[str, Any] | None:
        rows = self._rest_load_questions_by_ids([question_id])
        return rows[0] if rows else None

    def create_mock_test(
        self, user_id: str, config: dict[str, Any], title: str, today_key: str
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        pool = self._rest_load_question_pool(str(config.get("exam") or "jee-main"))
        attempted_ids, wrong_ids, doubt_ids = self._rest_load_user_filter_sets(user_id)
        questions = _select_mock_questions_from_pool(
            pool, config=config, attempted_ids=attempted_ids, wrong_ids=wrong_ids, doubt_ids=doubt_ids
        )
        if not questions:
            raise ValueError("No questions matched your mock test filters.")

        duration_seconds = int(
            _compute_mock_duration_seconds(
                len(questions), config.get("subjects"), str(config.get("pace") or "standard")
            )
            if config.get("auto_count", True) or not config.get("duration_seconds")
            else config["duration_seconds"]
        )
        positive_marks = int(config.get("positive_marks") or 4)
        now_iso = _utcnow_iso()
        payload = {
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "title": (title or "Custom Mock Test")[:160],
            "mode": "solo",
            "room_id": None,
            "config_json": config,
            "question_ids_json": [str(q["id"]) for q in questions],
            "answers_json": {},
            "duration_seconds": duration_seconds,
            "time_taken_seconds": 0,
            "score": 0,
            "max_score": len(questions) * positive_marks,
            "correct_count": 0,
            "wrong_count": 0,
            "unattempted_count": len(questions),
            "status": "in_progress",
            "started_at": now_iso,
        }
        resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            json=payload,
            headers={"Prefer": "return=representation"},
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_mock_tests table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        row = (resp.json() or [payload])[0]
        return serialize_mock_test(row, questions)

    def get_mock_test(self, user_id: str, test_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={"id": f"eq.{test_id}", "user_id": f"eq.{user_id}", "select": "*", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json() or []
        if not rows:
            raise ValueError("Mock test not found")
        row = rows[0]
        questions = self._rest_load_questions_by_ids(list(row.get("question_ids_json") or []))
        return serialize_mock_test(row, questions)

    def submit_mock_test(
        self,
        user_id: str,
        test_id: str,
        answers: dict[str, str],
        time_taken_seconds: int,
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={"id": f"eq.{test_id}", "user_id": f"eq.{user_id}", "select": "*", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json() or []
        if not rows:
            raise ValueError("Mock test not found")
        row = rows[0]
        questions = self._rest_load_questions_by_ids(list(row.get("question_ids_json") or []))
        cfg = row.get("config_json") or {}
        pos = int(cfg.get("positive_marks") or 4)
        neg = int(cfg.get("negative_marks") if cfg.get("negative_marks") is not None else 1)
        graded = _grade_mock_answers(questions, answers, pos, neg)

        now_iso = _utcnow_iso()
        patch = {
            "answers_json": answers,
            "time_taken_seconds": max(0, int(time_taken_seconds)),
            "score": graded["score"],
            "max_score": graded["max_score"],
            "correct_count": graded["correct_count"],
            "wrong_count": graded["wrong_count"],
            "unattempted_count": graded["unattempted_count"],
            "status": "submitted",
            "submitted_at": now_iso,
        }
        upd = self.client.patch(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={"id": f"eq.{test_id}", "user_id": f"eq.{user_id}"},
            json=patch,
            headers={"Prefer": "return=representation"},
        )
        upd.raise_for_status()
        updated = (upd.json() or [{**row, **patch}])[0]
        result = serialize_mock_test(updated, questions)
        result["by_subject"] = graded["by_subject"]
        return result

    def list_mock_history(self, user_id: str, today_key: str) -> list[dict[str, Any]]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={
                "user_id": f"eq.{user_id}",
                "select": "*",
                "order": "started_at.desc",
                "limit": "20",
            },
        )
        if _is_missing_relation_rest(resp):
            return []
        resp.raise_for_status()
        return [serialize_mock_test(r) for r in (resp.json() or [])]

    def create_mock_room(
        self,
        user_id: str,
        host_name: str,
        host_email: str,
        title: str,
        config: dict[str, Any],
        invite_emails: list[str],
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        pool = self._rest_load_question_pool(str(config.get("exam") or "jee-main"))
        attempted_ids, wrong_ids, doubt_ids = self._rest_load_user_filter_sets(user_id)
        questions = _select_mock_questions_from_pool(
            pool, config=config, attempted_ids=attempted_ids, wrong_ids=wrong_ids, doubt_ids=doubt_ids
        )
        if not questions:
            raise ValueError("No questions matched your mock room filters.")

        duration_seconds = int(
            _compute_mock_duration_seconds(
                len(questions), config.get("subjects"), str(config.get("pace") or "standard")
            )
            if config.get("auto_count", True) or not config.get("duration_seconds")
            else config["duration_seconds"]
        )
        room_id = str(uuid.uuid4())
        room_code = _generate_room_code()
        now_iso = _utcnow_iso()
        room_payload = {
            "id": room_id,
            "room_code": room_code,
            "host_user_id": user_id,
            "host_name": (host_name or "Host")[:120],
            "title": (title or "Friend Mock Room")[:160],
            "config_json": config,
            "question_ids_json": [str(q["id"]) for q in questions],
            "duration_seconds": duration_seconds,
            "status": "waiting",
            "started_at": None,
            "created_at": now_iso,
        }
        r_resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_mock_rooms",
            json=room_payload,
            headers={"Prefer": "return=representation"},
        )
        if _is_missing_relation_rest(r_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_mock_rooms table is missing in Supabase. Run Backend/schema.sql."
            )
        r_resp.raise_for_status()
        room_row = (r_resp.json() or [room_payload])[0]

        participants_rows = [
            {
                "room_id": room_id,
                "participant_key": user_id,
                "user_id": user_id,
                "email": host_email or "",
                "display_name": (host_name or "Host")[:120],
                "is_host": True,
                "invite_status": "joined",
                "answered_count": 0,
                "score": 0,
                "correct_count": 0,
                "wrong_count": 0,
                "time_taken_seconds": 0,
                "answers_json": {},
                "joined_at": now_iso,
            }
        ]
        for em in invite_emails:
            clean_em = em.strip().lower()
            if clean_em and clean_em != (host_email or "").strip().lower():
                participants_rows.append(
                    {
                        "room_id": room_id,
                        "participant_key": f"email:{clean_em}",
                        "user_id": None,
                        "email": clean_em,
                        "display_name": clean_em.split("@")[0][:120],
                        "is_host": False,
                        "invite_status": "invited",
                        "answered_count": 0,
                        "score": 0,
                        "correct_count": 0,
                        "wrong_count": 0,
                        "time_taken_seconds": 0,
                        "answers_json": {},
                        "joined_at": now_iso,
                    }
                )
        self.client.post(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants?on_conflict=room_id,participant_key",
            json=participants_rows,
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        ).raise_for_status()

        return serialize_mock_room(
            room_row,
            [serialize_mock_participant(p) for p in participants_rows],
            questions,
        )

    def get_mock_room(self, room_code: str, user_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        code = room_code.strip().upper()
        r_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_rooms",
            params={"room_code": f"eq.{code}", "select": "*", "limit": "1"},
        )
        r_resp.raise_for_status()
        rooms = r_resp.json() or []
        if not rooms:
            raise ValueError(f"Room '{code}' not found")
        room_row = rooms[0]

        p_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room_row['id']}", "select": "*", "order": "joined_at.asc"},
        )
        p_resp.raise_for_status()
        parts = [serialize_mock_participant(p) for p in (p_resp.json() or [])]

        include_questions = room_row.get("status") != "waiting" or room_row.get("host_user_id") == user_id
        questions = (
            self._rest_load_questions_by_ids(list(room_row.get("question_ids_json") or []))
            if include_questions
            else None
        )
        return serialize_mock_room(room_row, parts, questions)

    def join_mock_room(
        self, room_code: str, user_id: str, display_name: str, email: str, today_key: str
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        code = room_code.strip().upper()
        r_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_rooms",
            params={"room_code": f"eq.{code}", "select": "*", "limit": "1"},
        )
        r_resp.raise_for_status()
        rooms = r_resp.json() or []
        if not rooms:
            raise ValueError(f"Room '{code}' not found")
        room_row = rooms[0]
        room_id = str(room_row["id"])

        clean_email = (email or "").strip().lower()
        if clean_email:
            self.client.delete(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants",
                params={"room_id": f"eq.{room_id}", "participant_key": f"eq.email:{clean_email}"},
            )

        existing_p = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room_id}", "participant_key": f"eq.{user_id}", "limit": "1"},
        )
        if not (existing_p.json() or []):
            next_status = "in_progress" if room_row.get("status") == "active" else "joined"
            self.client.post(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants?on_conflict=room_id,participant_key",
                json={
                    "room_id": room_id,
                    "participant_key": user_id,
                    "user_id": user_id,
                    "email": clean_email,
                    "display_name": (display_name or "Friend")[:120],
                    "is_host": room_row.get("host_user_id") == user_id,
                    "invite_status": next_status,
                    "joined_at": _utcnow_iso(),
                },
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            ).raise_for_status()

        return self.get_mock_room(code, user_id, today_key)

    def invite_to_mock_room(
        self, room_code: str, host_user_id: str, emails: list[str], today_key: str
    ) -> dict[str, Any]:
        room = self.get_mock_room(room_code, host_user_id, today_key)
        if room["host_user_id"] != host_user_id:
            raise PermissionError("Only the room host can send invitations")
        now_iso = _utcnow_iso()
        rows = []
        for em in emails:
            clean_em = em.strip().lower()
            if clean_em:
                rows.append(
                    {
                        "room_id": room["id"],
                        "participant_key": f"email:{clean_em}",
                        "user_id": None,
                        "email": clean_em,
                        "display_name": clean_em.split("@")[0][:120],
                        "is_host": False,
                        "invite_status": "invited",
                        "joined_at": now_iso,
                    }
                )
        if rows:
            self.client.post(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants?on_conflict=room_id,participant_key",
                json=rows,
                headers={"Prefer": "resolution=ignore-duplicates,return=minimal"},
            ).raise_for_status()
        return self.get_mock_room(room_code, host_user_id, today_key)

    def start_mock_room(self, room_code: str, host_user_id: str, today_key: str) -> dict[str, Any]:
        room = self.get_mock_room(room_code, host_user_id, today_key)
        if room["host_user_id"] != host_user_id:
            raise PermissionError("Only the room host can start the mock test")
        if room["status"] == "waiting":
            self.client.patch(
                f"{self.base_url}/rest/v1/rankup_mock_rooms",
                params={"id": f"eq.{room['id']}"},
                json={"status": "active", "started_at": _utcnow_iso()},
            ).raise_for_status()
            self.client.patch(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants",
                params={"room_id": f"eq.{room['id']}", "invite_status": "eq.joined"},
                json={"invite_status": "in_progress"},
            ).raise_for_status()
        return self.get_mock_room(room_code, host_user_id, today_key)

    def update_mock_room_progress(
        self, room_code: str, user_id: str, answered_count: int, today_key: str
    ) -> dict[str, Any]:
        room = self.get_mock_room(room_code, user_id, today_key)
        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room['id']}", "participant_key": f"eq.{user_id}"},
            json={"answered_count": max(0, int(answered_count))},
        ).raise_for_status()
        return {"ok": True}

    def submit_mock_room(
        self,
        room_code: str,
        user_id: str,
        answers: dict[str, str],
        time_taken_seconds: int,
        today_key: str,
    ) -> dict[str, Any]:
        room = self.get_mock_room(room_code, user_id, today_key)
        questions = self._rest_load_questions_by_ids(list(room.get("question_ids") or []))
        cfg = room.get("config") or {}
        pos = int(cfg.get("positive_marks") or 4)
        neg = int(cfg.get("negative_marks") if cfg.get("negative_marks") is not None else 1)
        graded = _grade_mock_answers(questions, answers, pos, neg)
        answered_count = sum(1 for v in answers.values() if str(v or "").strip())

        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room['id']}", "participant_key": f"eq.{user_id}"},
            json={
                "invite_status": "submitted",
                "answered_count": answered_count,
                "score": graded["score"],
                "correct_count": graded["correct_count"],
                "wrong_count": graded["wrong_count"],
                "time_taken_seconds": max(0, int(time_taken_seconds)),
                "answers_json": answers,
                "submitted_at": _utcnow_iso(),
            },
        ).raise_for_status()
        updated_room = self.get_mock_room(room_code, user_id, today_key)
        updated_room["by_subject"] = graded["by_subject"]
        return updated_room

    def track_video_progress(
        self,
        user_id: str,
        item_id: str,
        item_type: str,
        title: str,
        channel_title: str,
        thumbnail_url: str,
        duration_label: str,
        video_count: int,
        last_video_id: str | None,
        last_video_title: str | None,
        watched_seconds: int,
        progress_percent: int,
        toggle_completed_video_id: str | None,
        mark_completed: bool | None,
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        existing_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_saved_videos",
            params={
                "user_id": f"eq.{user_id}",
                "item_id": f"eq.{item_id}",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(existing_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_saved_videos table is missing in Supabase. Run Backend/schema.sql."
            )
        existing_resp.raise_for_status()
        existing_rows = existing_resp.json() or []
        existing = existing_rows[0] if existing_rows else {}

        safe_count = max(1, int(video_count or existing.get("video_count") or 1))
        completed_list = list(existing.get("completed_video_ids") or [])
        if toggle_completed_video_id:
            if toggle_completed_video_id in completed_list:
                completed_list = [x for x in completed_list if x != toggle_completed_video_id]
            else:
                completed_list.append(toggle_completed_video_id)

        if mark_completed is True:
            target_vid = last_video_id or item_id
            if target_vid not in completed_list:
                completed_list.append(target_vid)
            next_pct = 100 if item_type == "video" else min(100, round((len(completed_list) / safe_count) * 100))
        elif mark_completed is False:
            target_vid = last_video_id or item_id
            completed_list = [x for x in completed_list if x != target_vid]
            next_pct = (
                0
                if item_type == "video"
                else min(100, round((len(completed_list) / safe_count) * 100))
            )
        elif item_type == "playlist":
            next_pct = max(
                int(progress_percent or 0),
                min(100, round((len(completed_list) / safe_count) * 100)),
            )
        else:
            prev_pct = int(existing.get("progress_percent") or 0)
            next_pct = max(prev_pct, max(0, min(100, int(progress_percent or 0))))
            if next_pct >= 90:
                next_pct = 100
                if item_id not in completed_list:
                    completed_list.append(item_id)

        payload = {
            "user_id": user_id,
            "item_id": item_id,
            "item_type": item_type,
            "title": title or str(existing.get("title") or ""),
            "channel_title": channel_title or str(existing.get("channel_title") or ""),
            "thumbnail_url": thumbnail_url or str(existing.get("thumbnail_url") or ""),
            "duration_label": duration_label or str(existing.get("duration_label") or ""),
            "video_count": safe_count,
            "completed_video_ids": completed_list,
            "last_video_id": last_video_id or existing.get("last_video_id"),
            "last_video_title": last_video_title or existing.get("last_video_title"),
            "watched_seconds": max(int(existing.get("watched_seconds") or 0), int(watched_seconds or 0)),
            "progress_percent": next_pct,
            "is_saved": bool(existing.get("is_saved", False)),
            "updated_at": _utcnow_iso(),
        }
        up = self.client.post(
            f"{self.base_url}/rest/v1/rankup_saved_videos",
            params={"on_conflict": "user_id,item_id"},
            json=payload,
            headers={"Prefer": "resolution=merge-duplicates,return=representation"},
        )
        if _is_missing_relation_rest(up):
            raise ProgressSchemaNotReadyError(
                "rankup_saved_videos table is missing in Supabase. Run Backend/schema.sql."
            )
        up.raise_for_status()
        rows = up.json() or [payload]
        return serialize_saved_video_row(rows[0])

    def list_doubt_queue(
        self,
        user_id: str,
        today_key: str,
        *,
        order: str = "fifo",
        subject: str | None = None,
        chapter: str | None = None,
        topic: str | None = None,
        source: str | None = None,
        status: str | None = None,
        solved: str | None = None,
        search: str | None = None,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        sort_dir = "created_at.asc" if order.lower() == "fifo" else "created_at.desc"
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={
                "user_id": f"eq.{user_id}",
                "select": "*",
                "order": sort_dir,
                "limit": "500",
            },
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        doubt_rows = resp.json() or []
        q_ids = [str(r["question_id"]) for r in doubt_rows if r.get("question_id")]
        q_map: dict[str, dict[str, Any]] = {}
        if q_ids:
            q_resp = self.client.get(
                f"{self.base_url}/rest/v1/rankup_questions",
                params={"id": f"in.({','.join(q_ids)})", "select": "*"},
            )
            if q_resp.status_code == 200:
                for q_row in q_resp.json() or []:
                    q_map[str(q_row["id"])] = q_row

        all_items = [
            serialize_doubt_item(r, q_map.get(str(r.get("question_id"))))
            for r in doubt_rows
            if str(r.get("question_id")) in q_map
        ]
        summary = _build_doubt_summary(all_items)
        filtered = _filter_doubt_items(
            all_items,
            subject=subject,
            chapter=chapter,
            topic=topic,
            source=source,
            status=status,
            solved=solved,
            search=search,
        )
        return {"items": filtered, "summary": summary, "total": len(filtered)}

    def add_doubt_item(
        self,
        user_id: str,
        question_id: str,
        today_key: str,
        *,
        source: str = "pyq",
        source_label: str = "",
        note: str = "",
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        q_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"id": f"eq.{question_id}", "select": "*", "limit": "1"},
        )
        q_resp.raise_for_status()
        q_rows = q_resp.json() or []
        if not q_rows:
            raise ValueError(f"Question '{question_id}' not found")

        existing_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={
                "user_id": f"eq.{user_id}",
                "question_id": f"eq.{question_id}",
                "select": "*",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(existing_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        existing_resp.raise_for_status()
        existing_rows = existing_resp.json() or []
        existing = existing_rows[0] if existing_rows else {}

        now_iso = _utcnow_iso()
        payload = {
            "id": str(existing.get("id") or uuid.uuid4()),
            "user_id": user_id,
            "question_id": question_id,
            "source": _normalize_doubt_source(source or existing.get("source")),
            "source_label": (source_label or existing.get("source_label") or "")[:128],
            "status": existing.get("status") or "unresolved",
            "solve_count": int(existing.get("solve_count") or 0),
            "attempt_count": int(existing.get("attempt_count") or 0),
            "submissions_json": existing.get("submissions_json") or [],
            "note": note if note else str(existing.get("note") or ""),
            "created_at": existing.get("created_at") or now_iso,
            "updated_at": now_iso,
            "resolved_at": existing.get("resolved_at"),
        }
        up = self.client.post(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"on_conflict": "user_id,question_id"},
            json=payload,
            headers={"Prefer": "resolution=merge-duplicates,return=representation"},
        )
        up.raise_for_status()
        rows = up.json() or [payload]
        return serialize_doubt_item(rows[0], q_rows[0])

    def update_doubt_item(
        self,
        user_id: str,
        question_id: str,
        today_key: str,
        *,
        status: str | None = None,
        note: str | None = None,
        increment_solve: bool = False,
        selected_answer: str | None = None,
        is_correct: bool | None = None,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        existing_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={
                "user_id": f"eq.{user_id}",
                "question_id": f"eq.{question_id}",
                "select": "*",
                "limit": "1",
            },
        )
        if _is_missing_relation_rest(existing_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        existing_resp.raise_for_status()
        rows = existing_resp.json() or []
        if not rows:
            raise ValueError("Doubt item not found")

        current = rows[0]
        now_iso = _utcnow_iso()
        next_solve_count = int(current.get("solve_count") or 0)
        next_attempt_count = int(current.get("attempt_count") or 0)
        subs = list(current.get("submissions_json") or [])

        patch_data: dict[str, Any] = {"updated_at": now_iso}
        if selected_answer is not None and is_correct is not None:
            next_attempt_count += 1
            if is_correct:
                next_solve_count += 1
            subs.append(
                {
                    "attempt_no": next_attempt_count,
                    "selected_answer": selected_answer,
                    "is_correct": bool(is_correct),
                    "submitted_at": now_iso,
                }
            )
            patch_data["attempt_count"] = next_attempt_count
            patch_data["solve_count"] = next_solve_count
            patch_data["submissions_json"] = subs
        elif increment_solve:
            next_solve_count += 1
            patch_data["solve_count"] = next_solve_count

        if status is not None:
            norm_status = _normalize_doubt_status(status)
            if norm_status == "resolved" and next_solve_count <= 0:
                raise ValueError("Solve the question at least once before marking it resolved")
            patch_data["status"] = norm_status
            patch_data["resolved_at"] = now_iso if norm_status == "resolved" else None
        if note is not None:
            patch_data["note"] = note

        upd = self.client.patch(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"user_id": f"eq.{user_id}", "question_id": f"eq.{question_id}"},
            json=patch_data,
            headers={"Prefer": "return=representation"},
        )
        upd.raise_for_status()
        updated = (upd.json() or [rows[0]])[0]

        q_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"id": f"eq.{question_id}", "select": "*", "limit": "1"},
        )
        q_row = (q_resp.json() or [None])[0] if q_resp.status_code == 200 else None
        return serialize_doubt_item(updated, q_row)

    def delete_doubt_item(self, user_id: str, question_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.delete(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"user_id": f"eq.{user_id}", "question_id": f"eq.{question_id}"},
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_doubt_queue table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        return {"deleted": True, "question_id": question_id}

    def _rest_load_question_pool(self, exam: str = "jee-main") -> list[dict[str, Any]]:
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"exam": f"eq.{exam}", "select": "*", "limit": "5000"},
        )
        resp.raise_for_status()
        return [serialize_question_row(r) for r in (resp.json() or [])]

    def _rest_load_questions_by_ids(self, q_ids: list[str]) -> list[dict[str, Any]]:
        if not q_ids:
            return []
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_questions",
            params={"id": f"in.({','.join(q_ids)})", "select": "*"},
        )
        resp.raise_for_status()
        by_id = {str(r["id"]): serialize_question_row(r) for r in (resp.json() or [])}
        return [by_id[qid] for qid in q_ids if qid in by_id]

    def _rest_load_user_filter_sets(self, user_id: str) -> tuple[set[str], set[str], set[str]]:
        att_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_user_attempts",
            params={"user_id": f"eq.{user_id}", "select": "question_id,is_correct,attempted_at"},
        )
        attempted_ids: set[str] = set()
        wrong_ids: set[str] = set()
        if att_resp.status_code == 200:
            for r in att_resp.json() or []:
                if r.get("attempted_at"):
                    qid = str(r["question_id"])
                    attempted_ids.add(qid)
                    if not r.get("is_correct"):
                        wrong_ids.add(qid)

        dq_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_doubt_queue",
            params={"user_id": f"eq.{user_id}", "status": "eq.unresolved", "select": "question_id"},
        )
        doubt_ids: set[str] = set()
        if dq_resp.status_code == 200:
            for r in dq_resp.json() or []:
                doubt_ids.add(str(r["question_id"]))
        return attempted_ids, wrong_ids, doubt_ids

    def get_question_by_id(self, question_id: str) -> dict[str, Any] | None:
        rows = self._rest_load_questions_by_ids([question_id])
        return rows[0] if rows else None

    def create_mock_test(
        self, user_id: str, config: dict[str, Any], title: str, today_key: str
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        pool = self._rest_load_question_pool(str(config.get("exam") or "jee-main"))
        attempted_ids, wrong_ids, doubt_ids = self._rest_load_user_filter_sets(user_id)
        questions = _select_mock_questions_from_pool(
            pool, config=config, attempted_ids=attempted_ids, wrong_ids=wrong_ids, doubt_ids=doubt_ids
        )
        if not questions:
            raise ValueError("No questions matched your mock test filters.")

        duration_seconds = int(
            _compute_mock_duration_seconds(
                len(questions), config.get("subjects"), str(config.get("pace") or "standard")
            )
            if config.get("auto_count", True) or not config.get("duration_seconds")
            else config["duration_seconds"]
        )
        positive_marks = int(config.get("positive_marks") or 4)
        now_iso = _utcnow_iso()
        payload = {
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "title": (title or "Custom Mock Test")[:160],
            "mode": "solo",
            "room_id": None,
            "config_json": config,
            "question_ids_json": [str(q["id"]) for q in questions],
            "answers_json": {},
            "duration_seconds": duration_seconds,
            "time_taken_seconds": 0,
            "score": 0,
            "max_score": len(questions) * positive_marks,
            "correct_count": 0,
            "wrong_count": 0,
            "unattempted_count": len(questions),
            "status": "in_progress",
            "started_at": now_iso,
        }
        resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            json=payload,
            headers={"Prefer": "return=representation"},
        )
        if _is_missing_relation_rest(resp):
            raise ProgressSchemaNotReadyError(
                "rankup_mock_tests table is missing in Supabase. Run Backend/schema.sql."
            )
        resp.raise_for_status()
        row = (resp.json() or [payload])[0]
        return serialize_mock_test(row, questions)

    def get_mock_test(self, user_id: str, test_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={"id": f"eq.{test_id}", "user_id": f"eq.{user_id}", "select": "*", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json() or []
        if not rows:
            raise ValueError("Mock test not found")
        row = rows[0]
        questions = self._rest_load_questions_by_ids(list(row.get("question_ids_json") or []))
        return serialize_mock_test(row, questions)

    def submit_mock_test(
        self,
        user_id: str,
        test_id: str,
        answers: dict[str, str],
        time_taken_seconds: int,
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={"id": f"eq.{test_id}", "user_id": f"eq.{user_id}", "select": "*", "limit": "1"},
        )
        resp.raise_for_status()
        rows = resp.json() or []
        if not rows:
            raise ValueError("Mock test not found")
        row = rows[0]
        questions = self._rest_load_questions_by_ids(list(row.get("question_ids_json") or []))
        cfg = row.get("config_json") or {}
        pos = int(cfg.get("positive_marks") or 4)
        neg = int(cfg.get("negative_marks") if cfg.get("negative_marks") is not None else 1)
        graded = _grade_mock_answers(questions, answers, pos, neg)

        now_iso = _utcnow_iso()
        patch = {
            "answers_json": answers,
            "time_taken_seconds": max(0, int(time_taken_seconds)),
            "score": graded["score"],
            "max_score": graded["max_score"],
            "correct_count": graded["correct_count"],
            "wrong_count": graded["wrong_count"],
            "unattempted_count": graded["unattempted_count"],
            "status": "submitted",
            "submitted_at": now_iso,
        }
        upd = self.client.patch(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={"id": f"eq.{test_id}", "user_id": f"eq.{user_id}"},
            json=patch,
            headers={"Prefer": "return=representation"},
        )
        upd.raise_for_status()
        updated = (upd.json() or [{**row, **patch}])[0]
        result = serialize_mock_test(updated, questions)
        result["by_subject"] = graded["by_subject"]
        return result

    def list_mock_history(self, user_id: str, today_key: str) -> list[dict[str, Any]]:
        self._ensure_progress_user(user_id, today_key)
        resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_tests",
            params={
                "user_id": f"eq.{user_id}",
                "select": "*",
                "order": "started_at.desc",
                "limit": "20",
            },
        )
        if _is_missing_relation_rest(resp):
            return []
        resp.raise_for_status()
        return [serialize_mock_test(r) for r in (resp.json() or [])]

    def create_mock_room(
        self,
        user_id: str,
        host_name: str,
        host_email: str,
        title: str,
        config: dict[str, Any],
        invite_emails: list[str],
        today_key: str,
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        pool = self._rest_load_question_pool(str(config.get("exam") or "jee-main"))
        attempted_ids, wrong_ids, doubt_ids = self._rest_load_user_filter_sets(user_id)
        questions = _select_mock_questions_from_pool(
            pool, config=config, attempted_ids=attempted_ids, wrong_ids=wrong_ids, doubt_ids=doubt_ids
        )
        if not questions:
            raise ValueError("No questions matched your mock room filters.")

        duration_seconds = int(
            _compute_mock_duration_seconds(
                len(questions), config.get("subjects"), str(config.get("pace") or "standard")
            )
            if config.get("auto_count", True) or not config.get("duration_seconds")
            else config["duration_seconds"]
        )
        room_id = str(uuid.uuid4())
        room_code = _generate_room_code()
        now_iso = _utcnow_iso()
        room_payload = {
            "id": room_id,
            "room_code": room_code,
            "host_user_id": user_id,
            "host_name": (host_name or "Host")[:120],
            "title": (title or "Friend Mock Room")[:160],
            "config_json": config,
            "question_ids_json": [str(q["id"]) for q in questions],
            "duration_seconds": duration_seconds,
            "status": "waiting",
            "started_at": None,
            "created_at": now_iso,
        }
        r_resp = self.client.post(
            f"{self.base_url}/rest/v1/rankup_mock_rooms",
            json=room_payload,
            headers={"Prefer": "return=representation"},
        )
        if _is_missing_relation_rest(r_resp):
            raise ProgressSchemaNotReadyError(
                "rankup_mock_rooms table is missing in Supabase. Run Backend/schema.sql."
            )
        r_resp.raise_for_status()
        room_row = (r_resp.json() or [room_payload])[0]

        participants_rows = [
            {
                "room_id": room_id,
                "participant_key": user_id,
                "user_id": user_id,
                "email": host_email or "",
                "display_name": (host_name or "Host")[:120],
                "is_host": True,
                "invite_status": "joined",
                "answered_count": 0,
                "score": 0,
                "correct_count": 0,
                "wrong_count": 0,
                "time_taken_seconds": 0,
                "answers_json": {},
                "joined_at": now_iso,
            }
        ]
        for em in invite_emails:
            clean_em = em.strip().lower()
            if clean_em and clean_em != (host_email or "").strip().lower():
                participants_rows.append(
                    {
                        "room_id": room_id,
                        "participant_key": f"email:{clean_em}",
                        "user_id": None,
                        "email": clean_em,
                        "display_name": clean_em.split("@")[0][:120],
                        "is_host": False,
                        "invite_status": "invited",
                        "answered_count": 0,
                        "score": 0,
                        "correct_count": 0,
                        "wrong_count": 0,
                        "time_taken_seconds": 0,
                        "answers_json": {},
                        "joined_at": now_iso,
                    }
                )
        self.client.post(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants?on_conflict=room_id,participant_key",
            json=participants_rows,
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
        ).raise_for_status()

        return serialize_mock_room(
            room_row,
            [serialize_mock_participant(p) for p in participants_rows],
            questions,
        )

    def get_mock_room(self, room_code: str, user_id: str, today_key: str) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        code = room_code.strip().upper()
        r_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_rooms",
            params={"room_code": f"eq.{code}", "select": "*", "limit": "1"},
        )
        r_resp.raise_for_status()
        rooms = r_resp.json() or []
        if not rooms:
            raise ValueError(f"Room '{code}' not found")
        room_row = rooms[0]

        p_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room_row['id']}", "select": "*", "order": "joined_at.asc"},
        )
        p_resp.raise_for_status()
        parts = [serialize_mock_participant(p) for p in (p_resp.json() or [])]

        include_questions = room_row.get("status") != "waiting" or room_row.get("host_user_id") == user_id
        questions = (
            self._rest_load_questions_by_ids(list(room_row.get("question_ids_json") or []))
            if include_questions
            else None
        )
        return serialize_mock_room(room_row, parts, questions)

    def join_mock_room(
        self, room_code: str, user_id: str, display_name: str, email: str, today_key: str
    ) -> dict[str, Any]:
        self._ensure_progress_user(user_id, today_key)
        code = room_code.strip().upper()
        r_resp = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_rooms",
            params={"room_code": f"eq.{code}", "select": "*", "limit": "1"},
        )
        r_resp.raise_for_status()
        rooms = r_resp.json() or []
        if not rooms:
            raise ValueError(f"Room '{code}' not found")
        room_row = rooms[0]
        room_id = str(room_row["id"])

        clean_email = (email or "").strip().lower()
        if clean_email:
            self.client.delete(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants",
                params={"room_id": f"eq.{room_id}", "participant_key": f"eq.email:{clean_email}"},
            )

        existing_p = self.client.get(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room_id}", "participant_key": f"eq.{user_id}", "limit": "1"},
        )
        if not (existing_p.json() or []):
            next_status = "in_progress" if room_row.get("status") == "active" else "joined"
            self.client.post(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants?on_conflict=room_id,participant_key",
                json={
                    "room_id": room_id,
                    "participant_key": user_id,
                    "user_id": user_id,
                    "email": clean_email,
                    "display_name": (display_name or "Friend")[:120],
                    "is_host": room_row.get("host_user_id") == user_id,
                    "invite_status": next_status,
                    "joined_at": _utcnow_iso(),
                },
                headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            ).raise_for_status()

        return self.get_mock_room(code, user_id, today_key)

    def invite_to_mock_room(
        self, room_code: str, host_user_id: str, emails: list[str], today_key: str
    ) -> dict[str, Any]:
        room = self.get_mock_room(room_code, host_user_id, today_key)
        if room["host_user_id"] != host_user_id:
            raise PermissionError("Only the room host can send invitations")
        now_iso = _utcnow_iso()
        rows = []
        for em in emails:
            clean_em = em.strip().lower()
            if clean_em:
                rows.append(
                    {
                        "room_id": room["id"],
                        "participant_key": f"email:{clean_em}",
                        "user_id": None,
                        "email": clean_em,
                        "display_name": clean_em.split("@")[0][:120],
                        "is_host": False,
                        "invite_status": "invited",
                        "joined_at": now_iso,
                    }
                )
        if rows:
            self.client.post(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants?on_conflict=room_id,participant_key",
                json=rows,
                headers={"Prefer": "resolution=ignore-duplicates,return=minimal"},
            ).raise_for_status()
        return self.get_mock_room(room_code, host_user_id, today_key)

    def start_mock_room(self, room_code: str, host_user_id: str, today_key: str) -> dict[str, Any]:
        room = self.get_mock_room(room_code, host_user_id, today_key)
        if room["host_user_id"] != host_user_id:
            raise PermissionError("Only the room host can start the mock test")
        if room["status"] == "waiting":
            self.client.patch(
                f"{self.base_url}/rest/v1/rankup_mock_rooms",
                params={"id": f"eq.{room['id']}"},
                json={"status": "active", "started_at": _utcnow_iso()},
            ).raise_for_status()
            self.client.patch(
                f"{self.base_url}/rest/v1/rankup_mock_room_participants",
                params={"room_id": f"eq.{room['id']}", "invite_status": "eq.joined"},
                json={"invite_status": "in_progress"},
            ).raise_for_status()
        return self.get_mock_room(room_code, host_user_id, today_key)

    def update_mock_room_progress(
        self, room_code: str, user_id: str, answered_count: int, today_key: str
    ) -> dict[str, Any]:
        room = self.get_mock_room(room_code, user_id, today_key)
        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room['id']}", "participant_key": f"eq.{user_id}"},
            json={"answered_count": max(0, int(answered_count))},
        ).raise_for_status()
        return {"ok": True}

    def submit_mock_room(
        self,
        room_code: str,
        user_id: str,
        answers: dict[str, str],
        time_taken_seconds: int,
        today_key: str,
    ) -> dict[str, Any]:
        room = self.get_mock_room(room_code, user_id, today_key)
        questions = self._rest_load_questions_by_ids(list(room.get("question_ids") or []))
        cfg = room.get("config") or {}
        pos = int(cfg.get("positive_marks") or 4)
        neg = int(cfg.get("negative_marks") if cfg.get("negative_marks") is not None else 1)
        graded = _grade_mock_answers(questions, answers, pos, neg)
        answered_count = sum(1 for v in answers.values() if str(v or "").strip())

        self.client.patch(
            f"{self.base_url}/rest/v1/rankup_mock_room_participants",
            params={"room_id": f"eq.{room['id']}", "participant_key": f"eq.{user_id}"},
            json={
                "invite_status": "submitted",
                "answered_count": answered_count,
                "score": graded["score"],
                "correct_count": graded["correct_count"],
                "wrong_count": graded["wrong_count"],
                "time_taken_seconds": max(0, int(time_taken_seconds)),
                "answers_json": answers,
                "submitted_at": _utcnow_iso(),
            },
        ).raise_for_status()
        updated_room = self.get_mock_room(room_code, user_id, today_key)
        updated_room["by_subject"] = graded["by_subject"]
        return updated_room


class DatabaseManager:
    def __init__(self) -> None:
        self.engine: Engine | None = None
        self.session_factory: sessionmaker[Session] | None = None
        self.supabase_rest: _SupabaseRestAdapter | None = None
        self.cache: RedisCache | None = None
        self._supabase_url: str = ""
        self._supabase_key: str = ""
        self._lock = threading.Lock()
        self._summary_cache: dict[str, tuple[float, dict[str, Any]]] = {}
        self.mode: str = "uninitialized"
        self.last_error: str | None = None

    def _cache_get(self, key: str) -> Any | None:
        return self.cache.get_json(key) if self.cache is not None else None

    def _cache_set(self, key: str, value: Any, ttl_seconds: int) -> None:
        if self.cache is not None:
            self.cache.set_json(key, value, ttl_seconds=ttl_seconds)

    def _cache_delete(self, *keys: str) -> None:
        if self.cache is not None:
            self.cache.delete(*keys)

    def _cache_version(self, key: str) -> str:
        return self.cache.get_version(key) if self.cache is not None else "1"

    def _cache_bump(self, key: str) -> str:
        return self.cache.bump_version(key) if self.cache is not None else "1"

    def _write_through_progress(self, user_id: str, today_key: str, payload: dict[str, Any]) -> None:
        if self.cache is None:
            return
        ver = self._cache_bump(f"rankup:v:prog:{user_id}")
        self._cache_set(
            f"rankup:prog:{user_id}:{ver}:{today_key}",
            payload,
            REDIS_PROGRESS_TTL_SECONDS,
        )

    def _configure_cache(
        self,
        raw_url: str,
        supabase_url: str | None,
        cache_client: RedisCache | None,
        use_redis: bool | None,
    ) -> None:
        if cache_client is not None:
            self.cache = cache_client
            return
        if use_redis is False:
            self.cache = None
            return
        is_isolated_sqlite = bool(
            raw_url.startswith("sqlite") and supabase_url == "" and use_redis is not True
        )
        if is_isolated_sqlite:
            self.cache = None
            return
        redis_cache.init()
        self.cache = redis_cache if redis_cache.is_enabled else None

    def init(
        self,
        database_url: str | None = None,
        supabase_url: str | None = None,
        supabase_service_key: str | None = None,
        cache_client: RedisCache | None = None,
        use_redis: bool | None = None,
    ) -> None:
        self._supabase_url = (
            supabase_url if supabase_url is not None else os.getenv("SUPABASE_URL") or ""
        ).strip()
        self._supabase_key = (
            supabase_service_key
            if supabase_service_key is not None
            else os.getenv("SUPABASE_SERVICE_ROLE_KEY") or ""
        ).strip()
        self._summary_cache.clear()

        raw_url = (
            database_url if database_url is not None else os.getenv("DATABASE_URL") or ""
        ).strip()
        self._configure_cache(raw_url, supabase_url, cache_client, use_redis)
        if raw_url:
            sync_url, connect_args = _prepare_sync_url(raw_url)
            try:
                engine_kwargs: dict[str, Any] = {"connect_args": connect_args}
                if sync_url.startswith("postgresql"):
                    engine_kwargs.update(
                        {
                            "pool_pre_ping": True,
                            "pool_size": 5,
                            "max_overflow": 10,
                            "pool_recycle": 1800,
                        }
                    )
                engine = create_engine(sync_url, **engine_kwargs)
                with engine.begin() as conn:
                    Base.metadata.create_all(conn)
                    if sync_url.startswith("postgresql"):
                        self._ensure_postgres_columns(conn)
                    elif sync_url.startswith("sqlite"):
                        self._ensure_sqlite_columns(conn)
                self.engine = engine
                self.session_factory = sessionmaker(bind=engine, expire_on_commit=False)
                self.supabase_rest = None
                self.mode = "supabase_postgres" if "supabase" in sync_url else "postgres"
                self.last_error = None
                logger.info("Connected to primary database (%s)", self.mode)
                return
            except Exception as exc:
                self.last_error = f"{type(exc).__name__}: {exc}"
                logger.warning("Primary Postgres unavailable (%s)", self.last_error)

        if self._supabase_url and self._supabase_key:
            try:
                adapter = _SupabaseRestAdapter(self._supabase_url, self._supabase_key)
                adapter.verify_tables()
                self.supabase_rest = adapter
                self.engine = None
                self.session_factory = None
                self.mode = "supabase_https"
                logger.info("Connected to Supabase via HTTPS REST (%s)", self._supabase_url)
                return
            except Exception as exc:
                self.last_error = f"{type(exc).__name__}: {exc}"
                logger.warning("Supabase HTTPS unavailable (%s)", self.last_error)

        fallback_engine = create_engine(
            LOCAL_FALLBACK_URL,
            connect_args={"check_same_thread": False},
        )
        with fallback_engine.begin() as conn:
            Base.metadata.create_all(conn)
            self._ensure_sqlite_columns(conn)
        self.engine = fallback_engine
        self.session_factory = sessionmaker(bind=fallback_engine, expire_on_commit=False)
        self.supabase_rest = None
        self.mode = "local_sqlite_fallback"
        logger.info("Initialized local SQLite fallback database")

    @staticmethod
    def _ensure_sqlite_columns(conn: Any) -> None:
        existing_cols = {
            row[1] for row in conn.execute(text("PRAGMA table_info(rankup_users)")).all()
        }
        alters = {
            "coins": "ALTER TABLE rankup_users ADD COLUMN coins INTEGER NOT NULL DEFAULT 0",
            "streak_days": "ALTER TABLE rankup_users ADD COLUMN streak_days INTEGER NOT NULL DEFAULT 0",
            "last_streak_date": "ALTER TABLE rankup_users ADD COLUMN last_streak_date VARCHAR(10)",
            "first_login_date": "ALTER TABLE rankup_users ADD COLUMN first_login_date VARCHAR(10)",
            "last_active_date": "ALTER TABLE rankup_users ADD COLUMN last_active_date VARCHAR(10)",
            "daily_goal": "ALTER TABLE rankup_users ADD COLUMN daily_goal INTEGER NOT NULL DEFAULT 30",
            "daily_history": "ALTER TABLE rankup_users ADD COLUMN daily_history JSON NOT NULL DEFAULT '{}'",
            "last_opened_subject": "ALTER TABLE rankup_users ADD COLUMN last_opened_subject VARCHAR(32)",
            "last_opened_chapter": "ALTER TABLE rankup_users ADD COLUMN last_opened_chapter VARCHAR(128)",
        }
        for col, ddl in alters.items():
            if col not in existing_cols:
                conn.execute(text(ddl))

    @staticmethod
    def _ensure_postgres_columns(conn: Any) -> None:
        alters = (
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS coins INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS streak_days INTEGER NOT NULL DEFAULT 0",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_streak_date VARCHAR(10)",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS first_login_date VARCHAR(10)",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_active_date VARCHAR(10)",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS daily_goal INTEGER NOT NULL DEFAULT 30",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS daily_history JSONB NOT NULL DEFAULT '{}'::jsonb",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_opened_subject VARCHAR(32)",
            "ALTER TABLE rankup_users ADD COLUMN IF NOT EXISTS last_opened_chapter VARCHAR(128)",
        )
        for ddl in alters:
            conn.execute(text(ddl))

    def close(self) -> None:
        self._summary_cache.clear()
        self.cache = None
        if self.supabase_rest is not None:
            self.supabase_rest.close()
            self.supabase_rest = None
        if self.engine is not None:
            self.engine.dispose()
            self.engine = None
            self.session_factory = None

    def _promote_supabase_https(self, trigger_exc: Exception) -> bool:
        if not (self._supabase_url and self._supabase_key):
            return False
        with self._lock:
            if self.supabase_rest is not None:
                return True
            try:
                adapter = _SupabaseRestAdapter(self._supabase_url, self._supabase_key)
                adapter.verify_tables()
            except Exception as rest_exc:
                logger.warning("Runtime failover to Supabase HTTPS failed: %s", rest_exc)
                return False

            if self.engine is not None:
                self.engine.dispose()
                self.engine = None
                self.session_factory = None
            self.supabase_rest = adapter
            self.mode = "supabase_https"
            self.last_error = f"{type(trigger_exc).__name__}: {trigger_exc}"
            logger.warning(
                "Primary Postgres dropped during request (%s); switched to Supabase HTTPS REST",
                type(trigger_exc).__name__,
            )
            return True

    @contextmanager
    def _session_scope(self) -> Iterator[Session]:
        if self.session_factory is None and self.supabase_rest is None:
            self.init()
        assert self.session_factory is not None
        session = self.session_factory()
        try:
            yield session
        finally:
            session.close()

    def _ensure_ready(self) -> None:
        if self.session_factory is None and self.supabase_rest is None:
            self.init()

    def _run_db_op(
        self,
        pg_fn: Callable[[], T],
        rest_fn: Callable[[_SupabaseRestAdapter], T],
    ) -> T:
        self._ensure_ready()
        if self.supabase_rest is not None:
            return rest_fn(self.supabase_rest)
        try:
            return pg_fn()
        except (OperationalError, InterfaceError) as exc:
            if self._promote_supabase_https(exc):
                assert self.supabase_rest is not None
                return rest_fn(self.supabase_rest)
            raise

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        cache_key = f"rankup:user:{user_id}"
        cached = self._cache_get(cache_key)
        if isinstance(cached, dict):
            return cached

        def _pg() -> dict[str, Any] | None:
            with self._session_scope() as session:
                user = session.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
                return serialize_user_row(user) if user else None

        result = self._run_db_op(_pg, lambda rest: rest.get_user_by_id(user_id))
        if result is not None:
            self._cache_set(cache_key, result, REDIS_USER_TTL_SECONDS)
        return result

    def upsert_google_user_with_status(
        self, google_sub: str, email: str, name: str, picture: str | None
    ) -> tuple[dict[str, Any], bool]:
        def _pg() -> tuple[dict[str, Any], bool]:
            with self._session_scope() as session:
                # Single OR query instead of sequential google_sub then email selects.
                matches = session.execute(
                    select(User).where(or_(User.google_sub == google_sub, User.email == email))
                ).scalars().all()
                user = next((u for u in matches if u.google_sub == google_sub), None) or (
                    matches[0] if matches else None
                )
                is_first_google_login = (user is None) or (not user.google_sub)
                if user:
                    user.google_sub = google_sub
                    user.email = email
                    if not user.name:
                        user.name = name
                    user.picture = picture
                else:
                    user = User(google_sub=google_sub, email=email, name=name, picture=picture)
                    session.add(user)
                session.commit()
                return serialize_user_row(user), is_first_google_login

        user_row, is_first = self._run_db_op(
            _pg,
            lambda rest: rest.upsert_google_user_with_status(google_sub, email, name, picture),
        )
        self._cache_set(f"rankup:user:{user_row['id']}", user_row, REDIS_USER_TTL_SECONDS)
        return user_row, is_first

    def upsert_google_user(
        self, google_sub: str, email: str, name: str, picture: str | None
    ) -> dict[str, Any]:
        user, _ = self.upsert_google_user_with_status(google_sub, email, name, picture)
        return user

    def link_verified_phone(
        self, full_phone: str, active_user_id: str | None
    ) -> dict[str, Any]:
        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                # Single OR query fetches both active user and phone-holder row cleanly.
                condition = (
                    or_(User.id == active_user_id, User.phone == full_phone)
                    if active_user_id
                    else (User.phone == full_phone)
                )
                rows = session.execute(select(User).where(condition)).scalars().all()
                current_user = (
                    next((u for u in rows if u.id == active_user_id), None)
                    if active_user_id
                    else None
                )
                phone_user = next((u for u in rows if u.phone == full_phone), None)

                if current_user:
                    if (
                        phone_user
                        and phone_user.id != current_user.id
                        and not phone_user.google_sub
                    ):
                        session.delete(phone_user)
                        session.flush()
                    current_user.phone = full_phone
                    current_user.phone_verified = True
                    user = current_user
                elif phone_user:
                    phone_user.phone_verified = True
                    user = phone_user
                else:
                    user = User(phone=full_phone, phone_verified=True)
                    session.add(user)
                session.commit()
                return serialize_user_row(user)

        user_row = self._run_db_op(
            _pg, lambda rest: rest.link_verified_phone(full_phone, active_user_id)
        )
        self._cache_set(f"rankup:user:{user_row['id']}", user_row, REDIS_USER_TTL_SECONDS)
        return user_row

    def update_user_profile(
        self,
        user_id: str,
        name: str,
        stream: str,
        class_level: str,
        exam_year: str,
        exams: list[str],
    ) -> dict[str, Any] | None:
        def _pg() -> dict[str, Any] | None:
            with self._session_scope() as session:
                user = session.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
                if not user:
                    return None
                user.name = name
                user.stream = stream
                user.class_level = class_level
                user.exam_year = exam_year
                user.exams = exams
                user.onboarding_completed = True
                session.commit()
                return serialize_user_row(user)

        updated = self._run_db_op(
            _pg,
            lambda rest: rest.update_user_profile(
                user_id, name, stream, class_level, exam_year, exams
            ),
        )
        if updated is not None:
            self._cache_set(f"rankup:user:{user_id}", updated, REDIS_USER_TTL_SECONDS)
        return updated

    def get_otp(self, full_phone: str) -> dict[str, Any] | None:
        otp_key = f"rankup:otp:{full_phone}"
        cached = self._cache_get(otp_key)
        if isinstance(cached, dict) and cached.get("otp_hash"):
            return cached

        def _pg() -> dict[str, Any] | None:
            with self._session_scope() as session:
                rec = session.get(OtpCode, full_phone)
                if not rec:
                    return None
                return {
                    "phone": rec.phone,
                    "otp_hash": rec.otp_hash,
                    "expires_at": rec.expires_at,
                    "sent_at": rec.sent_at,
                    "attempts": rec.attempts,
                }

        record = self._run_db_op(_pg, lambda rest: rest.get_otp(full_phone))
        if record is not None:
            remaining = int(float(record["expires_at"]) - time.time()) + 30
            if remaining > 0:
                self._cache_set(otp_key, record, remaining)
        return record

    def upsert_otp(
        self, full_phone: str, otp_hash: str, expires_at: float, sent_at: float
    ) -> None:
        def _pg() -> None:
            with self._session_scope() as session:
                existing = session.get(OtpCode, full_phone)
                if existing:
                    existing.otp_hash = otp_hash
                    existing.expires_at = expires_at
                    existing.sent_at = sent_at
                    existing.attempts = 0
                else:
                    session.add(
                        OtpCode(
                            phone=full_phone,
                            otp_hash=otp_hash,
                            expires_at=expires_at,
                            sent_at=sent_at,
                            attempts=0,
                        )
                    )
                session.commit()

        self._run_db_op(_pg, lambda rest: rest.upsert_otp(full_phone, otp_hash, expires_at, sent_at))
        ttl = max(30, int(expires_at - sent_at) + 30)
        self._cache_set(
            f"rankup:otp:{full_phone}",
            {
                "phone": full_phone,
                "otp_hash": otp_hash,
                "expires_at": expires_at,
                "sent_at": sent_at,
                "attempts": 0,
            },
            ttl,
        )

    def set_otp_attempts(self, full_phone: str, attempts: int) -> None:
        def _pg() -> None:
            with self._session_scope() as session:
                rec = session.get(OtpCode, full_phone)
                if rec:
                    rec.attempts = attempts
                    session.commit()

        self._run_db_op(_pg, lambda rest: rest.set_otp_attempts(full_phone, attempts))
        otp_key = f"rankup:otp:{full_phone}"
        cached = self._cache_get(otp_key)
        if isinstance(cached, dict):
            cached["attempts"] = attempts
            ttl = max(30, int(float(cached.get("expires_at") or time.time()) - time.time()) + 30)
            self._cache_set(otp_key, cached, ttl)

    def delete_otp(self, full_phone: str) -> None:
        def _pg() -> None:
            with self._session_scope() as session:
                rec = session.get(OtpCode, full_phone)
                if rec:
                    session.delete(rec)
                    session.commit()

        self._run_db_op(_pg, lambda rest: rest.delete_otp(full_phone))
        self._cache_delete(f"rankup:otp:{full_phone}")

    def questions_table_exists(self) -> bool:
        self._ensure_ready()
        if self.supabase_rest is not None:
            return self.supabase_rest.questions_table_exists()
        assert self.engine is not None
        return True

    def upsert_questions(self, rows: list[dict[str, Any]], batch_size: int = 100) -> int:
        def _pg() -> int:
            if not rows:
                return 0
            assert self.engine is not None
            dialect_name = self.engine.dialect.name
            with self._session_scope() as session:
                # Batch ON CONFLICT DO UPDATE eliminates N+1 per-row SELECTs.
                for start in range(0, len(rows), batch_size):
                    payload = [
                        {
                            "id": item["id"],
                            "exam": item.get("exam") or "jee-main",
                            "year": int(item["year"]),
                            "shift": item["shift"],
                            "subject": item["subject"],
                            "chapter": item["chapter"],
                            "topic": item["topic"],
                            "question_type": item["question_type"],
                            "question_latex": item["question_latex"],
                            "options_json": item.get("options_json"),
                            "correct_option": item["correct_option"],
                            "video_url": item.get("video_url"),
                            "source_tier": item.get("source_tier") or "clean_verified",
                        }
                        for item in rows[start : start + batch_size]
                    ]
                    if dialect_name == "postgresql":
                        stmt = pg_insert(Question).values(payload)
                    else:
                        stmt = sqlite_insert(Question).values(payload)
                    stmt = stmt.on_conflict_do_update(
                        index_elements=["id"],
                        set_={
                            "exam": stmt.excluded.exam,
                            "year": stmt.excluded.year,
                            "shift": stmt.excluded.shift,
                            "subject": stmt.excluded.subject,
                            "chapter": stmt.excluded.chapter,
                            "topic": stmt.excluded.topic,
                            "question_type": stmt.excluded.question_type,
                            "question_latex": stmt.excluded.question_latex,
                            "options_json": stmt.excluded.options_json,
                            "correct_option": stmt.excluded.correct_option,
                            "video_url": stmt.excluded.video_url,
                            "source_tier": stmt.excluded.source_tier,
                        },
                    )
                    session.execute(stmt)
                session.commit()
                return len(rows)

        count = self._run_db_op(_pg, lambda rest: rest.upsert_questions(rows, batch_size=batch_size))
        with self._lock:
            self._summary_cache.clear()
        self._cache_bump("rankup:v:questions")
        return count

    def count_questions(self, exam: str | None = None) -> int:
        def _pg() -> int:
            with self._session_scope() as session:
                stmt = select(func.count(Question.id))
                if exam:
                    stmt = stmt.where(Question.exam == exam)
                return int(session.execute(stmt).scalar_one())

        return self._run_db_op(_pg, lambda rest: rest.count_questions(exam=exam))

    def get_question_summary(self, exam: str = "jee-main") -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            cached = self._summary_cache.get(exam)
            if cached and (now - cached[0]) < SUMMARY_CACHE_TTL_SECONDS:
                return cached[1]

        q_ver = self._cache_version("rankup:v:questions") if self.cache is not None else "1"
        redis_key = f"rankup:summary:{exam}:{q_ver}"
        redis_hit = self._cache_get(redis_key)
        if isinstance(redis_hit, dict) and redis_hit.get("table_ready"):
            with self._lock:
                self._summary_cache[exam] = (now, redis_hit)
            return redis_hit

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                # SQL GROUP BY aggregation avoids over-fetching raw question rows into Python.
                agg_rows = session.execute(
                    select(
                        Question.subject,
                        Question.chapter,
                        Question.year,
                        Question.question_type,
                        Question.source_tier,
                        func.count(Question.id),
                    )
                    .where(Question.exam == exam)
                    .group_by(
                        Question.subject,
                        Question.chapter,
                        Question.year,
                        Question.question_type,
                        Question.source_tier,
                    )
                ).all()
                topic_rows = session.execute(
                    select(
                        Question.subject,
                        Question.chapter,
                        func.count(func.distinct(Question.topic)),
                    )
                    .where(Question.exam == exam)
                    .group_by(Question.subject, Question.chapter)
                ).all()
                topic_counts = {(str(s), str(c)): int(n) for s, c, n in topic_rows}
                formatted_aggs = [
                    (str(s), str(c), int(y), str(qt), str(tr), int(cnt))
                    for s, c, y, qt, tr, cnt in agg_rows
                ]
                return _build_question_summary_from_aggregates(exam, formatted_aggs, topic_counts)

        result = self._run_db_op(_pg, lambda rest: rest.get_question_summary(exam=exam))
        if result.get("table_ready"):
            with self._lock:
                self._summary_cache[exam] = (now, result)
            self._cache_set(redis_key, result, REDIS_QUESTION_TTL_SECONDS)
        return result

    def list_questions(
        self,
        exam: str = "jee-main",
        subject: str | None = None,
        chapter: str | None = None,
        year: int | None = None,
        question_type: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> dict[str, Any] | None:
        redis_key = ""
        if self.cache is not None:
            q_ver = self._cache_version("rankup:v:questions")
            q_hash = hash_cache_key(subject, chapter, year, question_type, limit, offset)
            redis_key = f"rankup:q:{q_ver}:{exam}:{q_hash}"
            cached = self._cache_get(redis_key)
            if isinstance(cached, dict) and isinstance(cached.get("items"), list):
                return cached

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                filters = [Question.exam == exam]
                if subject:
                    filters.append(Question.subject == subject)
                if chapter:
                    filters.append(Question.chapter == chapter)
                if year is not None:
                    filters.append(Question.year == year)
                if question_type:
                    filters.append(Question.question_type == question_type)

                # Single query fetches page rows + exact total using SQL window count().
                total_col = func.count(Question.id).over().label("_total_count")
                rows = session.execute(
                    select(Question, total_col)
                    .where(*filters)
                    .order_by(Question.year.desc(), Question.subject.asc(), Question.id.asc())
                    .limit(limit)
                    .offset(offset)
                ).all()
                if rows:
                    total = int(rows[0][1])
                    items = [serialize_question_row(row[0]) for row in rows]
                else:
                    total = (
                        int(
                            session.execute(
                                select(func.count(Question.id)).where(*filters)
                            ).scalar_one()
                        )
                        if offset > 0
                        else 0
                    )
                    items = []
                return {
                    "items": items,
                    "total": total,
                    "limit": limit,
                    "offset": offset,
                }

        result = self._run_db_op(
            _pg,
            lambda rest: rest.list_questions(
                exam=exam,
                subject=subject,
                chapter=chapter,
                year=year,
                question_type=question_type,
                limit=limit,
                offset=offset,
            ),
        )
        if result is not None and redis_key:
            self._cache_set(redis_key, result, REDIS_QUESTION_TTL_SECONDS)
        return result

    @staticmethod
    def _ensure_pg_progress_user(session: Session, user_id: str, today_key: str) -> User:
        # Eager-load test_history in batch with User when present.
        user = session.execute(
            select(User).options(selectinload(User.test_history)).where(User.id == user_id)
        ).scalar_one_or_none()
        if user:
            return user
        user = User(
            id=user_id,
            phone_verified=False,
            onboarding_completed=False,
            coins=0,
            streak_days=0,
            first_login_date=today_key,
            daily_goal=DEFAULT_DAILY_GOAL,
            daily_history={},
        )
        session.add(user)
        session.commit()
        return user

    @staticmethod
    def _load_pg_progress_payload(session: Session, user: User, today_key: str) -> dict[str, Any]:
        # Single relational JOIN fetches attempts + question subject/chapter without N+1 selects.
        joined_attempts = session.execute(
            select(
                UserAttempt.question_id,
                UserAttempt.selected_answer,
                UserAttempt.is_correct,
                UserAttempt.is_bookmarked,
                UserAttempt.updated_at,
                Question.subject,
                Question.chapter,
            )
            .join(Question, UserAttempt.question_id == Question.id)
            .where(UserAttempt.user_id == user.id)
        ).all()

        attempt_rows = [
            {
                "question_id": qid,
                "selected_answer": sel,
                "is_correct": corr,
                "is_bookmarked": bmk,
                "updated_at": upd.isoformat() if isinstance(upd, datetime) else str(upd),
                "subject": subj,
                "chapter": chap,
            }
            for qid, sel, corr, bmk, upd, subj, chap in joined_attempts
        ]

        history_rows = [
            {
                "id": rec.id,
                "subject": rec.subject,
                "chapter": rec.chapter,
                "attempted_count": rec.attempted_count,
                "correct_count": rec.correct_count,
                "total_count": rec.total_count,
                "completed_at": (
                    rec.completed_at.isoformat()
                    if isinstance(rec.completed_at, datetime)
                    else str(rec.completed_at)
                ),
            }
            for rec in (user.test_history or [])[:20]
        ]

        user_meta = {
            "coins": user.coins,
            "streak_days": user.streak_days,
            "last_streak_date": user.last_streak_date,
            "first_login_date": user.first_login_date,
            "last_active_date": user.last_active_date,
            "daily_goal": user.daily_goal,
            "daily_history": user.daily_history or {},
            "last_opened_subject": user.last_opened_subject,
            "last_opened_chapter": user.last_opened_chapter,
        }
        return _format_user_progress_payload(
            user_id=user.id,
            user_meta=user_meta,
            attempt_rows=attempt_rows,
            history_rows=history_rows,
            today_key=today_key,
        )

    def get_user_progress(self, user_id: str, today_key: str | None = None) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        prog_key = ""
        if self.cache is not None:
            ver = self._cache_version(f"rankup:v:prog:{user_id}")
            prog_key = f"rankup:prog:{user_id}:{ver}:{safe_today}"
            cached = self._cache_get(prog_key)
            if isinstance(cached, dict) and cached.get("user_id") == user_id:
                return cached

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                return self._load_pg_progress_payload(session, user, safe_today)

        payload = self._run_db_op(_pg, lambda rest: rest.get_user_progress(user_id, safe_today))
        if prog_key:
            self._cache_set(prog_key, payload, REDIS_PROGRESS_TTL_SECONDS)
        return payload

    def record_question_attempt(
        self,
        user_id: str,
        question_id: str,
        selected_answer: str,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                q_row = session.execute(
                    select(Question.subject, Question.chapter, Question.correct_option).where(
                        Question.id == question_id
                    )
                ).one_or_none()
                if not q_row:
                    raise ValueError(f"Question '{question_id}' not found.")

                subj, chap, correct_option = q_row
                cleaned_answer = selected_answer.strip()
                is_correct = cleaned_answer.lower() == str(correct_option).strip().lower()

                attempt = session.get(UserAttempt, (user.id, question_id))
                was_already_correct = bool(attempt and attempt.is_correct)
                now_dt = _utcnow()
                if attempt:
                    attempt.selected_answer = cleaned_answer
                    attempt.is_correct = is_correct
                    attempt.attempted_at = now_dt
                    attempt.updated_at = now_dt
                else:
                    attempt = UserAttempt(
                        user_id=user.id,
                        question_id=question_id,
                        selected_answer=cleaned_answer,
                        is_correct=is_correct,
                        is_bookmarked=False,
                        attempted_at=now_dt,
                        updated_at=now_dt,
                    )
                    session.add(attempt)

                award_correct = is_correct and (not was_already_correct)
                user_meta = {
                    "coins": user.coins,
                    "streak_days": user.streak_days,
                    "last_streak_date": user.last_streak_date,
                    "first_login_date": user.first_login_date,
                    "last_active_date": user.last_active_date,
                    "daily_goal": user.daily_goal,
                    "daily_history": user.daily_history or {},
                }
                updates, coins_awarded, streak_increased = _compute_next_progress_fields(
                    user_meta, safe_today, award_correct_solve=award_correct
                )
                user.coins = updates["coins"]
                user.streak_days = updates["streak_days"]
                user.last_streak_date = updates["last_streak_date"]
                user.first_login_date = updates["first_login_date"]
                user.last_active_date = updates["last_active_date"]
                user.daily_goal = updates["daily_goal"]
                user.daily_history = updates["daily_history"]
                user.last_opened_subject = subj
                user.last_opened_chapter = chap
                session.commit()

                # Reload progress without re-querying unchanged test_history rows.
                return {
                    "attempt": {
                        "questionId": question_id,
                        "subject": subj,
                        "chapter": chap,
                        "selectedAnswer": cleaned_answer,
                        "isCorrect": is_correct,
                        "updatedAt": now_dt.isoformat(),
                    },
                    "is_correct": is_correct,
                    "correct_option": str(correct_option),
                    "coins_awarded": coins_awarded,
                    "streak_increased": streak_increased,
                    "progress": self._load_pg_progress_payload(session, user, safe_today),
                }

        result = self._run_db_op(
            _pg,
            lambda rest: rest.record_question_attempt(
                user_id, question_id, selected_answer, safe_today
            ),
        )
        if isinstance(result.get("progress"), dict):
            self._write_through_progress(user_id, safe_today, result["progress"])
        return result

    def toggle_bookmark(
        self, user_id: str, question_id: str, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                attempt = session.get(UserAttempt, (user.id, question_id))
                if attempt:
                    attempt.is_bookmarked = not attempt.is_bookmarked
                    attempt.updated_at = _utcnow()
                    next_bookmarked = attempt.is_bookmarked
                else:
                    next_bookmarked = True
                    session.add(
                        UserAttempt(
                            user_id=user.id,
                            question_id=question_id,
                            selected_answer=None,
                            is_correct=False,
                            is_bookmarked=True,
                        )
                    )
                session.commit()
                return {
                    "bookmarked": next_bookmarked,
                    "progress": self._load_pg_progress_payload(session, user, safe_today),
                }

        result = self._run_db_op(
            _pg, lambda rest: rest.toggle_bookmark(user_id, question_id, safe_today)
        )
        if isinstance(result.get("progress"), dict):
            self._write_through_progress(user_id, safe_today, result["progress"])
        return result

    def update_daily_goal_target(
        self, user_id: str, daily_goal: int, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                user.daily_goal = max(5, min(200, int(daily_goal)))
                session.commit()
                return self._load_pg_progress_payload(session, user, safe_today)

        payload = self._run_db_op(
            _pg,
            lambda rest: rest.update_daily_goal_target(user_id, daily_goal, safe_today),
        )
        self._write_through_progress(user_id, safe_today, payload)
        return payload

    def update_last_opened_chapter(
        self,
        user_id: str,
        subject: str,
        chapter: str,
        today_key: str | None = None,
    ) -> None:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> None:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                user.last_opened_subject = subject
                user.last_opened_chapter = chapter
                session.commit()

        self._run_db_op(
            _pg,
            lambda rest: rest.update_last_opened_chapter(user_id, subject, chapter, safe_today),
        )
        self._cache_bump(f"rankup:v:prog:{user_id}")

    def record_test_history(
        self,
        user_id: str,
        subject: str,
        chapter: str,
        attempted_count: int,
        correct_count: int,
        total_count: int,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                session.add(
                    ChapterTestHistory(
                        user_id=user.id,
                        subject=subject,
                        chapter=chapter,
                        attempted_count=attempted_count,
                        correct_count=correct_count,
                        total_count=total_count,
                    )
                )
                session.commit()
                session.refresh(user, attribute_names=["test_history"])
                return self._load_pg_progress_payload(session, user, safe_today)

        payload = self._run_db_op(
            _pg,
            lambda rest: rest.record_test_history(
                user_id,
                subject,
                chapter,
                attempted_count,
                correct_count,
                total_count,
                safe_today,
            ),
        )
        self._write_through_progress(user_id, safe_today, payload)
        return payload

    def list_saved_videos(self, user_id: str) -> list[dict[str, Any]]:
        cache_key = f"rankup:videos:saved:{user_id}"
        cached = self._cache_get(cache_key)
        if isinstance(cached, list):
            return cached

        def _pg() -> list[dict[str, Any]]:
            with self._session_scope() as session:
                rows = (
                    session.execute(
                        select(SavedVideo)
                        .where(SavedVideo.user_id == user_id)
                        .order_by(SavedVideo.updated_at.desc())
                        .limit(100)
                    )
                    .scalars()
                    .all()
                )
                return [serialize_saved_video_row(row) for row in rows]

        items = self._run_db_op(_pg, lambda rest: rest.list_saved_videos(user_id))
        self._cache_set(cache_key, items, REDIS_VIDEOS_TTL_SECONDS)
        return items

    def save_video_item(
        self,
        user_id: str,
        item_id: str,
        item_type: str,
        title: str,
        channel_title: str,
        thumbnail_url: str,
        duration_label: str,
        video_count: int,
        is_saved: bool,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                row = session.get(SavedVideo, (user.id, item_id))
                now_dt = _utcnow()
                if row:
                    row.item_type = item_type
                    row.title = title
                    row.channel_title = channel_title
                    row.thumbnail_url = thumbnail_url
                    row.duration_label = duration_label
                    row.video_count = max(1, int(video_count or 1))
                    row.is_saved = bool(is_saved)
                    row.updated_at = now_dt
                else:
                    row = SavedVideo(
                        user_id=user.id,
                        item_id=item_id,
                        item_type=item_type,
                        title=title,
                        channel_title=channel_title,
                        thumbnail_url=thumbnail_url,
                        duration_label=duration_label,
                        video_count=max(1, int(video_count or 1)),
                        completed_video_ids=[],
                        is_saved=bool(is_saved),
                        updated_at=now_dt,
                    )
                    session.add(row)
                session.commit()
                return serialize_saved_video_row(row)

        saved_row = self._run_db_op(
            _pg,
            lambda rest: rest.save_video_item(
                user_id,
                item_id,
                item_type,
                title,
                channel_title,
                thumbnail_url,
                duration_label,
                video_count,
                is_saved,
                safe_today,
            ),
        )
        self._cache_delete(f"rankup:videos:saved:{user_id}")
        return saved_row

    def track_video_progress(
        self,
        user_id: str,
        item_id: str,
        item_type: str,
        title: str,
        channel_title: str,
        thumbnail_url: str,
        duration_label: str,
        video_count: int,
        last_video_id: str | None = None,
        last_video_title: str | None = None,
        watched_seconds: int = 0,
        progress_percent: int = 0,
        toggle_completed_video_id: str | None = None,
        mark_completed: bool | None = None,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                row = session.get(SavedVideo, (user.id, item_id))
                now_dt = _utcnow()
                safe_count = max(1, int(video_count or (row.video_count if row else 1) or 1))
                completed_list = list(row.completed_video_ids or []) if row else []

                if toggle_completed_video_id:
                    if toggle_completed_video_id in completed_list:
                        completed_list = [x for x in completed_list if x != toggle_completed_video_id]
                    else:
                        completed_list.append(toggle_completed_video_id)

                if mark_completed is True:
                    target_vid = last_video_id or item_id
                    if target_vid not in completed_list:
                        completed_list.append(target_vid)
                    next_pct = (
                        100
                        if item_type == "video"
                        else min(100, round((len(completed_list) / safe_count) * 100))
                    )
                elif mark_completed is False:
                    target_vid = last_video_id or item_id
                    completed_list = [x for x in completed_list if x != target_vid]
                    next_pct = (
                        0
                        if item_type == "video"
                        else min(100, round((len(completed_list) / safe_count) * 100))
                    )
                elif item_type == "playlist":
                    next_pct = max(
                        int(progress_percent or 0),
                        min(100, round((len(completed_list) / safe_count) * 100)),
                    )
                else:
                    prev_pct = int(row.progress_percent if row else 0)
                    next_pct = max(prev_pct, max(0, min(100, int(progress_percent or 0))))
                    if next_pct >= 90:
                        next_pct = 100
                        if item_id not in completed_list:
                            completed_list.append(item_id)

                if row:
                    if title:
                        row.title = title
                    if channel_title:
                        row.channel_title = channel_title
                    if thumbnail_url:
                        row.thumbnail_url = thumbnail_url
                    if duration_label:
                        row.duration_label = duration_label
                    row.video_count = safe_count
                    row.completed_video_ids = completed_list
                    if last_video_id:
                        row.last_video_id = last_video_id
                    if last_video_title:
                        row.last_video_title = last_video_title
                    row.watched_seconds = max(int(row.watched_seconds or 0), int(watched_seconds or 0))
                    row.progress_percent = next_pct
                    row.updated_at = now_dt
                else:
                    row = SavedVideo(
                        user_id=user.id,
                        item_id=item_id,
                        item_type=item_type,
                        title=title,
                        channel_title=channel_title,
                        thumbnail_url=thumbnail_url,
                        duration_label=duration_label,
                        video_count=safe_count,
                        completed_video_ids=completed_list,
                        last_video_id=last_video_id,
                        last_video_title=last_video_title,
                        watched_seconds=max(0, int(watched_seconds or 0)),
                        progress_percent=next_pct,
                        is_saved=False,
                        updated_at=now_dt,
                    )
                    session.add(row)

                session.commit()
                return serialize_saved_video_row(row)

        tracked_row = self._run_db_op(
            _pg,
            lambda rest: rest.track_video_progress(
                user_id,
                item_id,
                item_type,
                title,
                channel_title,
                thumbnail_url,
                duration_label,
                video_count,
                last_video_id,
                last_video_title,
                watched_seconds,
                progress_percent,
                toggle_completed_video_id,
                mark_completed,
                safe_today,
            ),
        )
        self._cache_delete(f"rankup:videos:saved:{user_id}")
        return tracked_row

    def list_doubt_queue(
        self,
        user_id: str,
        today_key: str | None = None,
        *,
        order: str = "fifo",
        subject: str | None = None,
        chapter: str | None = None,
        topic: str | None = None,
        source: str | None = None,
        status: str | None = None,
        solved: str | None = None,
        search: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        norm_order = "fifo" if (order or "fifo").lower() == "fifo" else "lifo"

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                order_col = (
                    DoubtQueueItem.created_at.asc()
                    if norm_order == "fifo"
                    else DoubtQueueItem.created_at.desc()
                )
                rows = session.execute(
                    select(DoubtQueueItem, Question)
                    .join(Question, DoubtQueueItem.question_id == Question.id)
                    .where(DoubtQueueItem.user_id == user.id)
                    .order_by(order_col)
                ).all()
                all_items = [serialize_doubt_item(d_row, q_row) for d_row, q_row in rows]
                summary = _build_doubt_summary(all_items)
                filtered = _filter_doubt_items(
                    all_items,
                    subject=subject,
                    chapter=chapter,
                    topic=topic,
                    source=source,
                    status=status,
                    solved=solved,
                    search=search,
                )
                return {"items": filtered, "summary": summary, "total": len(filtered)}

        return self._run_db_op(
            _pg,
            lambda rest: rest.list_doubt_queue(
                user_id,
                safe_today,
                order=norm_order,
                subject=subject,
                chapter=chapter,
                topic=topic,
                source=source,
                status=status,
                solved=solved,
                search=search,
            ),
        )

    def add_doubt_item(
        self,
        user_id: str,
        question_id: str,
        today_key: str | None = None,
        *,
        source: str = "pyq",
        source_label: str = "",
        note: str = "",
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                q_row = session.get(Question, question_id)
                if q_row is None:
                    raise ValueError(f"Question '{question_id}' not found")

                existing = session.scalar(
                    select(DoubtQueueItem).where(
                        DoubtQueueItem.user_id == user.id,
                        DoubtQueueItem.question_id == question_id,
                    )
                )
                now_dt = _utcnow()
                if existing:
                    if source:
                        existing.source = _normalize_doubt_source(source)
                    if source_label:
                        existing.source_label = source_label[:128]
                    if note:
                        existing.note = note
                    existing.updated_at = now_dt
                    row = existing
                else:
                    row = DoubtQueueItem(
                        user_id=user.id,
                        question_id=question_id,
                        source=_normalize_doubt_source(source),
                        source_label=(source_label or "")[:128],
                        status="unresolved",
                        solve_count=0,
                        attempt_count=0,
                        submissions_json=[],
                        note=note or "",
                        created_at=now_dt,
                        updated_at=now_dt,
                    )
                    session.add(row)
                session.commit()
                return serialize_doubt_item(row, q_row)

        return self._run_db_op(
            _pg,
            lambda rest: rest.add_doubt_item(
                user_id,
                question_id,
                safe_today,
                source=source,
                source_label=source_label,
                note=note,
            ),
        )

    def update_doubt_item(
        self,
        user_id: str,
        question_id: str,
        today_key: str | None = None,
        *,
        status: str | None = None,
        note: str | None = None,
        increment_solve: bool = False,
        selected_answer: str | None = None,
        is_correct: bool | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                row = session.scalar(
                    select(DoubtQueueItem).where(
                        DoubtQueueItem.user_id == user.id,
                        DoubtQueueItem.question_id == question_id,
                    )
                )
                if row is None:
                    raise ValueError("Doubt item not found")
                now_dt = _utcnow()
                if selected_answer is not None and is_correct is not None:
                    next_attempt = int(row.attempt_count or 0) + 1
                    row.attempt_count = next_attempt
                    if is_correct:
                        row.solve_count = int(row.solve_count or 0) + 1
                    subs = list(row.submissions_json or [])
                    subs.append(
                        {
                            "attempt_no": next_attempt,
                            "selected_answer": selected_answer,
                            "is_correct": bool(is_correct),
                            "submitted_at": now_dt.isoformat(),
                        }
                    )
                    row.submissions_json = subs
                elif increment_solve:
                    row.solve_count = int(row.solve_count or 0) + 1

                if status is not None:
                    norm_status = _normalize_doubt_status(status)
                    if norm_status == "resolved" and int(row.solve_count or 0) <= 0:
                        raise ValueError("Solve the question at least once before marking it resolved")
                    row.status = norm_status
                    row.resolved_at = now_dt if norm_status == "resolved" else None
                if note is not None:
                    row.note = note
                row.updated_at = now_dt
                q_row = session.get(Question, question_id)
                session.commit()
                return serialize_doubt_item(row, q_row)

        return self._run_db_op(
            _pg,
            lambda rest: rest.update_doubt_item(
                user_id,
                question_id,
                safe_today,
                status=status,
                note=note,
                increment_solve=increment_solve,
                selected_answer=selected_answer,
                is_correct=is_correct,
            ),
        )

    def delete_doubt_item(
        self, user_id: str, question_id: str, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                row = session.scalar(
                    select(DoubtQueueItem).where(
                        DoubtQueueItem.user_id == user.id,
                        DoubtQueueItem.question_id == question_id,
                    )
                )
                if row is not None:
                    session.delete(row)
                    session.commit()
                return {"deleted": True, "question_id": question_id}

        return self._run_db_op(
            _pg,
            lambda rest: rest.delete_doubt_item(user_id, question_id, safe_today),
        )

    def _pg_load_question_pool(self, session: Session, exam: str) -> list[dict[str, Any]]:
        rows = session.scalars(select(Question).where(Question.exam == exam)).all()
        return [serialize_question_row(r) for r in rows]

    def _pg_load_questions_by_ids(self, session: Session, q_ids: list[str]) -> list[dict[str, Any]]:
        if not q_ids:
            return []
        rows = session.scalars(select(Question).where(Question.id.in_(q_ids))).all()
        by_id = {r.id: serialize_question_row(r) for r in rows}
        return [by_id[qid] for qid in q_ids if qid in by_id]

    def _pg_load_user_filter_sets(self, session: Session, user_id: str) -> tuple[set[str], set[str], set[str]]:
        att_rows = session.scalars(select(UserAttempt).where(UserAttempt.user_id == user_id)).all()
        attempted_ids = {r.question_id for r in att_rows if r.attempted_at is not None}
        wrong_ids = {r.question_id for r in att_rows if r.attempted_at is not None and not r.is_correct}
        dq_rows = session.scalars(
            select(DoubtQueueItem).where(
                DoubtQueueItem.user_id == user_id, DoubtQueueItem.status == "unresolved"
            )
        ).all()
        doubt_ids = {r.question_id for r in dq_rows}
        return attempted_ids, wrong_ids, doubt_ids

    def get_question_by_id(self, question_id: str) -> dict[str, Any] | None:
        rows = self._rest_load_questions_by_ids([question_id])
        return rows[0] if rows else None

    def create_mock_test(
        self, user_id: str, config: dict[str, Any], title: str = "Custom Mock Test", today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                pool = self._pg_load_question_pool(session, str(config.get("exam") or "jee-main"))
                attempted_ids, wrong_ids, doubt_ids = self._pg_load_user_filter_sets(session, user.id)
                questions = _select_mock_questions_from_pool(
                    pool, config=config, attempted_ids=attempted_ids, wrong_ids=wrong_ids, doubt_ids=doubt_ids
                )
                if not questions:
                    raise ValueError("No questions matched your mock test filters.")

                duration_seconds = int(
                    config.get("duration_seconds")
                    or _compute_mock_duration_seconds(
                        len(questions), config.get("subjects"), str(config.get("pace") or "standard")
                    )
                )
                positive_marks = int(config.get("positive_marks") or 4)
                row = MockTestSession(
                    user_id=user.id,
                    title=(title or "Custom Mock Test")[:160],
                    mode="solo",
                    config_json=config,
                    question_ids_json=[str(q["id"]) for q in questions],
                    answers_json={},
                    duration_seconds=duration_seconds,
                    max_score=len(questions) * positive_marks,
                    unattempted_count=len(questions),
                    status="in_progress",
                )
                session.add(row)
                session.commit()
                return serialize_mock_test(row, questions)

        return self._run_db_op(
            _pg, lambda rest: rest.create_mock_test(user_id, config, title, safe_today)
        )

    def get_mock_test(
        self, user_id: str, test_id: str, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                row = session.scalar(
                    select(MockTestSession).where(
                        MockTestSession.id == test_id, MockTestSession.user_id == user.id
                    )
                )
                if row is None:
                    raise ValueError("Mock test not found")
                questions = self._pg_load_questions_by_ids(session, list(row.question_ids_json or []))
                return serialize_mock_test(row, questions)

        return self._run_db_op(_pg, lambda rest: rest.get_mock_test(user_id, test_id, safe_today))

    def submit_mock_test(
        self,
        user_id: str,
        test_id: str,
        answers: dict[str, str],
        time_taken_seconds: int,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                row = session.scalar(
                    select(MockTestSession).where(
                        MockTestSession.id == test_id, MockTestSession.user_id == user.id
                    )
                )
                if row is None:
                    raise ValueError("Mock test not found")
                questions = self._pg_load_questions_by_ids(session, list(row.question_ids_json or []))
                cfg = row.config_json or {}
                pos = int(cfg.get("positive_marks") or 4)
                neg = int(cfg.get("negative_marks") if cfg.get("negative_marks") is not None else 1)
                graded = _grade_mock_answers(questions, answers, pos, neg)

                row.answers_json = answers
                row.time_taken_seconds = max(0, int(time_taken_seconds))
                row.score = graded["score"]
                row.max_score = graded["max_score"]
                row.correct_count = graded["correct_count"]
                row.wrong_count = graded["wrong_count"]
                row.unattempted_count = graded["unattempted_count"]
                row.status = "submitted"
                row.submitted_at = _utcnow()
                session.commit()
                res = serialize_mock_test(row, questions)
                res["by_subject"] = graded["by_subject"]
                return res

        return self._run_db_op(
            _pg,
            lambda rest: rest.submit_mock_test(user_id, test_id, answers, time_taken_seconds, safe_today),
        )

    def list_mock_history(
        self, user_id: str, today_key: str | None = None
    ) -> list[dict[str, Any]]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> list[dict[str, Any]]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                rows = session.scalars(
                    select(MockTestSession)
                    .where(MockTestSession.user_id == user.id)
                    .order_by(desc(MockTestSession.started_at))
                    .limit(20)
                ).all()
                return [serialize_mock_test(r) for r in rows]

        return self._run_db_op(_pg, lambda rest: rest.list_mock_history(user_id, safe_today))

    def create_mock_room(
        self,
        user_id: str,
        host_name: str,
        host_email: str,
        title: str,
        config: dict[str, Any],
        invite_emails: list[str],
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                pool = self._pg_load_question_pool(session, str(config.get("exam") or "jee-main"))
                attempted_ids, wrong_ids, doubt_ids = self._pg_load_user_filter_sets(session, user.id)
                questions = _select_mock_questions_from_pool(
                    pool, config=config, attempted_ids=attempted_ids, wrong_ids=wrong_ids, doubt_ids=doubt_ids
                )
                if not questions:
                    raise ValueError("No questions matched your mock room filters.")

                duration_seconds = int(
                    config.get("duration_seconds")
                    or _compute_mock_duration_seconds(
                        len(questions), config.get("subjects"), str(config.get("pace") or "standard")
                    )
                )
                room = MockRoom(
                    room_code=_generate_room_code(),
                    host_user_id=user.id,
                    host_name=(host_name or "Host")[:120],
                    title=(title or "Friend Mock Room")[:160],
                    config_json=config,
                    question_ids_json=[str(q["id"]) for q in questions],
                    duration_seconds=duration_seconds,
                    status="waiting",
                )
                session.add(room)
                session.flush()

                parts: list[MockRoomParticipant] = [
                    MockRoomParticipant(
                        room_id=room.id,
                        participant_key=user.id,
                        user_id=user.id,
                        email=host_email or "",
                        display_name=(host_name or "Host")[:120],
                        is_host=True,
                        invite_status="joined",
                    )
                ]
                for em in invite_emails:
                    clean_em = em.strip().lower()
                    if clean_em and clean_em != (host_email or "").strip().lower():
                        parts.append(
                            MockRoomParticipant(
                                room_id=room.id,
                                participant_key=f"email:{clean_em}",
                                user_id=None,
                                email=clean_em,
                                display_name=clean_em.split("@")[0][:120],
                                is_host=False,
                                invite_status="invited",
                            )
                        )
                session.add_all(parts)
                session.commit()
                return serialize_mock_room(
                    room, [serialize_mock_participant(p) for p in parts], questions
                )

        return self._run_db_op(
            _pg,
            lambda rest: rest.create_mock_room(
                user_id, host_name, host_email, title, config, invite_emails, safe_today
            ),
        )

    def get_mock_room(
        self, room_code: str, user_id: str, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        code = room_code.strip().upper()

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                self._ensure_pg_progress_user(session, user_id, safe_today)
                room = session.scalar(select(MockRoom).where(MockRoom.room_code == code))
                if room is None:
                    raise ValueError(f"Room '{code}' not found")
                parts = session.scalars(
                    select(MockRoomParticipant)
                    .where(MockRoomParticipant.room_id == room.id)
                    .order_by(MockRoomParticipant.joined_at.asc())
                ).all()
                include_questions = room.status != "waiting" or room.host_user_id == user_id
                questions = (
                    self._pg_load_questions_by_ids(session, list(room.question_ids_json or []))
                    if include_questions
                    else None
                )
                return serialize_mock_room(
                    room, [serialize_mock_participant(p) for p in parts], questions
                )

        return self._run_db_op(_pg, lambda rest: rest.get_mock_room(code, user_id, safe_today))

    def join_mock_room(
        self,
        room_code: str,
        user_id: str,
        display_name: str,
        email: str = "",
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        code = room_code.strip().upper()

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                user = self._ensure_pg_progress_user(session, user_id, safe_today)
                room = session.scalar(select(MockRoom).where(MockRoom.room_code == code))
                if room is None:
                    raise ValueError(f"Room '{code}' not found")
                clean_email = (email or "").strip().lower()
                if clean_email:
                    inv = session.get(MockRoomParticipant, (room.id, f"email:{clean_email}"))
                    if inv is not None:
                        session.delete(inv)
                existing = session.get(MockRoomParticipant, (room.id, user.id))
                if existing is None:
                    session.add(
                        MockRoomParticipant(
                            room_id=room.id,
                            participant_key=user.id,
                            user_id=user.id,
                            email=clean_email,
                            display_name=(display_name or "Friend")[:120],
                            is_host=room.host_user_id == user.id,
                            invite_status="in_progress" if room.status == "active" else "joined",
                        )
                    )
                session.commit()
                return self.get_mock_room(code, user.id, safe_today)

        return self._run_db_op(
            _pg, lambda rest: rest.join_mock_room(code, user_id, display_name, email, safe_today)
        )

    def invite_to_mock_room(
        self, room_code: str, host_user_id: str, emails: list[str], today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        code = room_code.strip().upper()

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                room = session.scalar(select(MockRoom).where(MockRoom.room_code == code))
                if room is None:
                    raise ValueError(f"Room '{code}' not found")
                if room.host_user_id != host_user_id:
                    raise PermissionError("Only the room host can send invitations")
                for em in emails:
                    clean_em = em.strip().lower()
                    if not clean_em:
                        continue
                    key = f"email:{clean_em}"
                    if session.get(MockRoomParticipant, (room.id, key)) is None:
                        session.add(
                            MockRoomParticipant(
                                room_id=room.id,
                                participant_key=key,
                                user_id=None,
                                email=clean_em,
                                display_name=clean_em.split("@")[0][:120],
                                is_host=False,
                                invite_status="invited",
                            )
                        )
                session.commit()
                return self.get_mock_room(code, host_user_id, safe_today)

        return self._run_db_op(
            _pg, lambda rest: rest.invite_to_mock_room(code, host_user_id, emails, safe_today)
        )

    def start_mock_room(
        self, room_code: str, host_user_id: str, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        code = room_code.strip().upper()

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                room = session.scalar(select(MockRoom).where(MockRoom.room_code == code))
                if room is None:
                    raise ValueError(f"Room '{code}' not found")
                if room.host_user_id != host_user_id:
                    raise PermissionError("Only the room host can start the mock test")
                if room.status == "waiting":
                    room.status = "active"
                    room.started_at = _utcnow()
                    parts = session.scalars(
                        select(MockRoomParticipant).where(MockRoomParticipant.room_id == room.id)
                    ).all()
                    for p in parts:
                        if p.invite_status == "joined":
                            p.invite_status = "in_progress"
                    session.commit()
                return self.get_mock_room(code, host_user_id, safe_today)

        return self._run_db_op(
            _pg, lambda rest: rest.start_mock_room(code, host_user_id, safe_today)
        )

    def update_mock_room_progress(
        self, room_code: str, user_id: str, answered_count: int, today_key: str | None = None
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        code = room_code.strip().upper()

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                room = session.scalar(select(MockRoom).where(MockRoom.room_code == code))
                if room is None:
                    raise ValueError(f"Room '{code}' not found")
                p = session.get(MockRoomParticipant, (room.id, user_id))
                if p is not None:
                    p.answered_count = max(0, int(answered_count))
                    session.commit()
                return {"ok": True}

        return self._run_db_op(
            _pg, lambda rest: rest.update_mock_room_progress(code, user_id, answered_count, safe_today)
        )

    def submit_mock_room(
        self,
        room_code: str,
        user_id: str,
        answers: dict[str, str],
        time_taken_seconds: int,
        today_key: str | None = None,
    ) -> dict[str, Any]:
        safe_today = _normalize_date_key(today_key)
        code = room_code.strip().upper()

        def _pg() -> dict[str, Any]:
            with self._session_scope() as session:
                room = session.scalar(select(MockRoom).where(MockRoom.room_code == code))
                if room is None:
                    raise ValueError(f"Room '{code}' not found")
                questions = self._pg_load_questions_by_ids(session, list(room.question_ids_json or []))
                cfg = room.config_json or {}
                pos = int(cfg.get("positive_marks") or 4)
                neg = int(cfg.get("negative_marks") if cfg.get("negative_marks") is not None else 1)
                graded = _grade_mock_answers(questions, answers, pos, neg)
                answered_count = sum(1 for v in answers.values() if str(v or "").strip())

                p = session.get(MockRoomParticipant, (room.id, user_id))
                if p is not None:
                    p.invite_status = "submitted"
                    p.answered_count = answered_count
                    p.score = graded["score"]
                    p.correct_count = graded["correct_count"]
                    p.wrong_count = graded["wrong_count"]
                    p.time_taken_seconds = max(0, int(time_taken_seconds))
                    p.answers_json = answers
                    p.submitted_at = _utcnow()
                    session.commit()
                res = self.get_mock_room(code, user_id, safe_today)
                res["by_subject"] = graded["by_subject"]
                return res

        return self._run_db_op(
            _pg,
            lambda rest: rest.submit_mock_room(code, user_id, answers, time_taken_seconds, safe_today),
        )

    def get_question_by_id(self, question_id: str) -> dict[str, Any] | None:
        def _pg() -> dict[str, Any] | None:
            with self._session_scope() as session:
                row = session.get(Question, question_id)
                return serialize_question_row(row) if row is not None else None

        return self._run_db_op(_pg, lambda rest: rest.get_question_by_id(question_id))


db = DatabaseManager()
