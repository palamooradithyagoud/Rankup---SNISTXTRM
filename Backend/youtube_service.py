from __future__ import annotations

import html
import os
import re
import threading
import time
from typing import Any

import httpx

from cache import hash_cache_key, redis_cache

YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"

# Education (27) and Science & Technology (28) only.
ALLOWED_STUDY_CATEGORY_IDS = frozenset({"27", "28"})

# Strict blocklist preventing 18+, NSFW, entertainment, gaming, or non-study queries & results.
BLOCKED_NON_STUDY_PATTERN = re.compile(
    r"(?:(?:^|\W)18\+(?=\W|$))|"
    r"\b("
    r"sex|sexy|porn|xxx|nude|nsfw|adult|erotic|bikini|hentai|onlyfans|kissing|romance|"
    r"hot\s*girl|hot\s*boy|hot\s*video|boobs|dick|fuck|bitch|drugs|weed|alcohol|"
    r"gambling|betting|casino|pubg|bgmi|free\s*fire|gta|minecraft|valorant|gaming|"
    r"gameplay|roast|comedy|standup|prank|meme|reels|tiktok|full\s*movie|"
    r"movie\s*trailer|trailer|web\s*series|gossip|bigg\s*boss|bollywood|"
    r"item\s*song|party\s*song|dj\s*song|vlog|unboxing|ipl|ufc|wwe|cricket\s*highlights|celebrity"
    r")\b",
    re.IGNORECASE,
)

STUDY_TOPIC_PATTERN = re.compile(
    r"\b("
    r"jee|neet|bitsat|eamcet|kcet|comedk|wbjee|viteee|mhtcet|iit|ncert|cbse|icse|"
    r"physics|chemistry|math|maths|mathematics|biology|botany|zoology|"
    r"lecture|one\s*shot|oneshot|chapter|pyq|pyqs|revision|formula|syllabus|exam|"
    r"class\s*11|class\s*12|organic|inorganic|physical|electrostatics|mechanics|"
    r"thermodynamics|optics|calculus|algebra|vectors|matrices|magnetism|modern|"
    r"reaction|equilibrium|kinematics|gravitation|study|coaching|tutorial|concept|"
    r"problem|problems|solution|solutions|mock\s*test|integration|differentiation"
    r")\b",
    re.IGNORECASE,
)

_DURATION_RE = re.compile(r"^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$")

PHYSICS_WALLAH_PATTERN = re.compile(
    r"\b("
    r"physics\s*wallah|pw|pw\s*jee|pw\s*neet|jee\s*wallah|neet\s*wallah|"
    r"competition\s*wallah|ncert\s*wallah|lakshya|arjuna|prayas|yakeen|"
    r"manzil|umeed|alakh\s*pandey|pankaj\s*sir"
    r")\b",
    re.IGNORECASE,
)

TOP_EDUCATOR_PATTERN = re.compile(
    r"\b("
    r"eduniti|mohit\s*tyagi|competishun|unacademy|vedantu|allen|motion|"
    r"physics\s*galaxy|ashish\s*arora|apni\s*kaksha|khan\s*academy|"
    r"organic\s*chemistry\s*tutor|nv\s*sir|neha\s*agarwal|sameer\s*chincholikar"
    r")\b",
    re.IGNORECASE,
)

ONESHOT_TITLE_PATTERN = re.compile(
    r"\b(one\s*shot|1\s*shot|oneshot|complete\s*chapter|full\s*chapter|marathon|revision)\b",
    re.IGNORECASE,
)


def parse_duration_seconds(raw: str | None) -> int:
    if not raw:
        return 0
    match = _DURATION_RE.match(raw.strip().upper())
    if not match:
        return 0
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    return hours * 3600 + minutes * 60 + seconds


class StudyFilterError(ValueError):
    """Raised when a search query violates study-only content rules."""


def format_iso_duration(raw: str | None) -> str:
    if not raw:
        return ""
    match = _DURATION_RE.match(raw.strip().upper())
    if not match:
        return ""
    hours = int(match.group(1) or 0)
    minutes = int(match.group(2) or 0)
    seconds = int(match.group(3) or 0)
    if hours > 0:
        return f"{hours}h {minutes:02d}m"
    if minutes > 0:
        return f"{minutes}:{seconds:02d}"
    return f"0:{seconds:02d}"


def _clean_text(raw: str | None) -> str:
    return html.unescape(str(raw or "")).strip()


def _is_safe_study_text(title: str, channel: str, description: str = "") -> bool:
    combined = f"{title} {channel} {description}"
    return BLOCKED_NON_STUDY_PATTERN.search(combined) is None


def build_study_query(raw_query: str) -> str:
    cleaned = re.sub(r"\s+", " ", (raw_query or "").strip())
    if not cleaned:
        return "JEE Main One Shot Physics Chemistry Mathematics lecture"
    if BLOCKED_NON_STUDY_PATTERN.search(cleaned):
        raise StudyFilterError("Only study and exam preparation searches are allowed.")
    if STUDY_TOPIC_PATTERN.search(cleaned):
        return cleaned
    return f"{cleaned} study lecture JEE NEET"


def _pick_thumbnail(thumbnails: dict[str, Any] | None) -> str:
    if not isinstance(thumbnails, dict):
        return ""
    for key in ("high", "medium", "default"):
        entry = thumbnails.get(key)
        if isinstance(entry, dict) and entry.get("url"):
            return str(entry["url"])
    return ""


class YouTubeStudyService:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: httpx.Client | None = None
        self._search_cache: dict[tuple[str, str], tuple[float, list[dict[str, Any]]]] = {}
        self._playlist_cache: dict[str, tuple[float, dict[str, Any]]] = {}

    def _get_api_key(self) -> str:
        return os.getenv("YOUTUBE_API_KEY", "").strip()

    def _get_client(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(timeout=httpx.Timeout(12.0, connect=6.0))
        return self._client

    def search_study_content(
        self,
        raw_query: str,
        item_filter: str = "all",
    ) -> dict[str, Any]:
        scoped_query = build_study_query(raw_query)
        api_key = self._get_api_key()
        if not api_key:
            raise RuntimeError("YOUTUBE_API_KEY is not configured in Backend/.env.")
        norm_filter = (
            item_filter if item_filter in ("all", "oneshot", "video", "playlist") else "all"
        )
        cache_key = (scoped_query.lower(), norm_filter)
        redis_key = f"rankup:yt:search:{hash_cache_key(norm_filter, scoped_query.lower())}"
        now = time.monotonic()

        with self._lock:
            cached = self._search_cache.get(cache_key)
            if cached and cached[0] > now:
                return {"query": scoped_query, "items": cached[1]}

        redis_cached = redis_cache.get_json(redis_key)
        if isinstance(redis_cached, list):
            with self._lock:
                self._search_cache[cache_key] = (now + 600.0, redis_cached)
            return {"query": scoped_query, "items": redis_cached}

        search_types = "video,playlist" if norm_filter == "all" else ("video" if norm_filter == "oneshot" else norm_filter)
        yt_query = (
            scoped_query
            if norm_filter != "oneshot" or ONESHOT_TITLE_PATTERN.search(scoped_query)
            else f"{scoped_query} one shot"
        )
        client = self._get_client()

        pw_query = (
            f"{yt_query} Physics Wallah"
            if not PHYSICS_WALLAH_PATTERN.search(yt_query)
            else yt_query
        )

        # Query Physics Wallah prioritized results + broad top study results cleanly.
        search_batches: list[list[dict[str, Any]]] = []
        if pw_query != yt_query:
            pw_resp = client.get(
                f"{YOUTUBE_API_BASE}/search",
                params={
                    "part": "snippet",
                    "q": pw_query,
                    "type": search_types,
                    "safeSearch": "strict",
                    "relevanceLanguage": "en",
                    "maxResults": 8,
                    "key": api_key,
                },
            )
            if pw_resp.status_code == 200:
                search_batches.append(pw_resp.json().get("items") or [])

        broad_resp = client.get(
            f"{YOUTUBE_API_BASE}/search",
            params={
                "part": "snippet",
                "q": yt_query,
                "type": search_types,
                "safeSearch": "strict",
                "relevanceLanguage": "en",
                "maxResults": 16,
                "key": api_key,
            },
        )
        broad_resp.raise_for_status()
        search_batches.append(broad_resp.json().get("items") or [])

        video_ids: list[str] = []
        playlist_ids: list[str] = []
        seen_keys: set[tuple[str, str]] = set()
        ordered_refs: list[tuple[str, str, dict[str, Any]]] = []

        for batch in search_batches:
            for raw in batch:
                id_obj = raw.get("id") or {}
                snippet = raw.get("snippet") or {}
                kind = id_obj.get("kind")
                if kind == "youtube#video" and id_obj.get("videoId"):
                    vid = str(id_obj["videoId"])
                    if ("video", vid) not in seen_keys:
                        seen_keys.add(("video", vid))
                        video_ids.append(vid)
                        ordered_refs.append(("video", vid, snippet))
                elif kind == "youtube#playlist" and id_obj.get("playlistId"):
                    pid = str(id_obj["playlistId"])
                    if ("playlist", pid) not in seen_keys:
                        seen_keys.add(("playlist", pid))
                        playlist_ids.append(pid)
                        ordered_refs.append(("playlist", pid, snippet))

        # Single batch metadata call per item type (zero per-item N+1 fetches).
        video_meta: dict[str, dict[str, Any]] = {}
        if video_ids:
            v_resp = client.get(
                f"{YOUTUBE_API_BASE}/videos",
                params={
                    "part": "snippet,contentDetails,status",
                    "id": ",".join(video_ids[:50]),
                    "key": api_key,
                },
            )
            v_resp.raise_for_status()
            for v in v_resp.json().get("items") or []:
                video_meta[str(v["id"])] = v

        playlist_meta: dict[str, dict[str, Any]] = {}
        if playlist_ids:
            p_resp = client.get(
                f"{YOUTUBE_API_BASE}/playlists",
                params={
                    "part": "snippet,contentDetails",
                    "id": ",".join(playlist_ids[:50]),
                    "key": api_key,
                },
            )
            p_resp.raise_for_status()
            for pl in p_resp.json().get("items") or []:
                playlist_meta[str(pl["id"])] = pl

        scored_results: list[tuple[tuple[int, int, int, int], dict[str, Any]]] = []
        for idx, (item_type, item_id, base_snippet) in enumerate(ordered_refs):
            if item_type == "video":
                meta = video_meta.get(item_id)
                if not meta:
                    continue
                status = meta.get("status") or {}
                snippet = meta.get("snippet") or base_snippet
                details = meta.get("contentDetails") or {}
                rating = (details.get("contentRating") or {}).get("ytRating")
                if (
                    status.get("embeddable") is not True
                    or status.get("privacyStatus") != "public"
                    or rating == "ytAgeRestricted"
                ):
                    continue
                cat_id = str(snippet.get("categoryId") or "")
                if cat_id and cat_id not in ALLOWED_STUDY_CATEGORY_IDS:
                    continue
                title = _clean_text(snippet.get("title"))
                channel = _clean_text(snippet.get("channelTitle"))
                desc = _clean_text(snippet.get("description"))
                if not title or not _is_safe_study_text(title, channel, desc):
                    continue
                duration_sec = parse_duration_seconds(details.get("duration"))
                if norm_filter == "oneshot" and 0 < duration_sec < 120:
                    continue
                duration_label = format_iso_duration(details.get("duration"))

                educator_text = f"{channel} {title}"
                pw_rank = (
                    3
                    if PHYSICS_WALLAH_PATTERN.search(educator_text)
                    else 2 if TOP_EDUCATOR_PATTERN.search(educator_text) else 1
                )
                is_oneshot = (
                    2
                    if ONESHOT_TITLE_PATTERN.search(title) or duration_sec >= 1800
                    else 1
                )
                item_obj = {
                    "item_id": item_id,
                    "item_type": "video",
                    "title": title,
                    "channel_title": channel,
                    "thumbnail_url": _pick_thumbnail(snippet.get("thumbnails")),
                    "duration_label": duration_label,
                    "video_count": 1,
                }
                scored_results.append(((pw_rank, 1, is_oneshot, -idx), item_obj))
            else:
                meta = playlist_meta.get(item_id)
                if not meta:
                    continue
                snippet = meta.get("snippet") or base_snippet
                details = meta.get("contentDetails") or {}
                item_count = int(details.get("itemCount") or 0)
                if item_count < 1:
                    continue
                title = _clean_text(snippet.get("title"))
                channel = _clean_text(snippet.get("channelTitle"))
                desc = _clean_text(snippet.get("description"))
                if not title or not _is_safe_study_text(title, channel, desc):
                    continue
                if not STUDY_TOPIC_PATTERN.search(f"{title} {channel} {desc}"):
                    continue
                educator_text = f"{channel} {title}"
                pw_rank = (
                    3
                    if PHYSICS_WALLAH_PATTERN.search(educator_text)
                    else 2 if TOP_EDUCATOR_PATTERN.search(educator_text) else 1
                )
                item_obj = {
                    "item_id": item_id,
                    "item_type": "playlist",
                    "title": title,
                    "channel_title": channel,
                    "thumbnail_url": _pick_thumbnail(snippet.get("thumbnails")),
                    "duration_label": f"{item_count} videos",
                    "video_count": item_count,
                }
                scored_results.append(((pw_rank, 0, min(item_count, 50), -idx), item_obj))

        scored_results.sort(key=lambda pair: pair[0], reverse=True)
        results = [item for _, item in scored_results[:18]]

        with self._lock:
            self._search_cache[cache_key] = (now + 600.0, results)
        redis_cache.set_json(redis_key, results, ttl_seconds=1800)

        return {"query": scoped_query, "items": results}

    def get_playlist_lessons(self, playlist_id: str) -> dict[str, Any]:
        api_key = self._get_api_key()
        if not api_key:
            raise RuntimeError("YOUTUBE_API_KEY is not configured in Backend/.env.")

        pid = playlist_id.strip()
        if not re.match(r"^[A-Za-z0-9_-]{8,64}$", pid):
            raise StudyFilterError("Invalid playlist ID.")

        now = time.monotonic()
        with self._lock:
            cached = self._playlist_cache.get(pid)
            if cached and cached[0] > now:
                return cached[1]

        redis_key = f"rankup:yt:playlist:{pid}"
        redis_cached = redis_cache.get_json(redis_key)
        if isinstance(redis_cached, dict):
            with self._lock:
                self._playlist_cache[pid] = (now + 600.0, redis_cached)
            return redis_cached

        client = self._get_client()
        pl_resp = client.get(
            f"{YOUTUBE_API_BASE}/playlists",
            params={"part": "snippet,contentDetails", "id": pid, "key": api_key},
        )
        pl_resp.raise_for_status()
        pl_rows = pl_resp.json().get("items") or []
        if not pl_rows:
            raise StudyFilterError("Playlist not found.")

        pl_meta = pl_rows[0]
        pl_snippet = pl_meta.get("snippet") or {}
        pl_title = _clean_text(pl_snippet.get("title"))
        pl_channel = _clean_text(pl_snippet.get("channelTitle"))
        if not _is_safe_study_text(pl_title, pl_channel, _clean_text(pl_snippet.get("description"))):
            raise StudyFilterError("Playlist blocked by study filter.")

        items_resp = client.get(
            f"{YOUTUBE_API_BASE}/playlistItems",
            params={
                "part": "snippet,contentDetails",
                "playlistId": pid,
                "maxResults": 50,
                "key": api_key,
            },
        )
        items_resp.raise_for_status()
        raw_entries = items_resp.json().get("items") or []

        video_ids = [
            str(entry["contentDetails"]["videoId"])
            for entry in raw_entries
            if (entry.get("contentDetails") or {}).get("videoId")
        ]

        video_meta: dict[str, dict[str, Any]] = {}
        if video_ids:
            v_resp = client.get(
                f"{YOUTUBE_API_BASE}/videos",
                params={
                    "part": "contentDetails,status",
                    "id": ",".join(video_ids[:50]),
                    "key": api_key,
                },
            )
            v_resp.raise_for_status()
            for v in v_resp.json().get("items") or []:
                video_meta[str(v["id"])] = v

        lessons: list[dict[str, Any]] = []
        for idx, entry in enumerate(raw_entries):
            snippet = entry.get("snippet") or {}
            vid = str((entry.get("contentDetails") or {}).get("videoId") or "")
            if not vid:
                continue
            v_info = video_meta.get(vid)
            if not v_info:
                continue
            status = v_info.get("status") or {}
            details = v_info.get("contentDetails") or {}
            rating = (details.get("contentRating") or {}).get("ytRating")
            if (
                status.get("embeddable") is not True
                or status.get("privacyStatus") == "private"
                or rating == "ytAgeRestricted"
            ):
                continue
            lesson_title = _clean_text(snippet.get("title"))
            if not lesson_title or lesson_title.lower() in ("private video", "deleted video"):
                continue
            if not _is_safe_study_text(lesson_title, pl_channel):
                continue
            lessons.append(
                {
                    "video_id": vid,
                    "title": lesson_title,
                    "thumbnail_url": _pick_thumbnail(snippet.get("thumbnails")),
                    "duration_label": format_iso_duration(details.get("duration")),
                    "position": idx + 1,
                }
            )

        payload = {
            "playlist_id": pid,
            "title": pl_title,
            "channel_title": pl_channel,
            "thumbnail_url": _pick_thumbnail(pl_snippet.get("thumbnails")),
            "video_count": len(lessons),
            "lessons": lessons,
        }

        with self._lock:
            self._playlist_cache[pid] = (now + 600.0, payload)
        redis_cache.set_json(redis_key, payload, ttl_seconds=3600)

        return payload


youtube_study_service = YouTubeStudyService()
