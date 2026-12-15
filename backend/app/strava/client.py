"""Rate-limit-aware, cached async client for the Strava API v3 endpoints we consume."""

from __future__ import annotations

import asyncio
import logging
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx

from app.schemas import (
    ActivityDetailBundle,
    StravaActivitySummary,
    StravaAthlete,
    StravaAthleteStats,
)
from app.strava.errors import StravaApiError, StravaRateLimitError
from app.strava.normalize import (
    STREAM_KEYS,
    normalize_activity,
    normalize_athlete,
    normalize_splits,
    normalize_stats,
    normalize_streams,
)
from app.strava.rate_limit import RateLimitTracker

logger = logging.getLogger(__name__)

CACHE_TTL_SEC = 300
ACTIVITIES_PER_PAGE = 200  # Strava maximum; fewer pages means fewer quota hits.
MAX_ACTIVITY_PAGES = 10

TokenProvider = Callable[[], Awaitable[str]]


class StravaApiClient:
    """Fetches athlete, stats, activities, and activity detail + streams.

    The same client serves live and demo data: demo mode injects an ``httpx`` mock
    transport that answers with Strava-schema JSON, so both paths share pagination,
    rate-limit tracking, caching, and normalization.
    """

    def __init__(
        self,
        http: httpx.AsyncClient,
        token_provider: TokenProvider,
        base_url: str,
        rate_limit: RateLimitTracker | None = None,
    ) -> None:
        self._http = http
        self._token_provider = token_provider
        self._base_url = base_url.rstrip("/")
        self.rate_limit = rate_limit or RateLimitTracker()
        self._cache: dict[str, tuple[float, Any]] = {}
        self.last_synced_at: str | None = None
        self.athlete: StravaAthlete | None = None

    # ------------------------------------------------------------------ cache

    def clear_cache(self) -> None:
        self._cache.clear()
        logger.info("Cleared Strava API response cache")

    def _get_cached(self, key: str) -> Any | None:
        entry = self._cache.get(key)
        if entry is None:
            return None
        expires_at, value = entry
        if time.monotonic() > expires_at:
            del self._cache[key]
            return None
        return value

    def _set_cached(self, key: str, value: Any) -> None:
        self._cache[key] = (time.monotonic() + CACHE_TTL_SEC, value)

    def _mark_synced(self) -> None:
        self.last_synced_at = datetime.now(UTC).isoformat()

    # ------------------------------------------------------------------ transport

    async def _request(self, path: str, params: dict[str, Any] | None = None) -> Any:
        self.rate_limit.ensure_capacity()
        token = await self._token_provider()
        try:
            response = await self._http.get(
                f"{self._base_url}{path}",
                params=params,
                headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
            )
        except httpx.HTTPError as exc:
            raise StravaApiError(f"Strava API request to {path} failed: {exc}", 502) from exc

        self.rate_limit.update_from_headers(response.headers)

        if response.status_code == 429:
            raise StravaRateLimitError(
                f"Strava API rate limit exceeded on {path}: {response.text}",
                retry_after_sec=int(response.headers.get("retry-after", "900")),
            )
        if response.status_code >= 400:
            status = response.status_code if response.status_code in (401, 403, 404) else 502
            raise StravaApiError(
                f"Strava API request failed for {path} ({response.status_code}): {response.text}",
                status,
            )
        return response.json()

    # ------------------------------------------------------------------ resources

    async def get_athlete(self) -> StravaAthlete:
        cached = self._get_cached("athlete")
        if cached is not None:
            return cached
        athlete = normalize_athlete(await self._request("/athlete"))
        self._set_cached("athlete", athlete)
        self.athlete = athlete
        self._mark_synced()
        return athlete

    async def get_athlete_stats(self, athlete_id: int) -> StravaAthleteStats:
        key = f"stats:{athlete_id}"
        cached = self._get_cached(key)
        if cached is not None:
            return cached
        stats = normalize_stats(await self._request(f"/athletes/{athlete_id}/stats"))
        self._set_cached(key, stats)
        return stats

    async def list_activities(self, days_back: int = 180) -> list[StravaActivitySummary]:
        """All activities started within ``days_back`` days, newest first."""
        cutoff = datetime.now(UTC) - timedelta(days=days_back)

        # Reuse any cached superset window instead of spending quota on a refetch.
        for key, (expires_at, value) in list(self._cache.items()):
            if (
                key.startswith("activities:")
                and time.monotonic() <= expires_at
                and int(key.split(":", 1)[1]) >= days_back
            ):
                return [a for a in value if _parse_utc(a.start_date) >= cutoff]

        after_epoch = int(cutoff.timestamp())
        collected: list[StravaActivitySummary] = []
        seen: set[int] = set()

        for page in range(1, MAX_ACTIVITY_PAGES + 1):
            batch = await self._request(
                "/athlete/activities",
                {"after": after_epoch, "per_page": ACTIVITIES_PER_PAGE, "page": page},
            )
            if not isinstance(batch, list) or not batch:
                break

            added = 0
            for raw in batch:
                activity_id = int(raw["id"])
                if activity_id in seen:
                    logger.warning("Duplicate activity %s on page %s", activity_id, page)
                    continue
                seen.add(activity_id)
                collected.append(normalize_activity(raw))
                added += 1

            if added == 0 or len(batch) < ACTIVITIES_PER_PAGE:
                break
            if page == MAX_ACTIVITY_PAGES:
                logger.warning(
                    "Reached %d-page cap while paginating activities (%d collected)",
                    MAX_ACTIVITY_PAGES,
                    len(collected),
                )

        collected.sort(key=lambda a: a.start_date, reverse=True)
        self._set_cached(f"activities:{days_back}", collected)
        self._mark_synced()
        return collected

    async def get_activity_detail(self, activity_id: int) -> ActivityDetailBundle:
        key = f"activity:{activity_id}"
        cached = self._get_cached(key)
        if cached is not None:
            return cached

        detail_raw, streams_raw = await asyncio.gather(
            self._request(f"/activities/{activity_id}"),
            self._request(
                f"/activities/{activity_id}/streams",
                {"keys": ",".join(STREAM_KEYS), "key_by_type": "true"},
            ),
        )
        bundle = ActivityDetailBundle(
            activity=normalize_activity(detail_raw),
            description=detail_raw.get("description") or None,
            gear_name=(detail_raw.get("gear") or {}).get("name"),
            device_name=detail_raw.get("device_name") or None,
            polyline=(detail_raw.get("map") or {}).get("polyline") or None,
            splits_metric=normalize_splits(detail_raw.get("splits_metric")),
            streams=normalize_streams(streams_raw),
        )
        self._set_cached(key, bundle)
        return bundle


def _parse_utc(iso: str) -> datetime:
    parsed = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
