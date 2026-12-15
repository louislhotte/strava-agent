"""Heart-rate zones, 80/20 polarization, weekly volume, and per-sport breakdown."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta
from itertools import pairwise

from app.analytics.common import AthleteProfile, local_day, pct
from app.analytics.training_load import compute_activity_load
from app.schemas import (
    ActivityStreamPoint,
    SportBreakdownItem,
    StravaActivitySummary,
    WeeklyVolumePoint,
    ZoneTimeBreakdown,
)


@dataclass(frozen=True)
class ZoneSpec:
    zone: str
    label: str
    min_frac: float
    max_frac: float
    color: str


# Five-zone model as a fraction of max HR.
ZONE_SPECS: tuple[ZoneSpec, ...] = (
    ZoneSpec("Z1", "Recovery", 0.0, 0.68, "#94a3b8"),
    ZoneSpec("Z2", "Aerobic Base", 0.68, 0.78, "#3b82f6"),
    ZoneSpec("Z3", "Tempo / Grey", 0.78, 0.85, "#10b981"),
    ZoneSpec("Z4", "Threshold", 0.85, 0.92, "#f59e0b"),
    ZoneSpec("Z5", "VO2max", 0.92, 1.1, "#ef4444"),
)


@dataclass(frozen=True)
class PolarizedRatios:
    easy_pct: float
    moderate_pct: float
    hard_pct: float


def classify_hr_zone(hr: float, profile: AthleteProfile) -> int:
    frac = hr / profile.max_hr
    for index, spec in enumerate(ZONE_SPECS):
        if frac < spec.max_frac:
            return index
    return len(ZONE_SPECS) - 1


def _zones_from_buckets(buckets: list[float], profile: AthleteProfile) -> list[ZoneTimeBreakdown]:
    total = sum(buckets)
    return [
        ZoneTimeBreakdown(
            zone=spec.zone,
            label=spec.label,
            min_hr=round(profile.max_hr * spec.min_frac),
            max_hr=round(profile.max_hr * min(spec.max_frac, 1.0)),
            seconds=round(buckets[i]),
            percentage=pct(buckets[i], total),
            color=spec.color,
        )
        for i, spec in enumerate(ZONE_SPECS)
    ]


def zone_distribution_from_streams(
    streams: list[ActivityStreamPoint], profile: AthleteProfile
) -> list[ZoneTimeBreakdown]:
    """Exact time-in-zone from a heart-rate stream (time-weighted)."""
    buckets = [0.0] * len(ZONE_SPECS)
    for prev, curr in pairwise(streams):
        dt = max(0, curr.time_sec - prev.time_sec)
        if curr.heartrate is not None and dt > 0:
            buckets[classify_hr_zone(curr.heartrate, profile)] += dt
    return _zones_from_buckets(buckets, profile)


def aggregate_zone_distribution(
    activities: list[StravaActivitySummary], profile: AthleteProfile
) -> list[ZoneTimeBreakdown]:
    """Estimated time-in-zone from summaries only (no per-activity stream requests).

    Each session's duration is spread 68% in the zone of its average HR, 22% one zone
    below (warm-up/cool-down), and 10% one zone above (surges), clamped at the edges.
    """
    buckets = [0.0] * len(ZONE_SPECS)
    last = len(ZONE_SPECS) - 1
    for activity in activities:
        if activity.average_heartrate is None or activity.moving_time <= 0:
            continue
        primary = classify_hr_zone(activity.average_heartrate, profile)
        duration = activity.moving_time
        buckets[primary] += duration * 0.68
        buckets[max(primary - 1, 0)] += duration * 0.22
        buckets[min(primary + 1, last)] += duration * 0.10
    return _zones_from_buckets(buckets, profile)


def polarized_ratios(zones: list[ZoneTimeBreakdown]) -> PolarizedRatios:
    shares = [z.percentage for z in zones] + [0.0] * (5 - len(zones))
    return PolarizedRatios(
        easy_pct=round(shares[0] + shares[1], 1),
        moderate_pct=round(shares[2], 1),
        hard_pct=round(shares[3] + shares[4], 1),
    )


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


def build_weekly_volume(
    activities: list[StravaActivitySummary],
    weeks: int,
    profile: AthleteProfile,
    today: date | None = None,
) -> list[WeeklyVolumePoint]:
    """Monday-based weekly totals for the last ``weeks`` weeks (current week included)."""
    current_monday = monday_of(today or date.today())
    mondays = [current_monday - timedelta(weeks=w) for w in range(weeks - 1, -1, -1)]
    buckets: dict[date, dict] = {
        m: {
            "dist": 0.0,
            "time": 0,
            "elev": 0.0,
            "load": 0,
            "count": 0,
            "sports": defaultdict(float),
        }
        for m in mondays
    }
    for activity in activities:
        bucket = buckets.get(monday_of(local_day(activity)))
        if bucket is None:
            continue
        km = activity.distance / 1000
        bucket["dist"] += km
        bucket["time"] += activity.moving_time
        bucket["elev"] += activity.total_elevation_gain
        bucket["load"] += compute_activity_load(activity, profile)
        bucket["count"] += 1
        bucket["sports"][activity.sport_type] += km

    result: list[WeeklyVolumePoint] = []
    for monday in mondays:
        b = buckets[monday]
        prev = result[-1] if result else None
        ramp = (
            round((b["dist"] - prev.total_distance_km) / prev.total_distance_km * 100, 1)
            if prev and prev.total_distance_km > 5
            else None
        )
        result.append(
            WeeklyVolumePoint(
                week_start=monday.isoformat(),
                week_label=f"{monday:%b} {monday.day}",
                total_distance_km=round(b["dist"], 1),
                total_time_hours=round(b["time"] / 3600, 2),
                total_elevation_m=round(b["elev"]),
                total_load=round(b["load"]),
                activity_count=b["count"],
                by_sport_km={k: round(v, 1) for k, v in b["sports"].items()},
                ramp_rate_pct=ramp,
            )
        )
    return result


def build_sport_breakdown(
    activities: list[StravaActivitySummary], profile: AthleteProfile
) -> list[SportBreakdownItem]:
    by_sport: dict[str, list[float]] = defaultdict(lambda: [0, 0.0, 0, 0.0, 0])
    for activity in activities:
        entry = by_sport[activity.sport_type or activity.type]
        entry[0] += 1
        entry[1] += activity.distance / 1000
        entry[2] += activity.moving_time
        entry[3] += activity.total_elevation_gain
        entry[4] += compute_activity_load(activity, profile)
    grand_time = sum(e[2] for e in by_sport.values())
    items = [
        SportBreakdownItem(
            sport_type=sport,
            count=int(e[0]),
            distance_km=round(e[1], 1),
            moving_time_hours=round(e[2] / 3600, 1),
            elevation_m=round(e[3]),
            total_load=round(e[4]),
            share_pct=pct(e[2], grand_time),
        )
        for sport, e in by_sport.items()
    ]
    return sorted(items, key=lambda i: i.moving_time_hours, reverse=True)
