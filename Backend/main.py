from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import logging
import os
from pathlib import Path
import re
import secrets
import time
from typing import Any
from urllib.parse import urlencode
import uuid

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
import httpx
import jwt
from pydantic import BaseModel, Field

from ai_hint_service import generate_question_hints
from cache import redis_cache
from db import ProgressSchemaNotReadyError, db
import email_service
from youtube_service import StudyFilterError, youtube_study_service

logger = logging.getLogger("rankup.api")

load_dotenv(Path(__file__).with_name(".env"))

WHATSAPP_SERVICE_URL = os.getenv("WHATSAPP_SERVICE_URL", "http://127.0.0.1:3002").rstrip("/")
OTP_EXPIRY_SECONDS = int(os.getenv("OTP_EXPIRY_SECONDS", "300"))
OTP_COOLDOWN_SECONDS = int(os.getenv("OTP_COOLDOWN_SECONDS", "25"))
OTP_MAX_ATTEMPTS = int(os.getenv("OTP_MAX_ATTEMPTS", "5"))
OTP_SECRET = os.getenv("OTP_SECRET", secrets.token_hex(32)).encode("utf-8")
SESSION_SECRET = os.getenv("SESSION_SECRET", secrets.token_hex(32))
SESSION_COOKIE_NAME = "rankup_session"
SESSION_TTL_DAYS = 7

GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "").strip()
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()

ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000,http://10.10.180.45:3000",
    ).split(",")
    if origin.strip()
]


def _normalize_phone(raw_phone: str, raw_country_code: str) -> tuple[str, str, str]:
    country = re.sub(r"\D", "", raw_country_code) or "91"
    digits = re.sub(r"\D", "", raw_phone)
    if len(digits) == 10 + len(country) and digits.startswith(country):
        digits = digits[len(country) :]
    if len(digits) != 10:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid 10-digit mobile number.",
        )
    full_phone = f"{country}{digits}"
    return digits, country, full_phone


def _hash_otp(full_phone: str, otp: str) -> str:
    return hmac.new(
        OTP_SECRET, f"{full_phone}:{otp}".encode("utf-8"), hashlib.sha256
    ).hexdigest()


def _create_session_token(user: dict[str, Any]) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": user["id"],
        "email": user.get("email"),
        "name": user.get("name"),
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=SESSION_TTL_DAYS)).timestamp()),
    }
    return jwt.encode(payload, SESSION_SECRET, algorithm="HS256")


def _extract_token(request: Request, authorization: str | None) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    cookie_token = request.cookies.get(SESSION_COOKIE_NAME)
    return cookie_token.strip() if cookie_token else None


def _decode_session_token(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None
    try:
        decoded = jwt.decode(token, SESSION_SECRET, algorithms=["HS256"])
        return decoded if isinstance(decoded, dict) else None
    except jwt.PyJWTError:
        return None


class SendOtpRequest(BaseModel):
    phone: str = Field(..., max_length=24)
    country_code: str = Field(default="91", min_length=1, max_length=4)


class VerifyOtpRequest(BaseModel):
    phone: str = Field(..., max_length=24)
    otp: str = Field(..., max_length=12)
    country_code: str = Field(default="91", min_length=1, max_length=4)


class GoogleCallbackRequest(BaseModel):
    code: str = Field(..., min_length=1)
    redirect_uri: str = Field(..., min_length=1)


class SaveProfileRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    stream: str = Field(..., min_length=1, max_length=32)
    class_level: str = Field(..., min_length=1, max_length=64)
    exam_year: str = Field(..., min_length=1, max_length=16)
    exams: list[str] = Field(..., min_length=1)


class RecordAttemptRequest(BaseModel):
    question_id: str = Field(..., min_length=1, max_length=64)
    selected_answer: str = Field(..., min_length=1, max_length=64)
    today_key: str | None = Field(default=None, max_length=16)


class ToggleBookmarkRequest(BaseModel):
    question_id: str = Field(..., min_length=1, max_length=64)
    today_key: str | None = Field(default=None, max_length=16)


class UpdateDailyGoalRequest(BaseModel):
    daily_goal: int = Field(..., ge=5, le=200)
    today_key: str | None = Field(default=None, max_length=16)


class LastChapterRequest(BaseModel):
    subject: str = Field(..., min_length=1, max_length=32)
    chapter: str = Field(..., min_length=1, max_length=128)
    today_key: str | None = Field(default=None, max_length=16)


class RecordTestHistoryRequest(BaseModel):
    subject: str = Field(..., min_length=1, max_length=32)
    chapter: str = Field(..., min_length=1, max_length=128)
    attempted_count: int = Field(..., ge=0, le=500)
    correct_count: int = Field(..., ge=0, le=500)
    total_count: int = Field(..., ge=1, le=500)
    today_key: str | None = Field(default=None, max_length=16)


class SaveVideoRequest(BaseModel):
    item_id: str = Field(..., min_length=1, max_length=64)
    item_type: str = Field(default="video", pattern="^(video|playlist)$")
    title: str = Field(..., min_length=1, max_length=400)
    channel_title: str = Field(default="", max_length=200)
    thumbnail_url: str = Field(default="", max_length=512)
    duration_label: str = Field(default="", max_length=32)
    video_count: int = Field(default=1, ge=1, le=500)
    is_saved: bool = True
    today_key: str | None = Field(default=None, max_length=16)


class TrackVideoRequest(BaseModel):
    item_id: str = Field(..., min_length=1, max_length=64)
    item_type: str = Field(default="video", pattern="^(video|playlist)$")
    title: str = Field(default="", max_length=400)
    channel_title: str = Field(default="", max_length=200)
    thumbnail_url: str = Field(default="", max_length=512)
    duration_label: str = Field(default="", max_length=32)
    video_count: int = Field(default=1, ge=1, le=500)
    last_video_id: str | None = Field(default=None, max_length=32)
    last_video_title: str | None = Field(default=None, max_length=400)
    watched_seconds: int = Field(default=0, ge=0, le=86400)
    progress_percent: int = Field(default=0, ge=0, le=100)
    toggle_completed_video_id: str | None = Field(default=None, max_length=32)
    mark_completed: bool | None = None
    today_key: str | None = Field(default=None, max_length=16)


class AddDoubtRequest(BaseModel):
    question_id: str = Field(..., min_length=1, max_length=36)
    source: str = Field(default="pyq", pattern="^(pyq|mock_test|friend_room)$")
    source_label: str = Field(default="", max_length=128)
    note: str = Field(default="", max_length=2000)
    today_key: str | None = Field(default=None, max_length=16)


class UpdateDoubtRequest(BaseModel):
    status: str | None = Field(default=None, pattern="^(unresolved|resolved)$")
    note: str | None = Field(default=None, max_length=2000)
    increment_solve: bool = False
    selected_answer: str | None = Field(default=None, max_length=64)
    is_correct: bool | None = None
    today_key: str | None = Field(default=None, max_length=16)


class MockTestConfigPayload(BaseModel):
    exam: str = Field(default="jee-main", max_length=64)
    subjects: list[str] = Field(default_factory=list)
    chapters: list[str] = Field(default_factory=list)
    topics: list[str] = Field(default_factory=list)
    years: list[int] = Field(default_factory=list)
    question_types: list[str] = Field(default_factory=list)
    attempt_filter: str = Field(
        default="all", pattern="^(all|unattempted|attempted|mistakes|doubt_queue)$"
    )
    question_count: int = Field(default=0, ge=0, le=100)
    auto_count: bool = True
    pace: str = Field(default="standard", pattern="^(standard|speed)$")
    duration_seconds: int | None = Field(default=None, ge=60, le=18000)
    positive_marks: int = Field(default=4, ge=1, le=10)
    negative_marks: int = Field(default=1, ge=0, le=5)
    balanced_split: bool = True


class CreateMockTestRequest(BaseModel):
    title: str = Field(default="Custom Mock Test", max_length=160)
    config: MockTestConfigPayload
    today_key: str | None = Field(default=None, max_length=16)


class SubmitMockTestRequest(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)
    time_taken_seconds: int = Field(default=0, ge=0, le=36000)
    today_key: str | None = Field(default=None, max_length=16)


class CreateMockRoomRequest(BaseModel):
    title: str = Field(default="Friend Mock Room", max_length=160)
    host_name: str = Field(default="Host", max_length=120)
    host_email: str = Field(default="", max_length=255)
    config: MockTestConfigPayload
    invite_emails: list[str] = Field(default_factory=list)
    today_key: str | None = Field(default=None, max_length=16)


class JoinMockRoomRequest(BaseModel):
    display_name: str = Field(default="Friend", max_length=120)
    email: str = Field(default="", max_length=255)
    today_key: str | None = Field(default=None, max_length=16)


class InviteMockRoomRequest(BaseModel):
    emails: list[str] = Field(default_factory=list)
    host_name: str = Field(default="Host", max_length=120)
    today_key: str | None = Field(default=None, max_length=16)


class ProgressMockRoomRequest(BaseModel):
    answered_count: int = Field(default=0, ge=0, le=200)
    today_key: str | None = Field(default=None, max_length=16)


class QuestionHintRequest(BaseModel):
    question_id: str = Field(..., min_length=1, max_length=36)


def _resolve_progress_user_id(
    request: Request,
    authorization: str | None,
    x_rankup_guest_id: str | None,
) -> str:
    token = _extract_token(request, authorization)
    claims = _decode_session_token(token)
    if claims and claims.get("sub"):
        return str(claims["sub"])

    if x_rankup_guest_id:
        try:
            return str(uuid.UUID(x_rankup_guest_id.strip()))
        except ValueError:
            pass

    raise HTTPException(status_code=401, detail="Not authenticated.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await asyncio.to_thread(db.init)
    try:
        yield
    finally:
        await asyncio.to_thread(db.close)
        await asyncio.to_thread(redis_cache.close)


app = FastAPI(
    title="Rank Up Backend API",
    version="1.2.0",
    description="FastAPI backend handling Google OAuth, WhatsApp OTP, and Supabase persistence.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "rankup-fastapi",
        "database": db.mode,
        "database_error": db.last_error,
        "redis": redis_cache.status(),
        "google_oauth_configured": bool(GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET),
        "resend_email_configured": email_service.is_configured(),
        "gmail_smtp_configured": email_service.is_smtp_configured(),
    }


@app.get("/api/auth/google/url")
async def google_auth_url(redirect_uri: str) -> dict[str, Any]:
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        raise HTTPException(
            status_code=503,
            detail="Google OAuth is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to Backend/.env.",
        )

    params = urlencode(
        {
            "client_id": GOOGLE_CLIENT_ID,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "offline",
            "prompt": "select_account",
        }
    )
    return {
        "configured": True,
        "auth_url": f"https://accounts.google.com/o/oauth2/v2/auth?{params}",
    }


@app.post("/api/auth/google/callback")
async def google_auth_callback(payload: GoogleCallbackRequest) -> dict[str, Any]:
    if not GOOGLE_CLIENT_ID or not GOOGLE_CLIENT_SECRET:
        raise HTTPException(
            status_code=503,
            detail="Google OAuth is not configured in Backend/.env.",
        )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            token_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": payload.code,
                    "client_id": GOOGLE_CLIENT_ID,
                    "client_secret": GOOGLE_CLIENT_SECRET,
                    "redirect_uri": payload.redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not reach Google OAuth server.") from exc

    token_data = token_resp.json() if token_resp.content else {}
    if token_resp.status_code != 200 or not token_data.get("id_token"):
        err_desc = (
            token_data.get("error_description")
            or token_data.get("error")
            or "Google sign-in failed."
        )
        raise HTTPException(status_code=400, detail=str(err_desc))

    try:
        id_info = await asyncio.to_thread(
            google_id_token.verify_oauth2_token,
            token_data["id_token"],
            google_requests.Request(),
            GOOGLE_CLIENT_ID,
            clock_skew_in_seconds=120,
        )
    except Exception as exc:
        logger.warning("Google ID token verification failed (%s): %s", type(exc).__name__, exc)
        raise HTTPException(status_code=401, detail="Invalid Google ID token.") from exc

    google_sub = str(id_info.get("sub") or "")
    email = str(id_info.get("email") or "").strip().lower()
    name = str(id_info.get("name") or "").strip() or (
        email.split("@")[0] if email else "Rank Up Student"
    )
    picture = str(id_info.get("picture") or "").strip() or None

    if not google_sub or not email:
        raise HTTPException(status_code=400, detail="Google account did not return an email address.")

    user, is_first_google_login = await asyncio.to_thread(
        db.upsert_google_user_with_status, google_sub, email, name, picture
    )
    if is_first_google_login:
        await email_service.send_welcome_email(email, str(user.get("name") or name))
    return {
        "authenticated": True,
        "session_token": _create_session_token(user),
        "user": user,
    }


@app.get("/api/auth/me")
async def auth_me(
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    token = _extract_token(request, authorization)
    claims = _decode_session_token(token)
    if not claims or not claims.get("sub"):
        return {"authenticated": False, "user": None}
    user = await asyncio.to_thread(db.get_user_by_id, str(claims["sub"]))
    if not user:
        return {"authenticated": False, "user": None}
    return {"authenticated": True, "user": user}


@app.get("/api/auth/whatsapp/status")
async def whatsapp_status() -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{WHATSAPP_SERVICE_URL}/status")
            resp.raise_for_status()
            return resp.json()
    except httpx.HTTPError as exc:
        return {
            "status": "offline",
            "ready": False,
            "qrDataUrl": None,
            "phoneNumber": None,
            "pushname": None,
            "lastError": f"WhatsApp service unreachable: {exc}",
        }


@app.post("/api/auth/send-otp")
async def send_otp(payload: SendOtpRequest) -> dict[str, Any]:
    local_digits, country, full_phone = _normalize_phone(payload.phone, payload.country_code)
    now = time.time()

    existing = await asyncio.to_thread(db.get_otp, full_phone)
    if existing and (now - float(existing["sent_at"])) < OTP_COOLDOWN_SECONDS:
        remaining = int(OTP_COOLDOWN_SECONDS - (now - float(existing["sent_at"]))) + 1
        raise HTTPException(
            status_code=429,
            detail=f"Please wait {remaining}s before requesting another OTP.",
        )

    otp = f"{secrets.randbelow(900000) + 100000}"
    message = (
        "*Rank Up*\n"
        "_Learn From Anywhere, Practice From Here._\n\n"
        f"Your verification OTP is: *{otp}*\n\n"
        f"- Valid for {OTP_EXPIRY_SECONDS // 60} minutes\n"
        "- Do not share this code with anyone\n\n"
        "Sent by *Rank Up*"
    )

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                f"{WHATSAPP_SERVICE_URL}/send-otp",
                json={
                    "phone": local_digits,
                    "countryCode": country,
                    "message": message,
                },
            )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=503,
            detail="WhatsApp sender service is not running. Start Backend/whatsapp-service first.",
        ) from exc

    resp_data: dict[str, Any] = {}
    try:
        parsed_body = resp.json()
        if isinstance(parsed_body, dict):
            resp_data = parsed_body
    except ValueError:
        pass

    if resp.status_code != 200:
        err_msg = str(resp_data.get("error") or "Failed to send WhatsApp OTP.")
        status_code = 400 if resp.status_code == 400 else 503
        raise HTTPException(status_code=status_code, detail=err_msg)

    otp_digest = _hash_otp(full_phone, otp)
    await asyncio.to_thread(db.upsert_otp, full_phone, otp_digest, now + OTP_EXPIRY_SECONDS, now)

    return {
        "sent": True,
        "message": f"OTP is sent to your WhatsApp (+{country} {local_digits}).",
        "expires_in_seconds": OTP_EXPIRY_SECONDS,
        "sender_phone": resp_data.get("senderPhone"),
        "sender_name": resp_data.get("senderName"),
    }


@app.post("/api/auth/verify-otp")
async def verify_otp(
    payload: VerifyOtpRequest,
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    _, _, full_phone = _normalize_phone(payload.phone, payload.country_code)
    clean_otp = re.sub(r"\D", "", payload.otp)
    if len(clean_otp) != 6:
        raise HTTPException(status_code=400, detail="Please enter the 6-digit OTP.")

    now = time.time()
    record = await asyncio.to_thread(db.get_otp, full_phone)
    if not record:
        raise HTTPException(
            status_code=400,
            detail="No active OTP found for this number. Please request a new OTP.",
        )

    if now > float(record["expires_at"]):
        await asyncio.to_thread(db.delete_otp, full_phone)
        raise HTTPException(
            status_code=400,
            detail="OTP expired. Please request a new OTP.",
        )

    attempts = int(record["attempts"])
    if attempts >= OTP_MAX_ATTEMPTS:
        await asyncio.to_thread(db.delete_otp, full_phone)
        raise HTTPException(
            status_code=400,
            detail="Too many incorrect attempts. Please request a new OTP.",
        )

    expected_digest = _hash_otp(full_phone, clean_otp)
    if not hmac.compare_digest(str(record["otp_hash"]), expected_digest):
        next_attempts = attempts + 1
        if next_attempts >= OTP_MAX_ATTEMPTS:
            await asyncio.to_thread(db.delete_otp, full_phone)
            raise HTTPException(
                status_code=400,
                detail="Too many incorrect attempts. Please request a new OTP.",
            )
        await asyncio.to_thread(db.set_otp_attempts, full_phone, next_attempts)
        raise HTTPException(
            status_code=400,
            detail="Invalid OTP. Please check your WhatsApp and try again.",
        )

    await asyncio.to_thread(db.delete_otp, full_phone)

    token = _extract_token(request, authorization)
    claims = _decode_session_token(token)
    active_user_id = str(claims["sub"]) if claims and claims.get("sub") else None

    user = await asyncio.to_thread(db.link_verified_phone, full_phone, active_user_id)
    return {
        "verified": True,
        "phone": full_phone,
        "session_token": _create_session_token(user),
        "user": user,
    }


@app.post("/api/auth/profile")
async def save_profile(
    payload: SaveProfileRequest,
    request: Request,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    token = _extract_token(request, authorization)
    claims = _decode_session_token(token)
    if not claims or not claims.get("sub"):
        raise HTTPException(status_code=401, detail="Not authenticated.")

    updated = await asyncio.to_thread(
        db.update_user_profile,
        str(claims["sub"]),
        payload.name.strip(),
        payload.stream.strip(),
        payload.class_level.strip(),
        payload.exam_year.strip(),
        payload.exams,
    )
    if not updated:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    return {"saved": True, "user": updated}


@app.get("/api/questions/summary")
async def questions_summary(exam: str = Query(default="jee-main", max_length=64)) -> dict[str, Any]:
    # Direct summary query (cached in DB manager) eliminates redundant table_exists round-trip.
    return await asyncio.to_thread(db.get_question_summary, exam)


@app.get("/api/questions")
async def list_questions(
    exam: str = Query(default="jee-main", max_length=64),
    subject: str | None = Query(default=None, max_length=32),
    chapter: str | None = Query(default=None, max_length=128),
    year: int | None = Query(default=None, ge=1990, le=2035),
    question_type: str | None = Query(default=None, max_length=16),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    result = await asyncio.to_thread(
        db.list_questions,
        exam=exam,
        subject=subject,
        chapter=chapter,
        year=year,
        question_type=question_type,
        limit=limit,
        offset=offset,
    )
    if result is None:
        raise HTTPException(
            status_code=503,
            detail="rankup_questions table is not created in Supabase yet. Run Backend/schema.sql first.",
        )
    return result


@app.get("/api/progress")
async def get_progress(
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(db.get_user_progress, user_id, today_key)
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/progress/attempt")
async def post_progress_attempt(
    payload: RecordAttemptRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.record_question_attempt,
            user_id,
            payload.question_id,
            payload.selected_answer,
            payload.today_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/progress/bookmark")
async def post_progress_bookmark(
    payload: ToggleBookmarkRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.toggle_bookmark, user_id, payload.question_id, payload.today_key
        )
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/progress/daily-goal")
async def post_progress_daily_goal(
    payload: UpdateDailyGoalRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.update_daily_goal_target, user_id, payload.daily_goal, payload.today_key
        )
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/progress/last-chapter")
async def post_progress_last_chapter(
    payload: LastChapterRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        await asyncio.to_thread(
            db.update_last_opened_chapter,
            user_id,
            payload.subject,
            payload.chapter,
            payload.today_key,
        )
        return {"saved": True}
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/progress/test-history")
async def post_progress_test_history(
    payload: RecordTestHistoryRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.record_test_history,
            user_id,
            payload.subject,
            payload.chapter,
            payload.attempted_count,
            payload.correct_count,
            payload.total_count,
            payload.today_key,
        )
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/videos/search")
async def search_study_videos(
    q: str = Query(default="JEE Main One Shot", max_length=120),
    type: str = Query(default="all", pattern="^(all|oneshot|video|playlist)$"),
) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(youtube_study_service.search_study_content, q, type)
    except StudyFilterError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"YouTube API error ({exc.response.status_code}).",
        ) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"YouTube search unavailable: {exc}") from exc


@app.get("/api/videos/playlist")
async def get_study_playlist_lessons(
    playlist_id: str = Query(..., min_length=8, max_length=64),
) -> dict[str, Any]:
    try:
        return await asyncio.to_thread(youtube_study_service.get_playlist_lessons, playlist_id)
    except StudyFilterError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"YouTube playlist API error ({exc.response.status_code}).",
        ) from exc
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"YouTube playlist unavailable: {exc}") from exc


@app.get("/api/videos/saved")
async def get_saved_study_videos(
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        items = await asyncio.to_thread(db.list_saved_videos, user_id)
        return {"items": items}
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/videos/save")
async def post_save_study_video(
    payload: SaveVideoRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        item = await asyncio.to_thread(
            db.save_video_item,
            user_id,
            payload.item_id,
            payload.item_type,
            payload.title,
            payload.channel_title,
            payload.thumbnail_url,
            payload.duration_label,
            payload.video_count,
            payload.is_saved,
            payload.today_key,
        )
        return {"item": item}
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/doubts")
async def get_doubt_queue(
    request: Request,
    order: str = Query(default="fifo", pattern="^(fifo|lifo)$"),
    subject: str | None = Query(default=None, max_length=32),
    chapter: str | None = Query(default=None, max_length=128),
    topic: str | None = Query(default=None, max_length=128),
    source: str | None = Query(default=None, max_length=32),
    status: str | None = Query(default=None, max_length=24),
    solved: str | None = Query(default=None, pattern="^(solved|unsolved)$"),
    q: str | None = Query(default=None, max_length=120),
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.list_doubt_queue,
            user_id,
            today_key,
            order=order,
            subject=subject,
            chapter=chapter,
            topic=topic,
            source=source,
            status=status,
            solved=solved,
            search=q,
        )
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/doubts")
async def post_doubt_item(
    payload: AddDoubtRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        item = await asyncio.to_thread(
            db.add_doubt_item,
            user_id,
            payload.question_id,
            payload.today_key,
            source=payload.source,
            source_label=payload.source_label,
            note=payload.note,
        )
        return {"item": item}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.patch("/api/doubts/{question_id}")
async def patch_doubt_item(
    question_id: str,
    payload: UpdateDoubtRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        item = await asyncio.to_thread(
            db.update_doubt_item,
            user_id,
            question_id,
            payload.today_key,
            status=payload.status,
            note=payload.note,
            increment_solve=payload.increment_solve,
            selected_answer=payload.selected_answer,
            is_correct=payload.is_correct,
        )
        return {"item": item}
    except ValueError as exc:
        code = 400 if "Solve the question" in str(exc) else 404
        raise HTTPException(status_code=code, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.delete("/api/doubts/{question_id}")
async def delete_doubt_item(
    question_id: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(db.delete_doubt_item, user_id, question_id, today_key)
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


async def _dispatch_room_invites(
    *,
    emails: list[str],
    host_name: str,
    room: dict[str, Any],
) -> list[dict[str, Any]]:
    app_url = os.getenv("APP_PUBLIC_URL", "http://localhost:3000").rstrip("/")
    room_code = str(room["room_code"])
    join_url = f"{app_url}/practice/mock-tests?room={room_code}"
    cfg = room.get("config") or {}
    subjects = cfg.get("subjects") or []
    subjects_label = ", ".join(subjects) if subjects else "Physics, Chemistry, Mathematics"
    q_count = len(room.get("question_ids") or [])
    dur_mins = max(1, round(int(room.get("duration_seconds") or 3600) / 60))

    results: list[dict[str, Any]] = []
    for raw_email in emails:
        clean_em = raw_email.strip().lower()
        if not clean_em or "@" not in clean_em:
            continue
        res = await email_service.send_mock_room_invite_email(
            to_email=clean_em,
            host_name=host_name,
            room_code=room_code,
            title=str(room.get("title") or "Friend Mock Room"),
            subjects_label=subjects_label,
            question_count=q_count,
            duration_minutes=dur_mins,
            join_url=join_url,
        )
        results.append({"email": clean_em, **res})
    return results


@app.post("/api/mock-tests")
async def post_create_mock_test(
    payload: CreateMockTestRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        test = await asyncio.to_thread(
            db.create_mock_test,
            user_id,
            payload.config.model_dump(),
            payload.title,
            payload.today_key,
        )
        return {"test": test}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mock-tests")
async def get_mock_tests_history(
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    items = await asyncio.to_thread(db.list_mock_history, user_id, today_key)
    return {"items": items}


@app.get("/api/mock-tests/{test_id}")
async def get_single_mock_test(
    test_id: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        test = await asyncio.to_thread(db.get_mock_test, user_id, test_id, today_key)
        return {"test": test}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-tests/{test_id}/submit")
async def post_submit_mock_test(
    test_id: str,
    payload: SubmitMockTestRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        test = await asyncio.to_thread(
            db.submit_mock_test,
            user_id,
            test_id,
            payload.answers,
            payload.time_taken_seconds,
            payload.today_key,
        )
        return {"test": test}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms")
async def post_create_mock_room(
    payload: CreateMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.create_mock_room,
            user_id,
            payload.host_name,
            payload.host_email,
            payload.title,
            payload.config.model_dump(),
            payload.invite_emails,
            payload.today_key,
        )
        invite_results = await _dispatch_room_invites(
            emails=payload.invite_emails,
            host_name=payload.host_name,
            room=room,
        )
        return {"room": room, "invites": invite_results}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mock-rooms/{room_code}")
async def get_mock_room_state(
    room_code: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(db.get_mock_room, room_code, user_id, today_key)
        return {"room": room, "viewer_user_id": user_id}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/questions/hint")
async def post_question_hint(
    payload: QuestionHintRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    question = await asyncio.to_thread(db.get_question_by_id, payload.question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return await generate_question_hints(question)


@app.post("/api/mock-rooms/{room_code}/join")
async def post_join_mock_room(
    room_code: str,
    payload: JoinMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.join_mock_room,
            room_code,
            user_id,
            payload.display_name,
            payload.email,
            payload.today_key,
        )
        return {"room": room, "viewer_user_id": user_id}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/questions/hint")
async def post_question_hint(
    payload: QuestionHintRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    question = await asyncio.to_thread(db.get_question_by_id, payload.question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return await generate_question_hints(question)


@app.post("/api/mock-rooms/{room_code}/invite")
async def post_invite_mock_room(
    room_code: str,
    payload: InviteMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.invite_to_mock_room, room_code, user_id, payload.emails, payload.today_key
        )
        invite_results = await _dispatch_room_invites(
            emails=payload.emails,
            host_name=payload.host_name,
            room=room,
        )
        return {"room": room, "invites": invite_results}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms/{room_code}/start")
async def post_start_mock_room(
    room_code: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(db.start_mock_room, room_code, user_id, today_key)
        return {"room": room, "viewer_user_id": user_id}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms/{room_code}/progress")
async def post_progress_mock_room(
    room_code: str,
    payload: ProgressMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.update_mock_room_progress,
            room_code,
            user_id,
            payload.answered_count,
            payload.today_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms/{room_code}/submit")
async def post_submit_mock_room(
    room_code: str,
    payload: SubmitMockTestRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.submit_mock_room,
            room_code,
            user_id,
            payload.answers,
            payload.time_taken_seconds,
            payload.today_key,
        )
        return {"room": room, "viewer_user_id": user_id}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/questions/hint")
async def post_question_hint(
    payload: QuestionHintRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    question = await asyncio.to_thread(db.get_question_by_id, payload.question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return await generate_question_hints(question)


@app.post("/api/videos/track")
async def post_track_study_video(
    payload: TrackVideoRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        item = await asyncio.to_thread(
            db.track_video_progress,
            user_id,
            payload.item_id,
            payload.item_type,
            payload.title,
            payload.channel_title,
            payload.thumbnail_url,
            payload.duration_label,
            payload.video_count,
            payload.last_video_id,
            payload.last_video_title,
            payload.watched_seconds,
            payload.progress_percent,
            payload.toggle_completed_video_id,
            payload.mark_completed,
            payload.today_key,
        )
        return {"item": item}
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/doubts")
async def get_doubt_queue(
    request: Request,
    order: str = Query(default="fifo", pattern="^(fifo|lifo)$"),
    subject: str | None = Query(default=None, max_length=32),
    chapter: str | None = Query(default=None, max_length=128),
    topic: str | None = Query(default=None, max_length=128),
    source: str | None = Query(default=None, max_length=32),
    status: str | None = Query(default=None, max_length=24),
    solved: str | None = Query(default=None, pattern="^(solved|unsolved)$"),
    q: str | None = Query(default=None, max_length=120),
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.list_doubt_queue,
            user_id,
            today_key,
            order=order,
            subject=subject,
            chapter=chapter,
            topic=topic,
            source=source,
            status=status,
            solved=solved,
            search=q,
        )
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/api/doubts")
async def post_doubt_item(
    payload: AddDoubtRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        item = await asyncio.to_thread(
            db.add_doubt_item,
            user_id,
            payload.question_id,
            payload.today_key,
            source=payload.source,
            source_label=payload.source_label,
            note=payload.note,
        )
        return {"item": item}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.patch("/api/doubts/{question_id}")
async def patch_doubt_item(
    question_id: str,
    payload: UpdateDoubtRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        item = await asyncio.to_thread(
            db.update_doubt_item,
            user_id,
            question_id,
            payload.today_key,
            status=payload.status,
            note=payload.note,
            increment_solve=payload.increment_solve,
            selected_answer=payload.selected_answer,
            is_correct=payload.is_correct,
        )
        return {"item": item}
    except ValueError as exc:
        code = 400 if "Solve the question" in str(exc) else 404
        raise HTTPException(status_code=code, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.delete("/api/doubts/{question_id}")
async def delete_doubt_item(
    question_id: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(db.delete_doubt_item, user_id, question_id, today_key)
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


async def _dispatch_room_invites(
    *,
    emails: list[str],
    host_name: str,
    room: dict[str, Any],
) -> list[dict[str, Any]]:
    app_url = os.getenv("APP_PUBLIC_URL", "http://localhost:3000").rstrip("/")
    room_code = str(room["room_code"])
    join_url = f"{app_url}/practice/mock-tests?room={room_code}"
    cfg = room.get("config") or {}
    subjects = cfg.get("subjects") or []
    subjects_label = ", ".join(subjects) if subjects else "Physics, Chemistry, Mathematics"
    q_count = len(room.get("question_ids") or [])
    dur_mins = max(1, round(int(room.get("duration_seconds") or 3600) / 60))

    results: list[dict[str, Any]] = []
    for raw_email in emails:
        clean_em = raw_email.strip().lower()
        if not clean_em or "@" not in clean_em:
            continue
        res = await email_service.send_mock_room_invite_email(
            to_email=clean_em,
            host_name=host_name,
            room_code=room_code,
            title=str(room.get("title") or "Friend Mock Room"),
            subjects_label=subjects_label,
            question_count=q_count,
            duration_minutes=dur_mins,
            join_url=join_url,
        )
        results.append({"email": clean_em, **res})
    return results


@app.post("/api/mock-tests")
async def post_create_mock_test(
    payload: CreateMockTestRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        test = await asyncio.to_thread(
            db.create_mock_test,
            user_id,
            payload.config.model_dump(),
            payload.title,
            payload.today_key,
        )
        return {"test": test}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mock-tests")
async def get_mock_tests_history(
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    items = await asyncio.to_thread(db.list_mock_history, user_id, today_key)
    return {"items": items}


@app.get("/api/mock-tests/{test_id}")
async def get_single_mock_test(
    test_id: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        test = await asyncio.to_thread(db.get_mock_test, user_id, test_id, today_key)
        return {"test": test}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-tests/{test_id}/submit")
async def post_submit_mock_test(
    test_id: str,
    payload: SubmitMockTestRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        test = await asyncio.to_thread(
            db.submit_mock_test,
            user_id,
            test_id,
            payload.answers,
            payload.time_taken_seconds,
            payload.today_key,
        )
        return {"test": test}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms")
async def post_create_mock_room(
    payload: CreateMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.create_mock_room,
            user_id,
            payload.host_name,
            payload.host_email,
            payload.title,
            payload.config.model_dump(),
            payload.invite_emails,
            payload.today_key,
        )
        invite_results = await _dispatch_room_invites(
            emails=payload.invite_emails,
            host_name=payload.host_name,
            room=room,
        )
        return {"room": room, "invites": invite_results}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ProgressSchemaNotReadyError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get("/api/mock-rooms/{room_code}")
async def get_mock_room_state(
    room_code: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(db.get_mock_room, room_code, user_id, today_key)
        return {"room": room, "viewer_user_id": user_id}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/questions/hint")
async def post_question_hint(
    payload: QuestionHintRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    question = await asyncio.to_thread(db.get_question_by_id, payload.question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return await generate_question_hints(question)


@app.post("/api/mock-rooms/{room_code}/join")
async def post_join_mock_room(
    room_code: str,
    payload: JoinMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.join_mock_room,
            room_code,
            user_id,
            payload.display_name,
            payload.email,
            payload.today_key,
        )
        return {"room": room, "viewer_user_id": user_id}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/questions/hint")
async def post_question_hint(
    payload: QuestionHintRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    question = await asyncio.to_thread(db.get_question_by_id, payload.question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return await generate_question_hints(question)


@app.post("/api/mock-rooms/{room_code}/invite")
async def post_invite_mock_room(
    room_code: str,
    payload: InviteMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.invite_to_mock_room, room_code, user_id, payload.emails, payload.today_key
        )
        invite_results = await _dispatch_room_invites(
            emails=payload.emails,
            host_name=payload.host_name,
            room=room,
        )
        return {"room": room, "invites": invite_results}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms/{room_code}/start")
async def post_start_mock_room(
    room_code: str,
    request: Request,
    today_key: str | None = Query(default=None, max_length=16),
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(db.start_mock_room, room_code, user_id, today_key)
        return {"room": room, "viewer_user_id": user_id}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms/{room_code}/progress")
async def post_progress_mock_room(
    room_code: str,
    payload: ProgressMockRoomRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        return await asyncio.to_thread(
            db.update_mock_room_progress,
            room_code,
            user_id,
            payload.answered_count,
            payload.today_key,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/mock-rooms/{room_code}/submit")
async def post_submit_mock_room(
    room_code: str,
    payload: SubmitMockTestRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    user_id = _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    try:
        room = await asyncio.to_thread(
            db.submit_mock_room,
            room_code,
            user_id,
            payload.answers,
            payload.time_taken_seconds,
            payload.today_key,
        )
        return {"room": room, "viewer_user_id": user_id}
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/questions/hint")
async def post_question_hint(
    payload: QuestionHintRequest,
    request: Request,
    authorization: str | None = Header(default=None),
    x_rankup_guest_id: str | None = Header(default=None, alias="X-RankUp-Guest-Id"),
) -> dict[str, Any]:
    _resolve_progress_user_id(request, authorization, x_rankup_guest_id)
    question = await asyncio.to_thread(db.get_question_by_id, payload.question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return await generate_question_hints(question)
