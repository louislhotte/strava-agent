"""In-process ``httpx`` transport that impersonates the Strava API v3 for Demo Mode.

It answers the same paths, query parameters, error bodies, and rate-limit headers as
``https://www.strava.com/api/v3`` so the production client runs untouched in demo.
"""

from __future__ import annotations

import json
import logging
import re
import threading
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx

from app.demo.dataset import DEMO_ATHLETE_ID, PARIS, DemoDataset, build_demo_dataset

logger = logging.getLogger(__name__)

DEMO_ACCESS_TOKEN = "demo-access-token"
DEMO_BASE_URL = "https://demo.strava.local/api/v3"

# Strava's default per-application quotas: overall 200/2000, read 100/1000.
OVERALL_LIMITS = (200, 2000)
READ_LIMITS = (100, 1000)

_ACTIVITY_PATH = re.compile(r"^/activities/(\d+)$")
_STREAMS_PATH = re.compile(r"^/activities/(\d+)/streams$")
_STATS_PATH = re.compile(r"^/athletes/(\d+)/stats$")


def _fault(status: int, message: str, resource: str, field: str, code: str) -> httpx.Response:
    body = {"message": message, "errors": [{"resource": resource, "field": field, "code": code}]}
    return httpx.Response(status, json=body)


class _SimulatedQuota:
    """Counts requests per natural 15-minute window and per UTC day, like Strava."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._window: tuple[datetime, int] | None = None
        self._day: tuple[Any, int] | None = None

    def hit(self, now: datetime | None = None) -> tuple[int, int]:
        now = now or datetime.now(UTC)
        window_start = now.replace(minute=(now.minute // 15) * 15, second=0, microsecond=0)
        with self._lock:
            short = self._window[1] + 1 if self._window and self._window[0] == window_start else 1
            daily = self._day[1] + 1 if self._day and self._day[0] == now.date() else 1
            self._window = (window_start, short)
            self._day = (now.date(), daily)
        return short, daily


class DemoStravaApi:
    """Request handler for ``httpx.MockTransport`` backed by a daily-regenerated dataset."""

    def __init__(self, dataset_factory: Callable[[], DemoDataset] = build_demo_dataset) -> None:
        self._dataset_factory = dataset_factory
        self._dataset: DemoDataset | None = None
        self._dataset_lock = threading.Lock()
        self._quota = _SimulatedQuota()

    @property
    def dataset(self) -> DemoDataset:
        with self._dataset_lock:
            if self._dataset is None or self._dataset.generated_for != datetime.now(PARIS).date():
                self._dataset = self._dataset_factory()
                logger.info("Generated demo dataset: %d activities", len(self._dataset.activities))
            return self._dataset

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self.handle)

    def handle(self, request: httpx.Request) -> httpx.Response:
        response = self._route(request)
        short, daily = self._quota.hit()
        response.headers["X-RateLimit-Limit"] = f"{OVERALL_LIMITS[0]},{OVERALL_LIMITS[1]}"
        response.headers["X-RateLimit-Usage"] = f"{short},{daily}"
        response.headers["X-ReadRateLimit-Limit"] = f"{READ_LIMITS[0]},{READ_LIMITS[1]}"
        response.headers["X-ReadRateLimit-Usage"] = f"{short},{daily}"
        return response

    # ------------------------------------------------------------------ routing

    def _route(self, request: httpx.Request) -> httpx.Response:
        if request.headers.get("authorization") != f"Bearer {DEMO_ACCESS_TOKEN}":
            return _fault(401, "Authorization Error", "Athlete", "access_token", "invalid")
        if request.method != "GET":
            return _fault(405, "Method Not Allowed", "Request", "method", "invalid")

        path = request.url.path.removeprefix("/api/v3")
        params = request.url.params

        if path == "/athlete":
            return httpx.Response(200, json=self.dataset.athlete)
        if path == "/athlete/activities":
            return self._list_activities(params)
        if match := _STATS_PATH.match(path):
            if int(match.group(1)) != DEMO_ATHLETE_ID:
                return _fault(403, "Forbidden", "Athlete", "id", "forbidden")
            return httpx.Response(200, json=self.dataset.stats)
        if match := _ACTIVITY_PATH.match(path):
            found = self.dataset.detail_and_streams(int(match.group(1)))
            if found is None:
                return _fault(404, "Record Not Found", "Activity", "id", "invalid")
            return httpx.Response(200, json=found[0])
        if match := _STREAMS_PATH.match(path):
            return self._streams(int(match.group(1)), params)
        return _fault(404, "Record Not Found", "Resource", "path", "invalid")

    def _list_activities(self, params: httpx.QueryParams) -> httpx.Response:
        try:
            page = int(params.get("page", "1"))
            per_page = int(params.get("per_page", "30"))
            before = int(params["before"]) if "before" in params else None
            after = int(params["after"]) if "after" in params else None
        except ValueError:
            return _fault(400, "Bad Request", "Activity", "page", "invalid")
        if page < 1 or not 1 <= per_page <= 200:
            return _fault(400, "Bad Request", "Activity", "per_page", "invalid")

        def epoch(activity: dict[str, Any]) -> int:
            return int(datetime.fromisoformat(activity["start_date"]).timestamp())

        items = [
            a
            for a in self.dataset.activities
            if (before is None or epoch(a) < before) and (after is None or epoch(a) > after)
        ]
        # Strava returns ascending order when only `after` is supplied.
        if after is not None and before is None:
            items = list(reversed(items))
        start = (page - 1) * per_page
        return httpx.Response(200, json=items[start : start + per_page])

    def _streams(self, activity_id: int, params: httpx.QueryParams) -> httpx.Response:
        found = self.dataset.detail_and_streams(activity_id)
        if found is None:
            return _fault(404, "Record Not Found", "Activity", "id", "invalid")
        streams = found[1]
        requested = [k for k in params.get("keys", "").split(",") if k]
        # Strava always includes distance and time alongside requested keys.
        keys = [k for k in ("time", "distance", *requested) if k in streams]
        selected = {k: streams[k] for k in dict.fromkeys(keys)}
        if params.get("key_by_type", "false").lower() == "true":
            return httpx.Response(200, json=selected)
        as_list = [{"type": k, **v} for k, v in selected.items()]
        return httpx.Response(
            200, content=json.dumps(as_list).encode(), headers={"content-type": "application/json"}
        )
