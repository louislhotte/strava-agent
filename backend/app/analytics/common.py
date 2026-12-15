"""Shared helpers for the deterministic analytics engine."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime

from app.schemas import StravaActivitySummary

RUN_SPORTS = frozenset({"Run", "TrailRun", "VirtualRun"})
RIDE_SPORTS = frozenset(
    {"Ride", "VirtualRide", "GravelRide", "MountainBikeRide", "EBikeRide", "EMountainBikeRide"}
)


@dataclass(frozen=True)
class AthleteProfile:
    """Physiological anchors every HR-based metric is computed against."""

    max_hr: int = 192
    resting_hr: int = 50
    threshold_pace_sec_km: int = 255


def is_run(activity: StravaActivitySummary) -> bool:
    return activity.sport_type in RUN_SPORTS


def is_ride(activity: StravaActivitySummary) -> bool:
    return activity.sport_type in RIDE_SPORTS


def local_day(activity: StravaActivitySummary) -> date:
    """Calendar date in the athlete's local time (Strava encodes it in ``start_date_local``)."""
    return date.fromisoformat((activity.start_date_local or activity.start_date)[:10])


def started_at(activity: StravaActivitySummary) -> datetime:
    parsed = datetime.fromisoformat(activity.start_date.replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def pct(part: float, whole: float, digits: int = 1) -> float:
    return round(part / whole * 100, digits) if whole else 0.0
