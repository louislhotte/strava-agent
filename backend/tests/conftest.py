from __future__ import annotations

from datetime import date, datetime

import pytest

from app.analytics.common import AthleteProfile
from app.config import Settings
from app.schemas import ActivityMap, StravaActivitySummary

TODAY = date(2026, 12, 15)


@pytest.fixture(autouse=True)
def isolated_token_store(tmp_path, monkeypatch: pytest.MonkeyPatch):
    """Never read or write the developer's real persisted Strava session in tests."""
    path = tmp_path / "strava_session.json"
    monkeypatch.setenv("STRAVA_TOKEN_STORE_PATH", str(path))
    return path


@pytest.fixture
def settings() -> Settings:
    """Settings isolated from the developer's real .env file."""
    return Settings(_env_file=None)


@pytest.fixture
def profile() -> AthleteProfile:
    return AthleteProfile(max_hr=192, resting_hr=50, threshold_pace_sec_km=255)


def make_activity(
    activity_id: int = 1,
    *,
    day: date = TODAY,
    sport: str = "Run",
    distance_m: float = 10_000,
    moving_time: int = 3_000,
    avg_hr: float | None = 150,
    elevation: float = 50,
    name: str | None = None,
) -> StravaActivitySummary:
    start = datetime(day.year, day.month, day.day, 7, 30).strftime("%Y-%m-%dT%H:%M:%SZ")
    return StravaActivitySummary(
        id=activity_id,
        name=name or f"{sport} #{activity_id}",
        sport_type=sport,
        type=sport,
        start_date=start,
        start_date_local=start,
        distance=distance_m,
        moving_time=moving_time,
        elapsed_time=moving_time + 60,
        total_elevation_gain=elevation,
        average_speed=distance_m / moving_time if moving_time else 0,
        max_speed=distance_m / moving_time * 1.2 if moving_time else 0,
        average_heartrate=avg_hr,
        max_heartrate=avg_hr + 12 if avg_hr else None,
        map=ActivityMap(id=f"a{activity_id}"),
    )
