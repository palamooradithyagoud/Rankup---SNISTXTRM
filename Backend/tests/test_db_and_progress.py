from __future__ import annotations

from pathlib import Path
import sys
import uuid

from fastapi.testclient import TestClient
from sqlalchemy import event

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import db as db_mod
from main import app


def _make_sample_questions(count: int = 12) -> list[dict]:
    items = []
    for idx in range(count):
        items.append(
            {
                "id": f"q-{idx:04d}",
                "exam": "jee-main",
                "year": 2025 if idx % 2 == 0 else 2024,
                "shift": "4 Apr Shift 1",
                "subject": "Physics" if idx < 8 else "Chemistry",
                "chapter": "Electrostatics" if idx < 8 else "Chemical Kinetics",
                "topic": f"Topic {idx % 3}",
                "question_type": "MCQ",
                "question_latex": f"Question stem {idx}",
                "options_json": {"A": "Opt A", "B": "Opt B", "C": "Opt C", "D": "Opt D"},
                "correct_option": "B",
                "video_url": None,
                "source_tier": "clean_verified" if idx % 2 == 0 else "ocr_repaired",
            }
        )
    return items


def test_n_plus_one_eliminated_and_progress_persisted(tmp_path: Path) -> None:
    sqlite_url = f"sqlite:///{(tmp_path / 'test_rankup.db').as_posix()}"
    mgr = db_mod.DatabaseManager()
    mgr.init(database_url=sqlite_url, supabase_url="", supabase_service_key="")
    assert mgr.engine is not None

    queries: list[str] = []

    @event.listens_for(mgr.engine, "before_cursor_execute")
    def _track_sql(_conn, _cursor, statement, _params, _ctx, _many):
        clean = statement.strip().upper()
        if clean.startswith(("SELECT", "INSERT", "UPDATE", "DELETE")):
            queries.append(clean.split()[0] + " " + clean[:80])

    try:
        questions = _make_sample_questions(12)

        # 1. Batch question upsert must NOT issue N separate SELECTs.
        queries.clear()
        inserted = mgr.upsert_questions(questions, batch_size=100)
        assert inserted == 12
        select_count = sum(1 for q in queries if q.startswith("SELECT"))
        assert select_count == 0, f"Unexpected per-row SELECTs in batch upsert: {queries}"
        assert len(queries) == 1, f"Expected 1 batched INSERT ON CONFLICT, got {len(queries)}: {queries}"

        # 2. Single-query OR lookup in upsert_google_user_with_status.
        queries.clear()
        user, is_first = mgr.upsert_google_user_with_status(
            "sub-1", "student@example.com", "Adithya", None
        )
        assert is_first is True
        user_selects = sum(1 for q in queries if q.startswith("SELECT"))
        assert user_selects == 1, f"Expected 1 OR SELECT for Google upsert, got {queries}"

        # 3. Single-query OR lookup in link_verified_phone.
        queries.clear()
        linked = mgr.link_verified_phone("919999988888", user["id"])
        assert linked["phone_verified"] is True
        phone_selects = sum(1 for q in queries if q.startswith("SELECT"))
        assert phone_selects == 1, f"Expected 1 OR SELECT for phone link, got {queries}"

        # 4. Summary uses GROUP BY aggregates (2 queries) and caches subsequent calls (0 queries).
        queries.clear()
        summary = mgr.get_question_summary("jee-main")
        assert summary["total"] == 12
        assert summary["by_subject"] == {"Physics": 8, "Chemistry": 4}
        assert len(queries) == 2

        queries.clear()
        cached_summary = mgr.get_question_summary("jee-main")
        assert cached_summary["total"] == 12
        assert len(queries) == 0

        # 5. list_questions executes single window-function query (not count + data).
        queries.clear()
        listed = mgr.list_questions(exam="jee-main", subject="Physics", limit=5, offset=0)
        assert listed is not None and listed["total"] == 8 and len(listed["items"]) == 5
        assert len(queries) == 1, f"Expected 1 window query, got {len(queries)}: {queries}"

        # 6. Wrong answer gives 0 coins and 0 streak.
        wrong_res = mgr.record_question_attempt(user["id"], "q-0000", "A", "2026-12-26")
        assert wrong_res["is_correct"] is False
        assert wrong_res["coins_awarded"] == 0
        assert wrong_res["streak_increased"] is False
        assert wrong_res["progress"]["coins"] == 0
        assert wrong_res["progress"]["streak_days"] == 0
        assert wrong_res["progress"]["solved_today"] == 0

        # 7. First correct answer gives +5 coins and streak = 1.
        right_1 = mgr.record_question_attempt(user["id"], "q-0000", "B", "2026-12-26")
        assert right_1["is_correct"] is True
        assert right_1["coins_awarded"] == 5
        assert right_1["streak_increased"] is True
        assert right_1["progress"]["coins"] == 5
        assert right_1["progress"]["streak_days"] == 1
        assert right_1["progress"]["solved_today"] == 1

        # 8. Retrying same question awards 0 extra coins/streak.
        retry_same = mgr.record_question_attempt(user["id"], "q-0000", "B", "2026-12-26")
        assert retry_same["coins_awarded"] == 0
        assert retry_same["streak_increased"] is False
        assert retry_same["progress"]["coins"] == 5

        # 9. Multiple solves on same day increment coins (+5 each) but streak increases only once/day.
        for idx in range(1, 10):
            res = mgr.record_question_attempt(user["id"], f"q-{idx:04d}", "B", "2026-12-26")
            assert res["coins_awarded"] == 5
            assert res["streak_increased"] is False
        assert res["progress"]["coins"] == 50
        assert res["progress"]["streak_days"] == 1
        assert res["progress"]["solved_today"] == 10

        # 10. Next consecutive day increases streak to 2.
        next_day = mgr.record_question_attempt(user["id"], "q-0010", "B", "2026-12-27")
        assert next_day["coins_awarded"] == 5
        assert next_day["streak_increased"] is True
        assert next_day["progress"]["coins"] == 55
        assert next_day["progress"]["streak_days"] == 2
        assert next_day["progress"]["solved_today"] == 1

        # 11. Bookmarks + test history + get_user_progress remain O(1) queries (<= 3 SELECTs, zero N+1!).
        mgr.toggle_bookmark(user["id"], "q-0000", "2026-12-27")
        mgr.record_test_history(user["id"], "Physics", "Electrostatics", 8, 7, 8, "2026-12-27")

        queries.clear()
        full_prog = mgr.get_user_progress(user["id"], "2026-12-27")
        assert full_prog["coins"] == 55
        assert full_prog["streak_days"] == 2
        assert len(full_prog["attempts"]) == 11
        assert full_prog["bookmarks"] == {"q-0000": True}
        assert len(full_prog["test_history"]) == 1
        assert len(queries) == 3, f"Expected constant 3 queries (User, selectin test_history, JOIN attempts), got {len(queries)}: {queries}"
    finally:
        mgr.close()


def test_fastapi_progress_endpoints_without_local_storage(tmp_path: Path, monkeypatch) -> None:
    sqlite_url = f"sqlite:///{(tmp_path / 'api_rankup.db').as_posix()}"
    original_db = db_mod.db
    test_mgr = db_mod.DatabaseManager()
    test_mgr.init(database_url=sqlite_url, supabase_url="", supabase_service_key="")
    test_mgr.upsert_questions(_make_sample_questions(5))

    import main as main_mod

    monkeypatch.setenv("DATABASE_URL", sqlite_url)
    monkeypatch.setenv("SUPABASE_URL", "")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "")
    monkeypatch.setattr(main_mod, "db", test_mgr)
    monkeypatch.setattr(db_mod, "db", test_mgr)

    guest_id = str(uuid.uuid4())
    headers = {"X-RankUp-Guest-Id": guest_id}

    try:
        with TestClient(app) as client:
            # Ensure initial progress
            r0 = client.get("/api/progress?today_key=2026-12-26", headers=headers)
            assert r0.status_code == 200
            assert r0.json()["coins"] == 0
            assert r0.json()["streak_days"] == 0

            # Submit wrong then right
            r_wrong = client.post(
                "/api/progress/attempt",
                headers=headers,
                json={"question_id": "q-0000", "selected_answer": "A", "today_key": "2026-12-26"},
            )
            assert r_wrong.status_code == 200
            assert r_wrong.json()["coins_awarded"] == 0

            r_right = client.post(
                "/api/progress/attempt",
                headers=headers,
                json={"question_id": "q-0000", "selected_answer": "B", "today_key": "2026-12-26"},
            )
            assert r_right.status_code == 200
            assert r_right.json()["coins_awarded"] == 5
            assert r_right.json()["streak_increased"] is True
            assert r_right.json()["progress"]["coins"] == 5
            assert r_right.json()["progress"]["streak_days"] == 1

            r_goal = client.post(
                "/api/progress/daily-goal",
                headers=headers,
                json={"daily_goal": 45, "today_key": "2026-12-26"},
            )
            assert r_goal.status_code == 200
            assert r_goal.json()["daily_goal"] == 45

            r_bmk = client.post(
                "/api/progress/bookmark",
                headers=headers,
                json={"question_id": "q-0001", "today_key": "2026-12-26"},
            )
            assert r_bmk.status_code == 200
            assert r_bmk.json()["bookmarked"] is True

            # Study filter rejects 18+/entertainment queries at API layer
            r_bad_q = client.get("/api/videos/search?q=18%2B+hot+video", headers=headers)
            assert r_bad_q.status_code == 400

            # Save + track video & playlist progress in DB cleanly
            r_save = client.post(
                "/api/videos/save",
                headers=headers,
                json={
                    "item_id": "PLtest1234",
                    "item_type": "playlist",
                    "title": "Electrostatics Full Playlist",
                    "channel_title": "Physics Wallah",
                    "duration_label": "4 videos",
                    "video_count": 4,
                    "is_saved": True,
                },
            )
            assert r_save.status_code == 200
            assert r_save.json()["item"]["is_saved"] is True

            r_track = client.post(
                "/api/videos/track",
                headers=headers,
                json={
                    "item_id": "PLtest1234",
                    "item_type": "playlist",
                    "title": "Electrostatics Full Playlist",
                    "video_count": 4,
                    "last_video_id": "vid_01",
                    "last_video_title": "Lecture 1",
                    "watched_seconds": 320,
                    "toggle_completed_video_id": "vid_01",
                },
            )
            assert r_track.status_code == 200
            assert r_track.json()["item"]["progress_percent"] == 25
            assert r_track.json()["item"]["completed_video_ids"] == ["vid_01"]

            r_list = client.get("/api/videos/saved", headers=headers)
            assert r_list.status_code == 200
            assert len(r_list.json()["items"]) == 1
            assert r_list.json()["items"][0]["item_id"] == "PLtest1234"
    finally:
        test_mgr.close()
        monkeypatch.setattr(db_mod, "db", original_db)
        monkeypatch.setattr(main_mod, "db", original_db)


from cache import RedisCache
import pytest
from youtube_service import PHYSICS_WALLAH_PATTERN, StudyFilterError, build_study_query


class _InMemoryRedisClient:
    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.fail_ops = False

    def ping(self) -> str:
        if self.fail_ops:
            raise ConnectionError("Simulated Redis outage")
        return "PONG"

    def get(self, key: str) -> str | None:
        if self.fail_ops:
            raise ConnectionError("Simulated Redis outage")
        return self.store.get(key)

    def set(self, key: str, value: str, ex: int | None = None) -> bool:
        if self.fail_ops:
            raise ConnectionError("Simulated Redis outage")
        self.store[key] = value
        return True

    def delete(self, *keys: str) -> int:
        if self.fail_ops:
            raise ConnectionError("Simulated Redis outage")
        removed = 0
        for k in keys:
            if k in self.store:
                del self.store[k]
                removed += 1
        return removed

    def incr(self, key: str) -> int:
        if self.fail_ops:
            raise ConnectionError("Simulated Redis outage")
        nxt = int(self.store.get(key) or "0") + 1
        self.store[key] = str(nxt)
        return nxt


def test_redis_cache_read_through_and_invalidation(tmp_path: Path) -> None:
    sqlite_url = f"sqlite:///{(tmp_path / 'redis_test.db').as_posix()}"
    fake_client = _InMemoryRedisClient()
    cache = RedisCache()
    cache.configure_client(fake_client, label="memory-test")

    mgr = db_mod.DatabaseManager()
    mgr.init(
        database_url=sqlite_url,
        supabase_url="",
        supabase_service_key="",
        cache_client=cache,
    )
    assert mgr.engine is not None

    sql_log: list[str] = []

    @event.listens_for(mgr.engine, "before_cursor_execute")
    def _track(_conn, _cursor, stmt, _params, _ctx, _many):
        head = stmt.strip().upper().split()[0]
        if head in ("SELECT", "INSERT", "UPDATE", "DELETE"):
            sql_log.append(head)

    try:
        mgr.upsert_questions(_make_sample_questions(6))

        # 1. list_questions hits DB once, then serves from Redis with 0 SQL queries
        sql_log.clear()
        page1 = mgr.list_questions(exam="jee-main", subject="Physics", limit=5, offset=0)
        assert page1 is not None and page1["total"] == 6
        assert len(sql_log) == 1

        sql_log.clear()
        page1_cached = mgr.list_questions(exam="jee-main", subject="Physics", limit=5, offset=0)
        assert page1_cached == page1
        assert len(sql_log) == 0

        # 2. upsert_questions bumps question version, invalidating cached summary & pages cleanly
        mgr.upsert_questions(_make_sample_questions(8))
        sql_log.clear()
        page1_fresh = mgr.list_questions(exam="jee-main", subject="Physics", limit=5, offset=0)
        assert page1_fresh is not None and page1_fresh["total"] == 8
        assert len(sql_log) == 1

        # 3. User lookup + write-through update cache
        user, _ = mgr.upsert_google_user_with_status("sub-r1", "r1@example.com", "R1", None)
        sql_log.clear()
        assert mgr.get_user_by_id(user["id"])["name"] == "R1"
        assert len(sql_log) == 0
        mgr.update_user_profile(user["id"], "Updated", "engineering", "12", "2027", ["jee-main"])
        sql_log.clear()
        assert mgr.get_user_by_id(user["id"])["name"] == "Updated"
        assert len(sql_log) == 0

        # 4. Progress snapshot caches in Redis & updates write-through on attempt
        sql_log.clear()
        p1 = mgr.get_user_progress(user["id"], "2026-12-26")
        assert len(sql_log) >= 1
        sql_log.clear()
        p1_cached = mgr.get_user_progress(user["id"], "2026-12-26")
        assert p1_cached == p1 and len(sql_log) == 0

        mgr.record_question_attempt(user["id"], "q-0000", "B", "2026-12-26")
        sql_log.clear()
        p2_cached = mgr.get_user_progress(user["id"], "2026-12-26")
        assert p2_cached["coins"] == 5 and len(sql_log) == 0

        # 5. Saved videos cached cleanly and invalidated on update
        mgr.save_video_item(
            user["id"], "vid1", "video", "Electrostatics", "JEE Wallah", "", "1h", 1, True
        )
        sql_log.clear()
        v1 = mgr.list_saved_videos(user["id"])
        assert len(v1) == 1 and len(sql_log) == 1
        sql_log.clear()
        assert len(mgr.list_saved_videos(user["id"])) == 1 and len(sql_log) == 0

        # 6. OTP stored and invalidated cleanly in Redis
        mgr.upsert_otp("919999911111", "digest-abc", 9999999999.0, 100.0)
        sql_log.clear()
        otp_hit = mgr.get_otp("919999911111")
        assert otp_hit is not None and otp_hit["otp_hash"] == "digest-abc" and len(sql_log) == 0
        mgr.delete_otp("919999911111")
        assert f"rankup:otp:919999911111" not in fake_client.store

        # 7. Fail-open when Redis drops offline
        fake_client.fail_ops = True
        assert mgr.get_user_by_id(user["id"])["name"] == "Updated"
        assert mgr.get_user_progress(user["id"], "2026-12-26")["coins"] == 5
    finally:
        mgr.close()


def test_youtube_study_filter_guardrails() -> None:
    assert "JEE" in build_study_query("waves")
    assert build_study_query("Electrostatics one shot JEE") == "Electrostatics one shot JEE"
    assert PHYSICS_WALLAH_PATTERN.search("Physics Wallah - Alakh Pandey")
    assert PHYSICS_WALLAH_PATTERN.search("Lakshya JEE")
    for bad in ("18+ adult video", "free fire gameplay", "full movie 2026"):
        with pytest.raises(StudyFilterError):
            build_study_query(bad)


if __name__ == "__main__":
    import tempfile

    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        test_n_plus_one_eliminated_and_progress_persisted(tmp / "t1")
        from pytest import MonkeyPatch

        mp = MonkeyPatch()
        try:
            test_fastapi_progress_endpoints_without_local_storage(tmp / "t2", mp)
        finally:
            mp.undo()
    print("BACKEND_N_PLUS_ONE_AND_PROGRESS_TESTS_OK")
