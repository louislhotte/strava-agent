"""Strava API v3 client: pagination, normalization, caching, rate limits, token refresh."""

from __future__ import annotations

import asyncio
import time
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from app.config import Settings
from app.polyline import decode_polyline, encode_polyline
from app.strava.client import ACTIVITIES_PER_PAGE, StravaApiClient
from app.strava.errors import StravaApiError, StravaAuthError, StravaRateLimitError
from app.strava.normalize import normalize_activity, normalize_streams
from app.strava.oauth import StravaOAuth
from app.strava.rate_limit import RateLimitTracker

BASE = "https://www.strava.com/api/v3"


def raw_activity(activity_id: int, days_ago: float = 1, **overrides: Any) -> dict[str, Any]:
    start = datetime.now(UTC) - timedelta(days=days_ago)
    raw = {
        "resource_state": 2,
        "id": activity_id,
        "name": f"Run {activity_id}",
        "type": "Run",
        "sport_type": "Run",
        "start_date": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "start_date_local": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "distance": 10000.0,
        "moving_time": 3000,
        "elapsed_time": 3100,
        "total_elevation_gain": 40.0,
        "average_speed": 3.333,
        "max_speed": 4.1,
        "has_heartrate": True,
        "average_heartrate": 148.2,
        "max_heartrate": 171.0,
        "kudos_count": 3,
        "achievement_count": 1,
        "map": {"id": f"a{activity_id}", "summary_polyline": "", "resource_state": 2},
    }
    raw.update(overrides)
    return raw


def usage_headers(short: int = 10, daily: int = 50) -> dict[str, str]:
    return {
        "X-RateLimit-Limit": "200,2000",
        "X-RateLimit-Usage": f"{short},{daily}",
        "X-ReadRateLimit-Limit": "100,1000",
        "X-ReadRateLimit-Usage": f"{short},{daily}",
    }


def make_client(handler, tracker: RateLimitTracker | None = None) -> StravaApiClient:
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))

    async def token() -> str:
        return "token"

    return StravaApiClient(http, token, BASE, tracker)


# --------------------------------------------------------------------------- polyline


def test_polyline_matches_google_reference_vector() -> None:
    coords = [(38.5, -120.2), (40.7, -120.95), (43.252, -126.453)]
    encoded = encode_polyline(coords)
    assert encoded == "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
    assert decode_polyline(encoded) == coords


def test_polyline_rejects_truncated_input() -> None:
    with pytest.raises(ValueError):
        decode_polyline("_ewiHeqq")


# --------------------------------------------------------------------------- normalization


def test_normalize_activity_handles_missing_hr_and_blank_polyline() -> None:
    raw = raw_activity(7, has_heartrate=False)
    raw.pop("sport_type")
    activity = normalize_activity(raw)
    assert activity.sport_type == "Run"
    assert activity.average_heartrate is None
    assert activity.map.summary_polyline is None


def test_normalize_streams_accepts_list_form_and_downsamples() -> None:
    n = 1000
    raw = [
        {"type": "time", "data": list(range(n))},
        {"type": "distance", "data": [i * 3.0 for i in range(n)]},
        {"type": "velocity_smooth", "data": [3.0] * n},
        {"type": "heartrate", "data": [150] * n},
    ]
    points = normalize_streams(raw, max_points=100)
    assert len(points) <= 101
    assert points[-1].time_sec == n - 1
    assert points[0].pace_sec_per_km == 333
    assert points[0].altitude_m == 0.0


# --------------------------------------------------------------------------- rate limits


def test_rate_limit_tracker_prefers_read_headers_and_blocks_when_exhausted() -> None:
    tracker = RateLimitTracker()
    tracker.update_from_headers(usage_headers(short=100, daily=400))
    snap = tracker.snapshot()
    assert (snap.short_term_usage, snap.short_term_limit) == (100, 100)
    assert (snap.daily_usage, snap.daily_limit) == (400, 1000)
    with pytest.raises(StravaRateLimitError) as exc:
        tracker.ensure_capacity()
    assert 0 < exc.value.retry_after_sec <= 900


def test_rate_limit_window_resets_on_next_quarter_hour() -> None:
    tracker = RateLimitTracker()
    tracker.update_from_headers(usage_headers(short=100, daily=400))
    later = datetime.now(UTC) + timedelta(minutes=16)
    assert tracker.snapshot(later).short_term_usage == 0
    tracker.ensure_capacity(later)  # does not raise


def test_rate_limit_ignores_garbage_headers() -> None:
    tracker = RateLimitTracker()
    tracker.update_from_headers({"X-RateLimit-Usage": "abc", "X-RateLimit-Limit": "200,2000"})
    assert tracker.snapshot().updated_at is None


# --------------------------------------------------------------------------- client


def test_list_activities_paginates_and_tracks_quota() -> None:
    calls: list[dict[str, str]] = []
    first_page = [raw_activity(i, days_ago=0.5 + i / 1000) for i in range(ACTIVITIES_PER_PAGE)]
    second_page = [raw_activity(10_000 + i, days_ago=2) for i in range(3)]

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.headers["authorization"] == "Bearer token"
        params = dict(request.url.params)
        calls.append(params)
        page = first_page if params["page"] == "1" else second_page if params["page"] == "2" else []
        return httpx.Response(200, json=page, headers=usage_headers(len(calls), 40 + len(calls)))

    client = make_client(handler)
    activities = asyncio.run(client.list_activities(30))
    assert len(activities) == ACTIVITIES_PER_PAGE + 3
    assert [c["page"] for c in calls] == ["1", "2"]
    assert calls[0]["per_page"] == str(ACTIVITIES_PER_PAGE)
    assert activities == sorted(activities, key=lambda a: a.start_date, reverse=True)
    assert client.rate_limit.snapshot().short_term_usage == 2
    assert client.last_synced_at is not None

    # Cached: a narrower window is served from the superset without another request.
    narrower = asyncio.run(client.list_activities(1))
    assert len(calls) == 2
    assert all(a.id < ACTIVITIES_PER_PAGE for a in narrower)


def test_api_errors_and_429_are_typed() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/athlete"):
            return httpx.Response(429, text="Rate Limit Exceeded", headers={"Retry-After": "120"})
        return httpx.Response(404, json={"message": "Record Not Found"})

    client = make_client(handler)
    with pytest.raises(StravaRateLimitError) as limited:
        asyncio.run(client.get_athlete())
    assert limited.value.retry_after_sec == 120
    with pytest.raises(StravaApiError) as missing:
        asyncio.run(client.get_athlete_stats(1))
    assert missing.value.status_code == 404


def test_activity_detail_combines_detail_and_streams() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/streams"):
            assert request.url.params["key_by_type"] == "true"
            return httpx.Response(
                200,
                json={
                    "time": {"data": [0, 10, 20]},
                    "distance": {"data": [0, 30, 60]},
                    "heartrate": {"data": [120, 130, 140]},
                    "velocity_smooth": {"data": [3, 3, 3]},
                    "latlng": {"data": [[48.85, 2.35], [48.851, 2.351], [48.852, 2.352]]},
                },
            )
        detail = raw_activity(42, description="Tempo", gear={"name": "Vaporfly"})
        detail["map"]["polyline"] = "_p~iF~ps|U_ulLnnqC_mqNvxq`@"
        detail["splits_metric"] = [
            {
                "split": 1,
                "distance": 1000,
                "elapsed_time": 300,
                "moving_time": 300,
                "elevation_difference": 2.0,
                "average_speed": 3.33,
                "pace_zone": 2,
            }
        ]
        return httpx.Response(200, json=detail)

    bundle = asyncio.run(make_client(handler).get_activity_detail(42))
    assert bundle.gear_name == "Vaporfly"
    assert bundle.description == "Tempo"
    assert bundle.splits_metric[0].pace_zone == 2
    assert [p.heartrate for p in bundle.streams] == [120, 130, 140]
    assert bundle.streams[-1].latlng == (48.852, 2.352)
    assert bundle.streams[0].watts is None
    assert bundle.polyline == "_p~iF~ps|U_ulLnnqC_mqNvxq`@"


# --------------------------------------------------------------------------- OAuth


def oauth_settings(**overrides: Any) -> Settings:
    return Settings(
        _env_file=None,
        strava_client_id="123",
        strava_client_secret="secret",
        strava_refresh_token="refresh-1",
        **overrides,
    )


def test_authorize_url_contains_scopes_and_state() -> None:
    oauth = StravaOAuth(oauth_settings(), httpx.AsyncClient())
    url = oauth.authorize_url("xyz")
    assert url.startswith("https://www.strava.com/oauth/authorize?")
    assert "client_id=123" in url and "state=xyz" in url
    assert "activity%3Aread_all" in url


def test_expired_token_refreshes_once_under_concurrency() -> None:
    refreshes: list[dict[str, Any]] = []

    async def handler(request: httpx.Request) -> httpx.Response:
        import json

        refreshes.append(json.loads(request.content))
        await asyncio.sleep(0.01)
        return httpx.Response(
            200,
            json={
                "token_type": "Bearer",
                "access_token": "access-2",
                "refresh_token": "refresh-2",
                "expires_at": int(time.time()) + 21600,
                "expires_in": 21600,
            },
        )

    oauth = StravaOAuth(
        oauth_settings(strava_access_token="old", strava_token_expires_at=int(time.time()) - 5),
        httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )

    async def run() -> list[str]:
        return await asyncio.gather(*(oauth.get_valid_access_token() for _ in range(5)))

    tokens = asyncio.run(run())
    assert tokens == ["access-2"] * 5
    assert len(refreshes) == 1
    assert refreshes[0]["grant_type"] == "refresh_token"
    assert refreshes[0]["refresh_token"] == "refresh-1"
    assert oauth.tokens.refresh_token == "refresh-2"


def test_refresh_failure_surfaces_strava_status() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"message": "Bad Request"})

    oauth = StravaOAuth(oauth_settings(), httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    with pytest.raises(StravaAuthError) as exc:
        asyncio.run(oauth.get_valid_access_token())
    assert exc.value.status_code == 400


def test_missing_session_raises_401() -> None:
    oauth = StravaOAuth(Settings(_env_file=None), httpx.AsyncClient())
    with pytest.raises(StravaAuthError) as exc:
        asyncio.run(oauth.get_valid_access_token())
    assert exc.value.status_code == 401


# --------------------------------------------------------------------------- token persistence


def token_response(access: str, refresh: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "token_type": "Bearer",
            "access_token": access,
            "refresh_token": refresh,
            "expires_at": int(time.time()) + 21600,
            "athlete": {"id": 7, "firstname": "Louis", "lastname": "Lhotte"},
        },
    )


def test_rotated_tokens_survive_restart(isolated_token_store) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return token_response("access-new", "refresh-rotated")

    settings = oauth_settings()  # .env still holds the stale "refresh-1"
    oauth = StravaOAuth(settings, httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    asyncio.run(oauth.exchange_code("code"))

    assert isolated_token_store.exists()
    assert isolated_token_store.stat().st_mode & 0o777 == 0o600

    restarted = StravaOAuth(settings, httpx.AsyncClient())
    assert restarted.tokens.refresh_token == "refresh-rotated"
    assert restarted.athlete_summary is not None and restarted.athlete_summary.firstname == "Louis"
    assert asyncio.run(restarted.get_valid_access_token()) == "access-new"

    restarted.clear()
    assert not isolated_token_store.exists()
    assert StravaOAuth(settings, httpx.AsyncClient()).tokens.refresh_token == "refresh-1"


def test_corrupt_token_store_is_ignored(isolated_token_store) -> None:
    isolated_token_store.write_text("{not json")
    oauth = StravaOAuth(oauth_settings(), httpx.AsyncClient())
    assert oauth.tokens.refresh_token == "refresh-1"


def test_token_store_can_be_disabled(isolated_token_store, monkeypatch) -> None:
    monkeypatch.setenv("STRAVA_TOKEN_STORE_PATH", "off")

    def handler(request: httpx.Request) -> httpx.Response:
        return token_response("a", "r")

    oauth = StravaOAuth(oauth_settings(), httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    asyncio.run(oauth.exchange_code("code"))
    assert not isolated_token_store.exists()
