from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from db import db

DEFAULT_QUESTION_DIR = Path(__file__).resolve().parent.parent / "question"


def _parse_options_json(raw_value: str | None) -> dict[str, Any] | None:
    cleaned = (raw_value or "").strip()
    if not cleaned or cleaned.lower() == "null":
        return None
    parsed = json.loads(cleaned)
    return parsed if isinstance(parsed, dict) else None


def load_csv_questions(question_dir: Path = DEFAULT_QUESTION_DIR, exam: str = "jee-main") -> list[dict[str, Any]]:
    csv_files = sorted(question_dir.glob("*.csv"))
    if not csv_files:
        raise FileNotFoundError(f"No CSV files found in {question_dir}")

    records_by_id: dict[str, dict[str, Any]] = {}
    for csv_path in csv_files:
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            for row in reader:
                qid = (row.get("id") or "").strip()
                if not qid:
                    continue
                video_url = (row.get("video_url") or "").strip() or None
                records_by_id[qid] = {
                    "id": qid,
                    "exam": exam,
                    "year": int((row.get("year") or "0").strip()),
                    "shift": (row.get("shift") or "").strip(),
                    "subject": (row.get("subject") or "").strip(),
                    "chapter": (row.get("chapter") or "").strip(),
                    "topic": (row.get("topic") or "").strip(),
                    "question_type": (row.get("question_type") or "").strip(),
                    "question_latex": (row.get("question_latex") or "").strip(),
                    "options_json": _parse_options_json(row.get("options_json")),
                    "correct_option": (row.get("correct_option") or "").strip(),
                    "video_url": video_url,
                    "source_tier": (row.get("source_tier") or "clean_verified").strip(),
                }
    return list(records_by_id.values())


def main() -> int:
    parser = argparse.ArgumentParser(description="Import questions from question/ CSV files into Supabase.")
    parser.add_argument("--question-dir", type=Path, default=DEFAULT_QUESTION_DIR)
    parser.add_argument("--exam", default="jee-main")
    parser.add_argument("--batch-size", type=int, default=100)
    parser.add_argument(
        "--allow-sqlite",
        action="store_true",
        help="Allow writing to local_sqlite_fallback if Supabase is unreachable.",
    )
    args = parser.parse_args()

    load_dotenv(Path(__file__).with_name(".env"))
    rows = load_csv_questions(args.question_dir, exam=args.exam)
    print(f"Loaded {len(rows)} questions from {args.question_dir}")

    db.init()
    try:
        print(f"Database mode: {db.mode}")
        if db.mode not in ("supabase_postgres", "supabase_https") and not args.allow_sqlite:
            print(
                "ERROR: Connected to local SQLite fallback instead of Supabase. "
                "Verify Supabase credentials or network before importing."
            )
            return 2

        if not db.questions_table_exists():
            print(
                "ERROR: Table 'rankup_questions' does not exist in Supabase yet.\n"
                "Open Supabase SQL Editor, run the rankup_questions DDL from Backend/schema.sql, "
                "and re-run: python Backend/import_questions.py"
            )
            return 3

        imported = db.upsert_questions(rows, batch_size=args.batch_size)
        summary = db.get_question_summary(exam=args.exam)
        print(f"UPSERTED: {imported}")
        print(f"SUPABASE_TOTAL ({args.exam}): {summary['total']}")
        print(f"BY_SUBJECT: {json.dumps(summary['by_subject'])}")
        print(f"BY_YEAR: {json.dumps(summary['by_year'])}")
        print(f"BY_TYPE: {json.dumps(summary['by_type'])}")
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
