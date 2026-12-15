"""Strava rate-limit tracking from ``X-(Read)RateLimit-*`` response headers.

Strava enforces two quotas per application: a 15-minute window that resets on the
natural quarter hour (:00, :15, :30, :45 UTC) and a daily window that resets at
midnight UTC. Each response reports ``usage`` and ``limit`` as ``"<15min>,<daily>"``.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta

from app.schemas import RateLimitStatus
from app.strava.errors import StravaRateLimitError

logger = logging.getLogger(__name__)

WARN_RATIO = 0.8


def _quarter_hour_start(moment: datetime) -> datetime:
    return moment.replace(minute=(moment.minute // 15) * 15, second=0, microsecond=0)


def _parse_pair(raw: str | None) -> tuple[int, int] | None:
    if not raw:
        return None
    parts = [p.strip() for p in raw.split(",")]
    if len(parts) < 2:
        return None
    try:
        return int(parts[0]), int(parts[1])
    except ValueError:
        return None


class RateLimitTracker:
    """Keeps the most recent quota snapshot and refuses calls once a window is exhausted."""

    def __init__(self, short_term_limit: int = 200, daily_limit: int = 2000) -> None:
        self._short_usage = 0
        self._daily_usage = 0
        self._short_limit = short_term_limit
        self._daily_limit = daily_limit
        self._updated_at: datetime | None = None

    def update_from_headers(self, headers: Mapping[str, str]) -> None:
        lowered = {k.lower(): v for k, v in headers.items()}
        usage_raw = lowered.get("x-readratelimit-usage") or lowered.get("x-ratelimit-usage")
        limit_raw = lowered.get("x-readratelimit-limit") or lowered.get("x-ratelimit-limit")
        if usage_raw is None or limit_raw is None:
            return

        usage = _parse_pair(usage_raw)
        limit = _parse_pair(limit_raw)
        if usage is None or limit is None:
            logger.warning(
                "Unparseable Strava rate-limit headers usage=%r limit=%r", usage_raw, limit_raw
            )
            return

        self._short_usage, self._daily_usage = usage
        self._short_limit, self._daily_limit = limit
        self._updated_at = datetime.now(UTC)

        if self._short_limit and self._short_usage / self._short_limit >= WARN_RATIO:
            logger.warning(
                "Approaching Strava 15-minute rate limit: %d/%d",
                self._short_usage,
                self._short_limit,
            )
        if self._daily_limit and self._daily_usage / self._daily_limit >= WARN_RATIO:
            logger.warning(
                "Approaching Strava daily rate limit: %d/%d", self._daily_usage, self._daily_limit
            )

    def snapshot(self, now: datetime | None = None) -> RateLimitStatus:
        """Current quota view; usage from an elapsed window is reported as reset."""
        now = now or datetime.now(UTC)
        short_usage, daily_usage = self._short_usage, self._daily_usage
        if self._updated_at is not None:
            if _quarter_hour_start(now) > _quarter_hour_start(self._updated_at):
                short_usage = 0
            if now.date() > self._updated_at.date():
                daily_usage = 0
        return RateLimitStatus(
            short_term_usage=short_usage,
            short_term_limit=self._short_limit,
            daily_usage=daily_usage,
            daily_limit=self._daily_limit,
            updated_at=self._updated_at.isoformat() if self._updated_at else None,
        )

    def ensure_capacity(self, now: datetime | None = None) -> None:
        """Raise before issuing a request that Strava would reject with HTTP 429."""
        now = now or datetime.now(UTC)
        snap = self.snapshot(now)
        if snap.daily_limit and snap.daily_usage >= snap.daily_limit:
            midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
            retry = int((midnight - now).total_seconds())
            raise StravaRateLimitError(
                f"Strava daily read quota exhausted ({snap.daily_usage}/{snap.daily_limit}). "
                f"Resets at 00:00 UTC (in {retry // 60} min).",
                retry_after_sec=retry,
            )
        if snap.short_term_limit and snap.short_term_usage >= snap.short_term_limit:
            next_window = _quarter_hour_start(now) + timedelta(minutes=15)
            retry = int((next_window - now).total_seconds())
            raise StravaRateLimitError(
                f"Strava 15-minute read quota exhausted "
                f"({snap.short_term_usage}/{snap.short_term_limit}). Retry in {retry}s.",
                retry_after_sec=retry,
            )
