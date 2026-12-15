"""Turn raw Strava API v3 JSON into the normalized models used by analytics and the API.

Raw payloads come from either the live Strava API or the Demo transport; both use the
exact Strava v3 resource schemas, so this module is the single normalization path.
"""

from __future__ import annotations

import math
from typing import Any

from app.schemas import (
    ActivityMap,
    ActivitySplit,
    ActivityStreamPoint,
    StravaActivitySummary,
    StravaAthlete,
    StravaAthleteStats,
    StravaTotals,
)

STREAM_KEYS = (
    "time",
    "distance",
    "latlng",
    "altitude",
    "heartrate",
    "velocity_smooth",
    "grade_smooth",
    "cadence",
    "watts",
)
MAX_STREAM_POINTS = 300


def _opt_float(value: Any) -> float | None:
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if math.isfinite(number) else None


def normalize_athlete(raw: dict[str, Any]) -> StravaAthlete:
    return StravaAthlete(
        id=int(raw["id"]),
        username=raw.get("username") or "athlete",
        firstname=raw.get("firstname") or "Strava",
        lastname=raw.get("lastname") or "Athlete",
        city=raw.get("city") or "Unknown",
        country=raw.get("country") or "Unknown",
        profile_medium=raw.get("profile_medium") or None,
        weight=_opt_float(raw.get("weight")),
        ftp=raw.get("ftp"),
    )


def normalize_stats(raw: dict[str, Any]) -> StravaAthleteStats:
    fields = StravaAthleteStats.model_fields.keys()
    return StravaAthleteStats(
        **{key: StravaTotals.model_validate(raw.get(key) or {}) for key in fields}
    )


def normalize_activity(raw: dict[str, Any]) -> StravaActivitySummary:
    activity_id = int(raw["id"])
    raw_map = raw.get("map") or {}
    has_hr = raw.get("has_heartrate", raw.get("average_heartrate") is not None)
    return StravaActivitySummary(
        id=activity_id,
        name=raw.get("name") or "Untitled activity",
        sport_type=raw.get("sport_type") or raw.get("type") or "Workout",
        type=raw.get("type") or raw.get("sport_type") or "Workout",
        start_date=raw["start_date"],
        start_date_local=raw.get("start_date_local") or raw["start_date"],
        distance=float(raw.get("distance") or 0),
        moving_time=int(raw.get("moving_time") or 0),
        elapsed_time=int(raw.get("elapsed_time") or 0),
        total_elevation_gain=float(raw.get("total_elevation_gain") or 0),
        average_speed=float(raw.get("average_speed") or 0),
        max_speed=float(raw.get("max_speed") or 0),
        average_heartrate=_opt_float(raw.get("average_heartrate")) if has_hr else None,
        max_heartrate=_opt_float(raw.get("max_heartrate")) if has_hr else None,
        average_cadence=_opt_float(raw.get("average_cadence")),
        average_watts=_opt_float(raw.get("average_watts")),
        suffer_score=_opt_float(raw.get("suffer_score")),
        calories=_opt_float(raw.get("calories")),
        kudos_count=int(raw.get("kudos_count") or 0),
        achievement_count=int(raw.get("achievement_count") or 0),
        workout_type=raw.get("workout_type"),
        map=ActivityMap(
            id=str(raw_map.get("id") or f"a{activity_id}"),
            summary_polyline=raw_map.get("summary_polyline") or None,
        ),
    )


def normalize_splits(raw_splits: list[dict[str, Any]] | None) -> list[ActivitySplit]:
    splits: list[ActivitySplit] = []
    for raw in raw_splits or []:
        splits.append(
            ActivitySplit(
                split=int(raw.get("split") or len(splits) + 1),
                distance=float(raw.get("distance") or 0),
                elapsed_time=int(raw.get("elapsed_time") or 0),
                moving_time=int(raw.get("moving_time") or 0),
                elevation_difference=float(raw.get("elevation_difference") or 0),
                average_speed=float(raw.get("average_speed") or 0),
                average_heartrate=_opt_float(raw.get("average_heartrate")),
                pace_zone=int(raw.get("pace_zone") or 0),
            )
        )
    return splits


def streams_by_type(raw: dict[str, Any] | list[dict[str, Any]]) -> dict[str, list[Any]]:
    """Accept both ``key_by_type=true`` (dict) and default (list) stream responses."""
    if isinstance(raw, dict):
        return {k: (v or {}).get("data") or [] for k, v in raw.items() if isinstance(v, dict)}
    return {item["type"]: item.get("data") or [] for item in raw if "type" in item}


def normalize_streams(
    raw: dict[str, Any] | list[dict[str, Any]], max_points: int = MAX_STREAM_POINTS
) -> list[ActivityStreamPoint]:
    """Downsample Strava streams evenly to at most ``max_points`` chart-ready points."""
    data = streams_by_type(raw)
    time_arr = data.get("time") or []
    dist_arr = data.get("distance") or []
    alt_arr = data.get("altitude") or []
    hr_arr = data.get("heartrate") or []
    vel_arr = data.get("velocity_smooth") or []
    grade_arr = data.get("grade_smooth") or []
    cadence_arr = data.get("cadence") or []
    watts_arr = data.get("watts") or []
    latlng_arr = data.get("latlng") or []

    total = min(len(time_arr), len(dist_arr))
    if total == 0:
        return []

    step = max(1, math.ceil(total / max_points))
    indices = list(range(0, total, step))
    if indices[-1] != total - 1:
        indices.append(total - 1)

    def at(arr: list[Any], i: int) -> Any:
        return arr[i] if i < len(arr) else None

    points: list[ActivityStreamPoint] = []
    for i in indices:
        velocity = float(at(vel_arr, i) or 0.0)
        heartrate = at(hr_arr, i)
        cadence = at(cadence_arr, i)
        watts = at(watts_arr, i)
        latlng = at(latlng_arr, i)
        points.append(
            ActivityStreamPoint(
                distance_km=round(float(dist_arr[i]) / 1000, 3),
                time_sec=int(time_arr[i]),
                altitude_m=round(float(at(alt_arr, i) or 0.0), 1),
                heartrate=round(heartrate) if heartrate is not None else None,
                velocity_mps=round(velocity, 2),
                pace_sec_per_km=round(1000 / velocity) if velocity > 0.4 else None,
                grade_percent=round(float(at(grade_arr, i) or 0.0), 1),
                cadence=round(cadence) if cadence is not None else None,
                watts=round(watts) if watts is not None else None,
                latlng=(round(latlng[0], 6), round(latlng[1], 6))
                if isinstance(latlng, list | tuple) and len(latlng) == 2
                else None,
            )
        )
    return points
