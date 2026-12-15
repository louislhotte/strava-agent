"""Training load (TRIMP), Performance Management Chart (CTL/ATL/TSB), and ACWR."""

from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, timedelta

from app.analytics.common import AthleteProfile, is_ride, is_run, local_day
from app.schemas import AcwrZone, DailyLoadPoint, FormStatus, StravaActivitySummary

CTL_TIME_CONSTANT = 42
ATL_TIME_CONSTANT = 7
# EWMA warm-up so the 42-day CTL has converged before the visible window starts.
MIN_SIMULATION_DAYS = 180
INITIAL_LOAD = 28.0
ACWR_CTL_FLOOR = 12.0


def compute_activity_load(activity: StravaActivitySummary, profile: AthleteProfile) -> int:
    """Banister exponential TRIMP, normalized so ~60 min at threshold ≈ 100 points.

    Without heart rate, falls back to duration × sport factor + an elevation bonus.
    """
    duration_min = activity.moving_time / 60
    if duration_min <= 0:
        return 0

    if activity.average_heartrate and activity.average_heartrate > 0:
        hr_span = max(40, profile.max_hr - profile.resting_hr)
        hrr = (activity.average_heartrate - profile.resting_hr) / hr_span
        hrr = min(1.05, max(0.15, hrr))
        trimp = duration_min * hrr * 0.64 * math.exp(1.92 * hrr)
        return round(trimp * 0.72)

    elevation_bonus = (activity.total_elevation_gain / 100) * 4.5
    sport_factor = 1.15 if is_run(activity) else 0.9 if is_ride(activity) else 0.85
    return round(duration_min * sport_factor + elevation_bonus)


def classify_acwr_zone(acwr: float) -> AcwrZone:
    if acwr < 0.8:
        return "undertraining"
    if acwr <= 1.3:
        return "sweet_spot"
    if acwr <= 1.5:
        return "caution"
    return "high_risk"


def classify_form_status(tsb: float) -> FormStatus:
    if tsb >= 5:
        return "fresh"
    if tsb >= -10:
        return "optimal"
    if tsb >= -25:
        return "productive_fatigue"
    return "overreaching"


def build_daily_load_series(
    activities: list[StravaActivitySummary],
    window_days: int,
    profile: AthleteProfile,
    today: date | None = None,
) -> list[DailyLoadPoint]:
    """Daily load with CTL (42d EWMA), ATL (7d EWMA), TSB = CTL − ATL, ACWR = ATL / CTL."""
    today = today or date.today()
    by_day: dict[date, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])
    for activity in activities:
        bucket = by_day[local_day(activity)]
        bucket[0] += compute_activity_load(activity, profile)
        bucket[1] += activity.distance / 1000
        bucket[2] += activity.moving_time / 60
        bucket[3] += 1

    total_days = max(MIN_SIMULATION_DAYS, window_days)
    ctl = atl = INITIAL_LOAD
    series: list[DailyLoadPoint] = []
    for offset in range(total_days - 1, -1, -1):
        day = today - timedelta(days=offset)
        load, dist_km, moving_min, count = by_day.get(day, (0.0, 0.0, 0.0, 0))
        ctl += (load - ctl) / CTL_TIME_CONSTANT
        atl += (load - atl) / ATL_TIME_CONSTANT
        series.append(
            DailyLoadPoint(
                date=day.isoformat(),
                load=round(load),
                ctl=round(ctl, 1),
                atl=round(atl, 1),
                tsb=round(ctl - atl, 1),
                acwr=round(atl / max(ctl, ACWR_CTL_FLOOR), 2),
                distance_km=round(dist_km, 2),
                moving_time_min=round(moving_min),
                activities_count=int(count),
            )
        )
    return series[-window_days:]
