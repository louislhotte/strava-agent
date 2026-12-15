"""HTTP API contract in demo mode, plus the live OAuth flow against a fake Strava server."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.demo.transport import DemoStravaApi
from app.main import create_app


@pytest.fixture
def client(settings: Settings) -> Iterator[TestClient]:
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def test_auth_status_defaults_to_demo(client: TestClient) -> None:
    status = client.get("/api/auth/status").json()
    assert status["mode"] == "demo"
    assert status["can_switch_to_live"] is False
    assert status["env_checklist"]["client_id_set"] is False


def test_dashboard_contract(client: TestClient) -> None:
    body = client.get("/api/dashboard", params={"days": 60}).json()
    assert body["mode"] == "demo" and body["window_days"] == 60
    assert body["athlete"]["firstname"] == "Louis"
    assert len(body["pmc_series"]) == 60
    assert len(body["weekly_volume"]) == 9
    assert [z["zone"] for z in body["zone_distribution"]] == ["Z1", "Z2", "Z3", "Z4", "Z5"]
    assert body["feedback"] and body["feedback"][0]["category"] == "load_management"
    assert 0 < len(body["recent_activities"]) <= 12
    assert all("computed_load" in a for a in body["recent_activities"])
    kpis = body["kpis"]
    assert kpis["current_tsb"] == pytest.approx(kpis["current_ctl"] - kpis["current_atl"], abs=0.11)
    assert body["rate_limit"]["short_term_limit"] == 100


def test_activities_filters(client: TestClient) -> None:
    everything = client.get("/api/activities", params={"days": 90}).json()
    assert {"Run", "Ride"} <= set(everything["available_sports"])
    rides = client.get("/api/activities", params={"days": 90, "sport": "Ride"}).json()
    assert rides["total"] == len(rides["activities"]) > 0
    assert all(a["sport_type"] == "Ride" for a in rides["activities"])
    searched = client.get("/api/activities", params={"days": 90, "search": "threshold"}).json()
    assert all("threshold" in a["name"].lower() for a in searched["activities"])


def test_activity_detail_contract(client: TestClient) -> None:
    activities = client.get("/api/activities", params={"days": 30, "sport": "Run"}).json()
    detail = client.get(f"/api/activities/{activities['activities'][0]['id']}").json()
    assert detail["splits_metric"] and detail["streams"]
    assert detail["map"]["summary_polyline"]
    assert sum(z["percentage"] for z in detail["zone_breakdown_sec"]) == pytest.approx(100, abs=0.5)
    assert detail["activity_insights"][-1]["id"] == "act-load-summary"
    assert detail["gear_name"]
    assert detail["device_name"]
    assert detail["polyline"] and len(detail["polyline"]) > len(detail["map"]["summary_polyline"])
    lat, lng = detail["streams"][0]["latlng"]
    assert 48.0 < lat < 49.5 and 1.5 < lng < 3.0  # Île-de-France
    assert detail["streams"][0]["cadence"] is not None


def test_unknown_activity_is_404_and_bad_query_is_422(client: TestClient) -> None:
    missing = client.get("/api/activities/123")
    assert missing.status_code == 404
    assert missing.json()["error"] == "StravaApiError"
    invalid = client.get("/api/dashboard", params={"days": 3})
    assert invalid.status_code == 422
    assert invalid.json()["error"] == "ValidationError"


def test_analytics_contract(client: TestClient) -> None:
    body = client.get("/api/analytics", params={"days": 365}).json()
    assert len(body["heatmap"]) == 365  # calendar spans the whole selected window
    assert body["heatmap"][-1]["date"] > body["heatmap"][0]["date"]
    assert body["efficiency_trend"]
    assert body["best_efforts"]
    assert body["longest_streak_days"] >= 1


def test_coach_brief_contract(client: TestClient) -> None:
    body = client.get("/api/coach-brief", params={"days": 30}).json()
    assert body["markdown"].startswith("# Strava Training Telemetry Brief (Last 30 Days)")
    assert body["structured"]["period_days"] == 30
    assert body["structured"]["deterministic_flags"]


def test_sync_and_mode_guard(client: TestClient) -> None:
    synced = client.post("/api/sync").json()
    assert synced["status"] == "synced" and synced["activities_loaded"] > 50
    refused = client.post("/api/auth/mode", json={"mode": "live"})
    assert refused.status_code == 400
    assert client.post("/api/auth/mode", json={"mode": "demo"}).json()["mode"] == "demo"


def test_login_requires_strava_app_credentials(client: TestClient) -> None:
    response = client.get("/api/auth/login", follow_redirects=False)
    assert response.status_code == 400
    assert "STRAVA_CLIENT_ID" in response.json()["message"]


# --------------------------------------------------------------------------- live OAuth flow


class FakeStrava:
    """Minimal fake of www.strava.com: OAuth token endpoint + a few API resources."""

    def __init__(self) -> None:
        self.token_requests: list[dict] = []
        demo = DemoStravaApi()
        self._demo = demo

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.path == "/oauth/token":
            body = json.loads(request.content)
            self.token_requests.append(body)
            return httpx.Response(
                200,
                json={
                    "token_type": "Bearer",
                    "access_token": "live-access",
                    "refresh_token": "live-refresh",
                    "expires_at": int(time.time()) + 21600,
                    "athlete": {"id": 96586510, "firstname": "Louis", "lastname": "Lhotte"},
                },
            )
        if request.headers.get("authorization") != "Bearer live-access":
            return httpx.Response(401, json={"message": "Authorization Error"})
        # Serve Strava-schema payloads by delegating to the demo implementation.
        proxied = httpx.Request(
            "GET", request.url, headers={"Authorization": "Bearer demo-access-token"}
        )
        return self._demo.handle(proxied)


def test_live_oauth_round_trip() -> None:
    fake = FakeStrava()
    settings = Settings(
        _env_file=None,
        strava_client_id="123",
        strava_client_secret="secret",
        frontend_url="http://localhost:5173",
    )
    app = create_app(settings, live_transport=httpx.MockTransport(fake.handler))
    with TestClient(app) as client:
        login = client.get("/api/auth/login", follow_redirects=False)
        assert login.status_code == 307
        state = parse_qs(urlparse(login.headers["location"]).query)["state"][0]

        forged = client.get(
            "/api/auth/callback", params={"code": "abc", "state": "forged"}, follow_redirects=False
        )
        assert forged.status_code == 400

        callback = client.get(
            "/api/auth/callback", params={"code": "abc", "state": state}, follow_redirects=False
        )
        assert callback.status_code == 307
        assert callback.headers["location"] == "http://localhost:5173/?connected=1"
        assert fake.token_requests[-1]["grant_type"] == "authorization_code"

        status = client.get("/api/auth/status").json()
        assert status["mode"] == "live" and status["live_connected"] is True
        assert status["athlete_summary"]["firstname"] == "Louis"

        dashboard = client.get("/api/dashboard", params={"days": 30}).json()
        assert dashboard["mode"] == "live"

        replay = client.get(
            "/api/auth/callback", params={"code": "abc", "state": state}, follow_redirects=False
        )
        assert replay.status_code == 400  # state is single-use

        logged_out = client.post("/api/auth/logout").json()
        assert logged_out["mode"] == "demo" and logged_out["can_switch_to_live"] is False


def test_oauth_denial_redirects_back_to_frontend() -> None:
    settings = Settings(_env_file=None, strava_client_id="1", strava_client_secret="s")
    with TestClient(create_app(settings)) as client:
        response = client.get(
            "/api/auth/callback", params={"error": "access_denied"}, follow_redirects=False
        )
    assert response.status_code == 307
    assert response.headers["location"].endswith("/?oauth_error=access_denied")


def test_env_refresh_token_starts_in_live_mode() -> None:
    settings = Settings(
        _env_file=None, strava_client_id="1", strava_client_secret="s", strava_refresh_token="r"
    )
    with TestClient(create_app(settings)) as client:
        status = client.get("/api/auth/status").json()
    assert status["mode"] == "live"
    assert status["env_checklist"]["refresh_token_set"] is True
