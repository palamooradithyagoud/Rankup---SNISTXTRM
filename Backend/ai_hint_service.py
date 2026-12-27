from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

from cache import redis_cache
import httpx

logger = logging.getLogger("rankup.ai_hint")

HINT_CACHE_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days

_SYSTEM_PROMPT = (
    "You are Rankiee, a senior JEE Physics, Chemistry, and Maths tutor. "
    "Return ONLY valid JSON with exact keys: \"underlying_principle\", \"solving_approach\", and \"hints\" (1 to 3 strings).\n"
    "PROCESS:\n"
    "1. In \"underlying_principle\" (hidden from student), identify the EXACT physical, chemical, or mathematical principle "
    "required by THIS question and its options (e.g., if a question needs electrostatic potential & charge redistribution, "
    "use V = kQ/R and charge conservation—NEVER cite an unrelated law like Gauss's Law).\n"
    "2. In \"solving_approach\" (hidden from student), verify the exact steps, signs, units, and exceptions.\n"
    "3. In \"hints\", write 1 to 3 adaptive, progressive hints directly following your verified solving_approach:\n"
    "   - Hint 1: Introduce the exact concept/principle or starting clue specific to this question.\n"
    "   - Hint 2 (if needed): Guide the student on the specific solving step or how to evaluate the options.\n"
    "   - Hint 3 (if needed): Address a specific conceptual trap, sign/unit error, or material exception.\n"
    "STRICT RULES:\n"
    "- Each hint must be 1-2 crisp sentences (max 28 words) and introduce NEW information without repeating previous hints.\n"
    "- NEVER output generic filler (e.g., 'Use the core principle', 'List known values in SI units').\n"
    "- NEVER reveal the correct option letter (A/B/C/D), final numerical answer, or complete solution.\n"
    "- Use plain readable math with Unicode (v_f = v_i + at, x², √, ε₀, Δ, π, →). NEVER use LaTeX ($ signs, \\frac, \\text)."
)

_GENERIC_PHRASES = (
    "focus on the core",
    "list known values",
    "use the standard governing formula",
    "evaluate each option against the exact",
    "set up the relationship using si units",
    "check limiting cases",
    "rule out distractors",
)


_METADATA_PATTERNS = (
    re.compile(r"For\s+SA\s*:\s*\w+", re.IGNORECASE),
    re.compile(r"Show\s+Word\s+Count\s*:\s*\w+", re.IGNORECASE),
    re.compile(r"Answers\s+Type\s*:\s*\w+", re.IGNORECASE),
    re.compile(r"Text\s+Areas\s*:\s*\w+", re.IGNORECASE),
    re.compile(r"Possible\s+Answers\s*:\s*\S+", re.IGNORECASE),
)

_OCR_CORRUPTION_RE = re.compile(r"\[[^\]]{1,20}[P~>]{2,}|,[A-Za-z]?~|\)>~")


def _sanitize_question_stem(raw_stem: str) -> str:
    text = (raw_stem or "").strip()
    for pat in _METADATA_PATTERNS:
        text = pat.sub(" ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _validate_question_data(question: dict[str, Any]) -> tuple[bool, str, str]:
    raw_stem = str(question.get("question_latex") or "")
    cleaned = _sanitize_question_stem(raw_stem)
    if len(cleaned) < 15:
        return False, "invalid_question_data", cleaned

    alpha_count = sum(1 for ch in cleaned if ch.isalpha())
    if alpha_count < 10:
        return False, "invalid_question_data", cleaned

    if _OCR_CORRUPTION_RE.search(cleaned):
        return False, "ocr_corruption", cleaned

    # High tilde/garbled-symbol density check
    if cleaned.count("~") >= 2:
        return False, "ocr_corruption", cleaned

    return True, "", cleaned


def _clean_hint_text(raw: str) -> str:
    text = (raw or "").strip()
    text = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", text)
    text = re.sub(r"\\text\{([^{}]+)\}", r"\1", text)
    text = text.replace("\\cdot", "·").replace("\\times", "×").replace("\\varepsilon_0", "ε₀")
    text = text.replace("$", "").replace("\\", "")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def _build_user_prompt(
    question: dict[str, Any], cleaned_stem: str, correction_note: str = ""
) -> str:
    subj = str(question.get("subject") or "Science")
    qtype = str(question.get("question_type") or "MCQ")
    options_json = question.get("options_json")
    options_block = ""
    if isinstance(options_json, dict) and options_json:
        opts = " | ".join(f"{k}: {v}" for k, v in options_json.items())
        options_block = f"\nOptions: {opts}"

    extra = f"\nCORRECTION REQUIRED: {correction_note}" if correction_note else ""
    return (
        f"Subject: {subj} | Type: {qtype}\n"
        f"Question: {cleaned_stem}{options_block}{extra}\n\n"
        "Identify the exact concept and physical/mathematical condition directly from the question text above (ignore any external topic labels). "
        "Output JSON {\"underlying_principle\": \"...\", \"solving_approach\": \"...\", \"hints\": [\"...\"]}."
    )


def _tokenize(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", text.lower()) if len(w) > 2}


def _validate_hints(hints: list[str], question: dict[str, Any]) -> tuple[bool, str]:
    if not hints or len(hints) > 3:
        return False, "Must contain 1 to 3 hints."

    correct = str(question.get("correct_option") or "").strip()
    token_sets: list[set[str]] = []

    for idx, h in enumerate(hints):
        low = h.lower()
        if len(h) < 12:
            return False, f"Hint {idx + 1} is too short."
        if any(phrase in low for phrase in _GENERIC_PHRASES):
            return False, f"Hint {idx + 1} is generic filler."
        if re.search(r"\b(correct\s+(option|answer)\s+is|answer\s*[:=])\b", low):
            return False, f"Hint {idx + 1} leaks the answer."
        if correct and len(correct) >= 2 and re.search(rf"\b{re.escape(correct.lower())}\b", low):
            if str(question.get("question_type") or "").upper() == "NUMERICAL":
                return False, f"Hint {idx + 1} leaks the numerical answer."

        toks = _tokenize(h)
        for prev_idx, prev_toks in enumerate(token_sets):
            union = toks | prev_toks
            if union and (len(toks & prev_toks) / len(union)) > 0.55:
                return False, f"Hint {idx + 1} repeats Hint {prev_idx + 1}."
        token_sets.append(toks)

    return True, ""


def _parse_json_hints(raw: str) -> list[str] | None:
    cleaned = (raw or "").strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.IGNORECASE | re.DOTALL).strip()
    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
        if not isinstance(parsed, dict):
            return None
        raw_hints = parsed.get("hints")
        if not isinstance(raw_hints, list):
            return None
        cleaned_list: list[str] = []
        for item in raw_hints[:3]:
            h = _clean_hint_text(str(item or ""))
            if h:
                cleaned_list.append(h)
        return cleaned_list if cleaned_list else None
    except Exception:
        return None


async def _call_gemini(system_prompt: str, user_prompt: str) -> str | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key={api_key}",
                headers={"Content-Type": "application/json"},
                json={
                    "system_instruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"parts": [{"text": user_prompt}]}],
                    "generationConfig": {
                        "temperature": 0.15,
                        "maxOutputTokens": 550,
                        "responseMimeType": "application/json",
                    },
                },
            )
            if resp.status_code != 200:
                logger.warning("Gemini hint request failed (%s): %s", resp.status_code, resp.text[:200])
                return None
            data = resp.json()
            candidates = data.get("candidates") or []
            if not candidates:
                return None
            parts = candidates[0].get("content", {}).get("parts") or []
            return "".join(str(p.get("text") or "") for p in parts).strip() or None
    except Exception as exc:
        logger.warning("Gemini hint error: %s", exc)
        return None


async def _call_groq(system_prompt: str, user_prompt: str) -> str | None:
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.groq.com/openai/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": "llama-3.1-8b-instant",
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.15,
                    "max_tokens": 550,
                },
            )
            if resp.status_code != 200:
                logger.warning("Groq hint request failed (%s): %s", resp.status_code, resp.text[:200])
                return None
            data = resp.json()
            return (
                data.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
                or None
            )
    except Exception as exc:
        logger.warning("Groq hint error: %s", exc)
        return None


async def _call_openai(system_prompt: str, user_prompt: str) -> str | None:
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return None
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                "https://api.openai.com/v1/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": "gpt-4o-mini",
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.15,
                    "max_tokens": 550,
                },
            )
            if resp.status_code != 200:
                logger.warning("OpenAI hint request failed (%s): %s", resp.status_code, resp.text[:200])
                return None
            data = resp.json()
            return (
                data.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
                or None
            )
    except Exception as exc:
        logger.warning("OpenAI hint error: %s", exc)
        return None


async def generate_question_hints(question: dict[str, Any]) -> dict[str, Any]:
    qid = str(question.get("id") or "")
    is_valid_q, invalid_reason, cleaned_stem = _validate_question_data(question)
    if not is_valid_q:
        logger.warning("Skipping AI hint for question %s: %s", qid, invalid_reason)
        return {
            "question_id": qid,
            "status": "invalid_question",
            "reason": invalid_reason,
            "hints": [],
            "total_hints": 0,
            "provider": "none",
            "cached": False,
        }

    cache_key = f"rankup:hint:v10:{qid}"

    cached = redis_cache.get_json(cache_key)
    if isinstance(cached, dict) and isinstance(cached.get("hints"), list) and cached["hints"]:
        hints_list = [str(h) for h in cached["hints"][:3] if str(h).strip()]
        ok, _ = _validate_hints(hints_list, question)
        if ok:
            return {
                "question_id": qid,
                "status": "ok",
                "hints": hints_list,
                "total_hints": len(hints_list),
                "provider": str(cached.get("provider") or "gemini"),
                "cached": True,
            }

    hints_list: list[str] | None = None
    provider = "none"
    correction_note = ""
    last_failure_reason = "model_failure"

    for prov_name, caller in (
        ("gemini", _call_gemini),
        ("groq", _call_groq),
        ("openai", _call_openai),
    ):
        user_prompt = _build_user_prompt(question, cleaned_stem, correction_note)
        raw_out = await caller(_SYSTEM_PROMPT, user_prompt)
        if not raw_out:
            last_failure_reason = "model_failure"
            continue
        parsed = _parse_json_hints(raw_out)
        if not parsed:
            last_failure_reason = "json_parse_failure"
            logger.warning("Hint JSON parse failure from %s for question %s", prov_name, qid)
            continue
        ok, reason = _validate_hints(parsed, question)
        if ok:
            hints_list = parsed
            provider = prov_name
            break
        last_failure_reason = "validation_failure"
        logger.info("Regenerating hints via %s due to validation failure (%s): %s", prov_name, qid, reason)
        retry_prompt = _build_user_prompt(question, cleaned_stem, reason)
        retry_raw = await caller(_SYSTEM_PROMPT, retry_prompt)
        retry_parsed = _parse_json_hints(retry_raw or "")
        if not retry_parsed:
            last_failure_reason = "json_parse_failure"
            continue
        retry_ok, retry_reason = _validate_hints(retry_parsed, question)
        if retry_ok:
            hints_list = retry_parsed
            provider = prov_name
            break
        last_failure_reason = "validation_failure"
        correction_note = retry_reason

    if not hints_list:
        logger.warning(
            "AI hints unavailable for question %s (reason=%s)", qid, last_failure_reason
        )
        return {
            "question_id": qid,
            "status": "hints_unavailable",
            "reason": last_failure_reason,
            "hints": [],
            "total_hints": 0,
            "provider": "none",
            "cached": False,
        }

    if qid:
        redis_cache.set_json(
            cache_key,
            {"hints": hints_list, "provider": provider},
            ttl_seconds=HINT_CACHE_TTL_SECONDS,
        )

    return {
        "question_id": qid,
        "status": "ok",
        "hints": hints_list,
        "total_hints": len(hints_list),
        "provider": provider,
        "cached": False,
    }
