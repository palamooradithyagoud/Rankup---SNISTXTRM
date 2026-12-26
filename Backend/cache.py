from __future__ import annotations

import hashlib
import json
import logging
import os
from pathlib import Path
import threading
from typing import Any

from dotenv import load_dotenv
from upstash_redis import Redis

logger = logging.getLogger("rankup.cache")


def hash_cache_key(*parts: Any) -> str:
    raw = "|".join("" if p is None else str(p) for p in parts)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:20]


class RedisCache:
    """Thread-safe fail-open Upstash Redis REST cache wrapper."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: Any | None = None
        self._configured = False
        self._connected = False
        self._url: str = ""
        self._last_error: str | None = None

    @property
    def is_enabled(self) -> bool:
        return self._client is not None

    def configure_client(self, client: Any | None, label: str = "custom") -> None:
        with self._lock:
            self._client = client
            self._configured = client is not None
            self._connected = client is not None
            self._url = label if client is not None else ""
            self._last_error = None

    def init(self, url: str | None = None, token: str | None = None) -> bool:
        env_path = Path(__file__).with_name(".env")
        if env_path.exists():
            load_dotenv(env_path, override=False)

        resolved_url = (
            url if url is not None else os.getenv("UPSTASH_REDIS_REST_URL") or ""
        ).strip()
        resolved_token = (
            token if token is not None else os.getenv("UPSTASH_REDIS_REST_TOKEN") or ""
        ).strip()

        with self._lock:
            if not resolved_url or not resolved_token:
                self._client = None
                self._configured = False
                self._connected = False
                self._url = ""
                self._last_error = "UPSTASH_REDIS_REST_URL/TOKEN not configured"
                return False

            try:
                client = Redis(url=resolved_url, token=resolved_token)
                pong = client.ping()
                self._client = client
                self._configured = True
                self._connected = bool(pong)
                self._url = resolved_url
                self._last_error = None
                logger.info("Connected to Upstash Redis (%s)", resolved_url)
                return True
            except Exception as exc:
                # Keep client instance if URL/token valid so transient drops can recover cleanly
                self._client = Redis(url=resolved_url, token=resolved_token)
                self._configured = True
                self._connected = False
                self._url = resolved_url
                self._last_error = f"{type(exc).__name__}: {exc}"
                logger.warning("Upstash Redis unreachable at init (%s)", self._last_error)
                return False

    def close(self) -> None:
        with self._lock:
            self._client = None
            self._connected = False

    def ping(self) -> bool:
        client = self._client
        if client is None:
            return False
        try:
            ok = bool(client.ping())
            self._connected = ok
            self._last_error = None
            return ok
        except Exception as exc:
            self._connected = False
            self._last_error = f"{type(exc).__name__}: {exc}"
            return False

    def get_json(self, key: str) -> Any | None:
        client = self._client
        if client is None:
            return None
        try:
            raw = client.get(key)
            self._connected = True
            self._last_error = None
            if raw is None:
                return None
            if isinstance(raw, (dict, list, int, float, bool)):
                return raw
            if isinstance(raw, bytes):
                raw = raw.decode("utf-8")
            return json.loads(str(raw))
        except Exception as exc:
            self._last_error = f"{type(exc).__name__}: {exc}"
            logger.debug("Redis GET %s failed: %s", key, self._last_error)
            return None

    def set_json(self, key: str, value: Any, ttl_seconds: int = 300) -> bool:
        client = self._client
        if client is None:
            return False
        try:
            payload = json.dumps(value, separators=(",", ":"), default=str)
            client.set(key, payload, ex=max(1, int(ttl_seconds)))
            self._connected = True
            self._last_error = None
            return True
        except Exception as exc:
            self._last_error = f"{type(exc).__name__}: {exc}"
            logger.debug("Redis SET %s failed: %s", key, self._last_error)
            return False

    def delete(self, *keys: str) -> int:
        client = self._client
        clean_keys = [k for k in keys if k]
        if client is None or not clean_keys:
            return 0
        try:
            removed = int(client.delete(*clean_keys) or 0)
            self._connected = True
            self._last_error = None
            return removed
        except Exception as exc:
            self._last_error = f"{type(exc).__name__}: {exc}"
            logger.debug("Redis DEL failed: %s", self._last_error)
            return 0

    def get_version(self, key: str) -> str:
        client = self._client
        if client is None:
            return "1"
        try:
            val = client.get(key)
            self._connected = True
            return str(val) if val is not None else "1"
        except Exception as exc:
            self._last_error = f"{type(exc).__name__}: {exc}"
            return "1"

    def bump_version(self, key: str) -> str:
        client = self._client
        if client is None:
            return "1"
        try:
            val = client.incr(key)
            self._connected = True
            self._last_error = None
            return str(val)
        except Exception as exc:
            self._last_error = f"{type(exc).__name__}: {exc}"
            logger.debug("Redis INCR %s failed: %s", key, self._last_error)
            return "1"

    def status(self) -> dict[str, Any]:
        return {
            "provider": "upstash-redis",
            "configured": self._configured,
            "connected": self._connected,
            "url": self._url or None,
            "last_error": self._last_error,
        }


redis_cache = RedisCache()
