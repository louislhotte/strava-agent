"""Aerobic efficiency (EF), Pa:Hr decoupling, consistency heatmap, and best efforts."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

from app.analytics.common import AthleteProfile, is_ride, is_run, local_day
from app.analytics.training_load import compute_activity_load
from app.schemas import (
    ActivityStreamPoint,
    BestEffort,
    EfficiencyPoint,
    HeatmapDay,
    StravaActivitySummary,
)

EF_MIN_DURATION_SEC = 1500
EF_MIN_AVG_HR = 115
EF_ROLLING_WINDOW = 5
EF_MIN_POINTS_FOR_DELTA = 6
# Road/treadmill runs only: trail gradients and terrain depress speed per heartbeat,
# so mixing them in would read as fitness swings.
EF_TREND_SPORTS = frozenset({"Run", "VirtualRun"})


def activity_efficiency_factor(activity: StravaActivitySummary) -> float | None:
    """EF = speed (m/min) / average HR. Higher means more speed per heartbeat."""
    hr = activity.average_heartrate
    if hr is None or hr <= 90 or activity.average_speed <= 0.5:
        return None
    return round(activity.average_speed * 60 / hr, 3)


def aerobic_decoupling(streams: list[ActivityStreamPoint]) -> float | None:
    """Friel Pa:Hr drift between first and second half. ≤ 5% indicates aerobic durability."""
    valid = [
        p for p in streams if p.heartrate is not None and p.heartrate > 90 and p.velocity_mps > 0.5
    ]
    if len(valid) < 16:
        return None

    def mean_ef(points: list[ActivityStreamPoint]) -> float:
        speed = sum(p.velocity_mps * 60 for p in points) / len(points)
        hr = sum(p.heartrate or 0 for p in points) / len(points)
        return speed / hr

    mid = len(valid) // 2
    first, second = mean_ef(valid[:mid]), mean_ef(valid[mid:])
    if first <= 0:
        return None
    return round((first - second) / first * 100, 1)


@dataclass(frozen=True)
class EfficiencyTrend:
    points: list[EfficiencyPoint]
    delta_pct: float | None


def build_efficiency_trend(activities: list[StravaActivitySummary]) -> EfficiencyTrend:
    """EF over steady road runs (≥ 25 min, avg HR ≥ 115) with a 5-session rolling mean.

    ``delta_pct`` compares the mean EF of the second half of sessions to the first half.
    """
    eligible = sorted(
        (
            a
            for a in activities
            if a.sport_type in EF_TREND_SPORTS
            and a.moving_time >= EF_MIN_DURATION_SEC
            and a.average_heartrate is not None
            and a.average_heartrate >= EF_MIN_AVG_HR
            and a.average_speed > 1.5
        ),
        key=lambda a: a.start_date,
    )

    points: list[EfficiencyPoint] = []
    for activity in eligible:
        ef = activity_efficiency_factor(activity)
        if ef is None or activity.average_heartrate is None:
            continue
        window = [p.efficiency_factor for p in points[-(EF_ROLLING_WINDOW - 1) :]] + [ef]
        points.append(
            EfficiencyPoint(
                date=local_day(activity).isoformat(),
                activity_id=activity.id,
                activity_name=activity.name,
                sport_type=activity.sport_type,
                efficiency_factor=ef,
                rolling_ef=round(sum(window) / len(window), 3),
                avg_hr=round(activity.average_heartrate),
                avg_pace_sec_km=round(1000 / activity.average_speed),
                distance_km=round(activity.distance / 1000, 1),
            )
        )

    delta: float | None = None
    if len(points) >= EF_MIN_POINTS_FOR_DELTA:
        split = len(points) // 2
        early = sum(p.efficiency_factor for p in points[:split]) / split
        recent = sum(p.efficiency_factor for p in points[split:]) / (len(points) - split)
        if early > 0:
            delta = round((recent - early) / early * 100, 1)
    return EfficiencyTrend(points, delta)


@dataclass(frozen=True)
class ConsistencySummary:
    heatmap: list[HeatmapDay]
    longest_streak_days: int
    active_days_last_90d: int
    current_streak_weeks: int


def _intensity_level(load: int) -> int:
    if load <= 0:
        return 0
    if load < 45:
        return 1
    if load < 85:
        return 2
    if load < 130:
        return 3
    return 4


def build_consistency(
    activities: list[StravaActivitySummary],
    days: int,
    profile: AthleteProfile,
    today: date | None = None,
) -> ConsistencySummary:
    """Calendar heatmap, longest daily streak, active days, and the ≥2 sessions/week streak."""
    today = today or date.today()
    by_day: dict[date, dict] = defaultdict(
        lambda: {"count": 0, "dist": 0.0, "time": 0.0, "load": 0, "sports": []}
    )
    for activity in activities:
        entry = by_day[local_day(activity)]
        entry["count"] += 1
        entry["dist"] += activity.distance / 1000
        entry["time"] += activity.moving_time / 60
        entry["load"] += compute_activity_load(activity, profile)
        if activity.sport_type not in entry["sports"]:
            entry["sports"].append(activity.sport_type)

    heatmap: list[HeatmapDay] = []
    run = longest = active_90 = 0
    for offset in range(days - 1, -1, -1):
        day = today - timedelta(days=offset)
        entry = by_day.get(day)
        count = entry["count"] if entry else 0
        if count:
            run += 1
            longest = max(longest, run)
            if offset < 90:
                active_90 += 1
        else:
            run = 0
        load = round(entry["load"]) if entry else 0
        heatmap.append(
            HeatmapDay(
                date=day.isoformat(),
                count=count,
                distance_km=round(entry["dist"], 1) if entry else 0.0,
                moving_time_min=round(entry["time"]) if entry else 0,
                load=load,
                intensity_level=_intensity_level(load),  # type: ignore[arg-type]
                sports=list(entry["sports"]) if entry else [],
            )
        )

    # Consecutive trailing 7-day blocks with at least two sessions.
    streak_weeks = 0
    for week in range(min(26, len(heatmap) // 7)):
        block = heatmap[len(heatmap) - (week + 1) * 7 : len(heatmap) - week * 7]
        if sum(d.count for d in block) >= 2:
            streak_weeks += 1
        else:
            break

    return ConsistencySummary(heatmap, longest, active_90, streak_weeks)


@dataclass(frozen=True)
class _Benchmark:
    label: str
    min_distance_m: float
    target_distance_m: float
    sport: str


BENCHMARKS: tuple[_Benchmark, ...] = (
    _Benchmark("Fastest 5K Effort", 5000, 5000, "run"),
    _Benchmark("Fastest 10K Effort", 10000, 10000, "run"),
    _Benchmark("Fastest 15K+ Run", 15000, 15000, "run"),
    _Benchmark("Fastest Half Marathon", 21000, 21097.5, "run"),
    _Benchmark("Fastest 40K+ Ride", 40000, 40000, "ride"),
)


def compute_best_efforts(activities: list[StravaActivitySummary]) -> list[BestEffort]:
    """Fastest whole-activity average speed among sessions at least as long as each benchmark.

    This is a conservative estimate (the true best segment inside a longer run is faster);
    the label says "Effort" accordingly.
    """
    pools = {
        "run": [a for a in activities if is_run(a) and a.average_speed > 1.5],
        "ride": [a for a in activities if is_ride(a) and a.distance >= 20000],
    }
    efforts: list[BestEffort] = []
    for bench in BENCHMARKS:
        candidates = [a for a in pools[bench.sport] if a.distance >= bench.min_distance_m]
        if not candidates:
            continue
        best = max(candidates, key=lambda a: a.average_speed)
        efforts.append(
            BestEffort(
                label=bench.label,
                distance_m=bench.target_distance_m,
                time_sec=round(bench.target_distance_m / best.average_speed),
                pace_sec_per_km=round(1000 / best.average_speed),
                activity_id=best.id,
                activity_name=best.name,
                date=local_day(best).isoformat(),
                sport_type=best.sport_type,
            )
        )
    return efforts
