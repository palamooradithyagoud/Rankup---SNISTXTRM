import sys
from pathlib import Path
import uuid

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from db import Question, _select_mock_questions_from_pool, db
from main import app


def _make_q(qid: str, subject: str, qtype: str) -> dict:
    return {
        "id": qid,
        "exam": "jee-main",
        "year": 2025,
        "shift": "S1",
        "subject": subject,
        "chapter": "Kinematics",
        "topic": "Motion",
        "question_type": qtype,
        "question_latex": "x",
        "options_json": {"A": "1", "B": "2", "C": "3", "D": "4"} if qtype == "MCQ" else None,
        "correct_option": "A" if qtype == "MCQ" else "5",
    }


def test_section_caps_do_not_pad_missing_mcqs_with_numericals():
    # Physics has only 17 MCQs (< 20) and 12 Numericals (> 5)
    pool = [_make_q(f"m-{i}", "Physics", "MCQ") for i in range(17)] + [
        _make_q(f"n-{i}", "Physics", "NUMERICAL") for i in range(12)
    ]
    selected = _select_mock_questions_from_pool(
        pool,
        config={"exam": "jee-main", "subjects": ["Physics"], "question_types": []},
        attempted_ids=set(),
        wrong_ids=set(),
        doubt_ids=set(),
    )
    mcqs = [q for q in selected if q["question_type"] == "MCQ"]
    nums = [q for q in selected if q["question_type"] == "NUMERICAL"]
    assert len(mcqs) == 17
    assert len(nums) == 5
    assert len(selected) == 22


def test_full_subject_cap_is_20_mcq_and_5_numerical():
    pool = (
        [_make_q(f"pm-{i}", "Physics", "MCQ") for i in range(35)]
        + [_make_q(f"pn-{i}", "Physics", "NUMERICAL") for i in range(10)]
        + [_make_q(f"cm-{i}", "Chemistry", "MCQ") for i in range(30)]
        + [_make_q(f"cn-{i}", "Chemistry", "NUMERICAL") for i in range(8)]
    )
    selected = _select_mock_questions_from_pool(
        pool,
        config={"exam": "jee-main", "subjects": ["Physics", "Chemistry"], "question_types": []},
        attempted_ids=set(),
        wrong_ids=set(),
        doubt_ids=set(),
    )
    for subj in ("Physics", "Chemistry"):
        s_qs = [q for q in selected if q["subject"] == subj]
        assert sum(1 for q in s_qs if q["question_type"] == "MCQ") == 20
        assert sum(1 for q in s_qs if q["question_type"] == "NUMERICAL") == 5


def test_doubt_queue_solo_mock_and_friend_room_e2e(tmp_path: Path):
    db_file = tmp_path / "e2e_mock_doubt.db"
    q1_id = str(uuid.uuid4())
    q2_id = str(uuid.uuid4())
    host_guest = str(uuid.uuid4())
    friend_guest = str(uuid.uuid4())

    with TestClient(app) as client:
        db.init(database_url=f"sqlite:///{db_file.as_posix()}", use_redis=False)
        with db._session_scope() as session:
            session.add_all(
                [
                    Question(
                        id=q1_id,
                        exam="jee-main",
                        year=2025,
                        shift="Jan 22 S1",
                        subject="Physics",
                        chapter="Electrostatics",
                        topic="Gauss Law",
                        question_type="MCQ",
                        question_latex="Find flux",
                        options_json={"A": "1", "B": "2", "C": "3", "D": "4"},
                        correct_option="A",
                    ),
                    Question(
                        id=q2_id,
                        exam="jee-main",
                        year=2025,
                        shift="Jan 22 S1",
                        subject="Physics",
                        chapter="Electrostatics",
                        topic="Potential",
                        question_type="NUMERICAL",
                        question_latex="Find potential",
                        options_json=None,
                        correct_option="5",
                    ),
                ]
            )
            session.commit()

        # 1. Doubt Queue: add, attempt wrong, cannot resolve yet, attempt right, resolve
        r_add = client.post(
            "/api/doubts",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={"question_id": q1_id, "source": "pyq"},
        )
        assert r_add.status_code == 200

        r_fail_res = client.patch(
            f"/api/doubts/{q1_id}",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={"status": "resolved"},
        )
        assert r_fail_res.status_code == 400

        r_wrong = client.patch(
            f"/api/doubts/{q1_id}",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={"selected_answer": "B", "is_correct": False},
        )
        assert r_wrong.status_code == 200
        assert r_wrong.json()["item"]["attempt_count"] == 1
        assert r_wrong.json()["item"]["solve_count"] == 0

        r_right = client.patch(
            f"/api/doubts/{q1_id}",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={"selected_answer": "A", "is_correct": True},
        )
        assert r_right.status_code == 200
        assert r_right.json()["item"]["attempt_count"] == 2
        assert r_right.json()["item"]["solve_count"] == 1
        assert len(r_right.json()["item"]["submissions"]) == 2

        r_ok_res = client.patch(
            f"/api/doubts/{q1_id}",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={"status": "resolved"},
        )
        assert r_ok_res.status_code == 200
        assert r_ok_res.json()["item"]["status"] == "resolved"

        # 2. Solo Mock Test: create & submit
        r_solo = client.post(
            "/api/mock-tests",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={
                "title": "Physics Solo",
                "config": {
                    "exam": "jee-main",
                    "subjects": ["Physics"],
                    "attempt_filter": "all",
                    "auto_count": True,
                },
            },
        )
        assert r_solo.status_code == 200
        solo_test = r_solo.json()["test"]
        assert len(solo_test["questions"]) == 2

        r_solo_sub = client.post(
            f"/api/mock-tests/{solo_test['id']}/submit",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={"answers": {q1_id: "A", q2_id: "99"}, "time_taken_seconds": 45},
        )
        assert r_solo_sub.status_code == 200
        assert r_solo_sub.json()["test"]["score"] == 3  # +4 - 1

        # 3. Friend Mock Room: create -> join -> non-host blocked -> host starts -> both submit
        r_room = client.post(
            "/api/mock-rooms",
            headers={"X-RankUp-Guest-Id": host_guest},
            json={
                "title": "Duel",
                "host_name": "Ibrahim",
                "config": {"exam": "jee-main", "subjects": ["Physics"], "auto_count": True},
                "invite_emails": [],
            },
        )
        assert r_room.status_code == 200
        code = r_room.json()["room"]["room_code"]

        r_join = client.post(
            f"/api/mock-rooms/{code}/join",
            headers={"X-RankUp-Guest-Id": friend_guest},
            json={"display_name": "Adithya"},
        )
        assert r_join.status_code == 200

        r_non_host_start = client.post(
            f"/api/mock-rooms/{code}/start",
            headers={"X-RankUp-Guest-Id": friend_guest},
        )
        assert r_non_host_start.status_code == 403

        r_host_start = client.post(
            f"/api/mock-rooms/{code}/start",
            headers={"X-RankUp-Guest-Id": host_guest},
        )
        assert r_host_start.status_code == 200
        assert r_host_start.json()["room"]["status"] == "active"

        r_f_sub = client.post(
            f"/api/mock-rooms/{code}/submit",
            headers={"X-RankUp-Guest-Id": friend_guest},
            json={"answers": {q1_id: "A", q2_id: "5"}, "time_taken_seconds": 30},
        )
        assert r_f_sub.status_code == 200
        participants = r_f_sub.json()["room"]["participants"]
        friend_row = next(p for p in participants if p["display_name"] == "Adithya")
        assert friend_row["score"] == 8  # +4 +4
