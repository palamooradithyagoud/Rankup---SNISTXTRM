import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch
import uuid

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ai_hint_service import _validate_hints, _validate_question_data
from db import Question, db
from main import app


def test_hint_validator_rejects_duplication_and_spoilers():
    q = {"question_type": "NUMERICAL", "correct_option": "42"}
    ok_dup, _ = _validate_hints(
        [
            "Use conservation of charge and equal potential V = kQ/R.",
            "Use conservation of charge and equal potential V = kQ/R.",
        ],
        q,
    )
    assert ok_dup is False

    ok_leak, _ = _validate_hints(["The final answer is 42 after solving."], q)
    assert ok_leak is False

    ok_good, _ = _validate_hints(
        [
            "Equate the electrostatic potential V = kQ/R on both connected spheres.",
            "Apply total charge conservation Q_1 + Q_2 = Q_initial to find each radius's share.",
        ],
        q,
    )
    assert ok_good is True


def test_question_sanitizer_catches_metadata_and_ocr_corruption():
    ok_meta, reason_meta, _ = _validate_question_data(
        {
            "question_latex": "For SA : Yes Show Word Count : Yes Answers Type : Equal Text Areas : PlainText Possible Answers: 1"
        }
    )
    assert ok_meta is False
    assert reason_meta == "invalid_question_data"

    ok_ocr, reason_ocr, _ = _validate_question_data(
        {
            "question_latex": "The number of unpaired electrons in [Fe(CN),P~, [FeFgP~, [CoF,)>~ is:"
        }
    )
    assert ok_ocr is False
    assert reason_ocr == "ocr_corruption"


def test_adaptive_ai_hints_and_404(tmp_path: Path):
    db_file = tmp_path / "ai_hint_test.db"
    q_id = str(uuid.uuid4())
    guest_id = str(uuid.uuid4())

    with TestClient(app) as client:
        db.init(database_url=f"sqlite:///{db_file.as_posix()}", use_redis=False)
        with db._session_scope() as session:
            session.add(
                Question(
                    id=q_id,
                    exam="jee-main",
                    year=2025,
                    shift="Jan 22 S1",
                    subject="Physics",
                    chapter="Electrostatics",
                    topic="Gauss Law",
                    question_type="MCQ",
                    question_latex="A charge q is placed at the centre of a cube. Find the electric flux through one face.",
                    options_json={"A": "q/6e0", "B": "q/e0", "C": "q/2e0", "D": "q/4e0"},
                    correct_option="A",
                )
            )
            session.commit()

        # Unknown question -> 404
        r_404 = client.post(
            "/api/questions/hint",
            headers={"X-RankUp-Guest-Id": guest_id},
            json={"question_id": str(uuid.uuid4())},
        )
        assert r_404.status_code == 404

        # Valid question with mocked Gemini response -> status="ok" and adaptive hints
        mock_json = (
            '{"underlying_principle":"Gauss Law","solving_approach":"Symmetry",'
            '"hints":["Apply Gauss Law to the closed cube enclosing charge q.",'
            '"Use the symmetry of all 6 identical faces to relate total flux to one face."]}'
        )
        with patch("ai_hint_service._call_gemini", new=AsyncMock(return_value=mock_json)):
            r = client.post(
                "/api/questions/hint",
                headers={"X-RankUp-Guest-Id": guest_id},
                json={"question_id": q_id},
            )
        assert r.status_code == 200
        data = r.json()
        assert data["question_id"] == q_id
        assert data["status"] == "ok"
        assert 1 <= len(data["hints"]) <= 3
        assert data["total_hints"] == len(data["hints"])

        # When all providers fail -> status="hints_unavailable", no generic fallback
        with (
            patch("ai_hint_service._call_gemini", new=AsyncMock(return_value=None)),
            patch("ai_hint_service._call_groq", new=AsyncMock(return_value=None)),
            patch("ai_hint_service._call_openai", new=AsyncMock(return_value=None)),
        ):
            r_unavail = client.post(
                "/api/questions/hint",
                headers={"X-RankUp-Guest-Id": guest_id},
                json={"question_id": q_id},
            )
        assert r_unavail.status_code == 200
        unavail_data = r_unavail.json()
        assert unavail_data["status"] == "hints_unavailable"
        assert unavail_data["reason"] == "model_failure"
        assert unavail_data["hints"] == []
