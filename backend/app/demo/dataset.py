"""Deterministic demo dataset that speaks the exact Strava API v3 JSON schemas.

Every payload produced here is shaped like the real resource Strava returns:
``DetailedAthlete``, ``ActivityStats``, ``SummaryActivity`` (resource_state 2),
``DetailedActivity`` (resource_state 3, with ``splits_metric``) and ``StreamSet``
(``key_by_type``). The demo transport serves them through ``httpx`` so the live client,
normalizers, and analytics run unchanged against demo data.

Determinism: the workout on a given calendar date is seeded by that date, and detail
streams are seeded by the activity id, so the same day always yields the same data.
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from itertools import pairwise
from typing import Any, Literal
from zoneinfo import ZoneInfo

from app.polyline import encode_polyline

PARIS = ZoneInfo("Europe/Paris")
DEMO_ATHLETE_ID = 96586510
HISTORY_DAYS = 400
SEED = "strava-pulse-demo-v1"
ATHLETE_MAX_HR = 194
THRESHOLD_SPEED_MPS = 1000 / 255

Intensity = Literal["easy", "tempo", "intervals", "long", "recovery"]


# --------------------------------------------------------------------------- routes & gear


@dataclass(frozen=True)
class Route:
    key: str
    waypoints: tuple[tuple[float, float], ...]
    base_altitude_m: float
    smoothed: tuple[tuple[float, float], ...] = field(default=(), compare=False)
    cumulative_m: tuple[float, ...] = field(default=(), compare=False)

    @property
    def length_m(self) -> float:
        return self.cumulative_m[-1]


def _haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    )
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def _chaikin_closed(
    points: tuple[tuple[float, float], ...], iterations: int = 3
) -> list[tuple[float, float]]:
    """Round the corners of a closed waypoint loop so it reads like a GPS track."""
    loop = list(points[:-1]) if points[0] == points[-1] else list(points)
    for _ in range(iterations):
        refined: list[tuple[float, float]] = []
        for i, p in enumerate(loop):
            q = loop[(i + 1) % len(loop)]
            refined.append((0.75 * p[0] + 0.25 * q[0], 0.75 * p[1] + 0.25 * q[1]))
            refined.append((0.25 * p[0] + 0.75 * q[0], 0.25 * p[1] + 0.75 * q[1]))
        loop = refined
    loop.append(loop[0])
    return loop


def _build_route(
    key: str, waypoints: tuple[tuple[float, float], ...], base_altitude_m: float
) -> Route:
    smoothed = _chaikin_closed(waypoints)
    cumulative = [0.0]
    for a, b in pairwise(smoothed):
        cumulative.append(cumulative[-1] + _haversine_m(a, b))
    return Route(key, waypoints, base_altitude_m, tuple(smoothed), tuple(cumulative))


ROUTES: dict[str, Route] = {
    r.key: r
    for r in (
        _build_route(
            "seine_loop",
            (
                (48.8566, 2.3522),
                (48.8589, 2.3412),
                (48.8615, 2.3264),
                (48.8641, 2.3095),
                (48.8628, 2.2932),
                (48.8561, 2.2945),
                (48.8529, 2.3121),
                (48.8511, 2.3318),
                (48.8535, 2.3471),
                (48.8566, 2.3522),
            ),
            33.0,
        ),
        _build_route(
            "bois_boulogne",
            (
                (48.8634, 2.2642),
                (48.8712, 2.2564),
                (48.8748, 2.2412),
                (48.8682, 2.2311),
                (48.8564, 2.2345),
                (48.8501, 2.2492),
                (48.8548, 2.2618),
                (48.8634, 2.2642),
            ),
            38.0,
        ),
        _build_route(
            "buttes_chaumont",
            (
                (48.8809, 2.3828),
                (48.8842, 2.3885),
                (48.8819, 2.3951),
                (48.8768, 2.3912),
                (48.8752, 2.3821),
                (48.8781, 2.3765),
                (48.8825, 2.3788),
                (48.8809, 2.3828),
            ),
            72.0,
        ),
        _build_route(
            "chevreuse_ride",
            (
                (48.7891, 2.1312),
                (48.7582, 2.0941),
                (48.7124, 2.0412),
                (48.6851, 2.0085),
                (48.6725, 1.9642),
                (48.6982, 1.9481),
                (48.7321, 1.9812),
                (48.7655, 2.0485),
                (48.7842, 2.0982),
                (48.7891, 2.1312),
            ),
            118.0,
        ),
        _build_route(
            "meudon_trail",
            (
                (48.8021, 2.2141),
                (48.7955, 2.2012),
                (48.7894, 2.1895),
                (48.7842, 2.1988),
                (48.7885, 2.2155),
                (48.7962, 2.2261),
                (48.8041, 2.2225),
                (48.8021, 2.2141),
            ),
            134.0,
        ),
    )
}

GEAR: dict[str, dict[str, Any]] = {
    "g16204871": {"name": "ASICS Superblast 2", "primary": True},
    "g16204872": {"name": "Nike Vaporfly 3", "primary": False},
    "g16204873": {"name": "New Balance 1080v14", "primary": False},
    "g16204874": {"name": "Salomon S/Lab Genesis", "primary": False},
    "b12750911": {"name": "Canyon Ultimate CF SL 8", "primary": True},
}


@dataclass(frozen=True)
class WorkoutTemplate:
    key: str
    name: str
    sport_type: Literal["Run", "TrailRun", "Ride", "Swim"]
    route_key: str | None
    base_distance_km: float
    base_speed_mps: float
    base_hr: int
    elevation_per_km: float
    intensity: Intensity
    gear_id: str | None
    description: str


TEMPLATES: dict[str, WorkoutTemplate] = {
    t.key: t
    for t in (
        WorkoutTemplate(
            "easy_run",
            "Morning Easy Aerobic Run — Seine Quays",
            "Run",
            "seine_loop",
            10.2,
            3.35,
            143,
            6,
            "easy",
            "g16204871",
            "Relaxed Z2 aerobic miles along the Seine. Kept cadence smooth and nose-breathing "
            "on the flats.",
        ),
        WorkoutTemplate(
            "threshold",
            "Threshold Cruise Intervals (4 x 2km)",
            "Run",
            "bois_boulogne",
            13.4,
            3.6,  # whole-session average; threshold blocks run ~4:00/km
            163,
            8,
            "tempo",
            "g16204872",
            "2km warmup, 4x2km at lactate threshold (~4:05/km) with 90s jog recoveries, "
            "2km cooldown.",
        ),
        WorkoutTemplate(
            "vo2",
            "Track VO2max Repeats (6 x 1000m)",
            "Run",
            "buttes_chaumont",
            11.2,
            3.45,  # whole-session average incl. warm-up and jog recoveries; reps ~3:50/km
            160,
            12,
            "intervals",
            "g16204872",
            "Sharp 1k repeats targeting the VO2max ceiling. Solid leg turnover on reps 4-6.",
        ),
        WorkoutTemplate(
            "long_run",
            "Sunday Long Aerobic Progression",
            "Run",
            "bois_boulogne",
            21.6,
            3.55,
            152,
            9,
            "long",
            "g16204871",
            "Steady endurance long run with the final 5km closing down near marathon pace.",
        ),
        WorkoutTemplate(
            "recovery",
            "Recovery Shakeout Jog",
            "Run",
            "seine_loop",
            6.8,
            3.12,
            134,
            5,
            "recovery",
            "g16204873",
            "Easy recovery flush keeping heart rate firmly in Zone 1–2.",
        ),
        WorkoutTemplate(
            "trail",
            "Forêt de Meudon Rolling Trail",
            "TrailRun",
            "meudon_trail",
            15.8,
            3.05,
            156,
            27,
            "long",
            "g16204874",
            "Singletrack hills and technical climbs through Meudon forest.",
        ),
        WorkoutTemplate(
            "endurance_ride",
            "Vallée de Chevreuse Endurance Ride",
            "Ride",
            "chevreuse_ride",
            68.5,
            8.35,
            146,
            11,
            "easy",
            "b12750911",
            "Aerobic base miles through the Chevreuse rolling hills. Steady 215W average.",
        ),
        WorkoutTemplate(
            "sweet_spot",
            "Sweet-Spot Tempo Loop — Longchamp",
            "Ride",
            "bois_boulogne",
            44.0,
            9.25,
            162,
            6,
            "tempo",
            "b12750911",
            "3x15min sweet-spot blocks on the Longchamp ring at 88-92% FTP.",
        ),
        WorkoutTemplate(
            "swim",
            "Pool Aerobic Technique & Pull Sets",
            "Swim",
            None,
            2.2,
            0.92,
            136,
            0,
            "recovery",
            None,
            "400m warmup, 8x200m aerobic freestyle on 3:45, 200m easy cooldown.",
        ),
    )
}


def _pick_template(weekday: int, rng: random.Random) -> WorkoutTemplate | None:
    """Weekly microcycle. ``weekday``: Monday=0 … Sunday=6."""
    roll = rng.random()
    match weekday:
        case 0:
            return TEMPLATES["swim"] if roll < 0.35 else None
        case 1:
            return TEMPLATES["threshold"] if roll < 0.55 else TEMPLATES["vo2"]
        case 2:
            return TEMPLATES["easy_run"] if roll < 0.85 else TEMPLATES["recovery"]
        case 3:
            return TEMPLATES["sweet_spot"] if roll < 0.45 else TEMPLATES["easy_run"]
        case 4:
            return TEMPLATES["recovery"] if roll < 0.55 else None
        case 5:
            return TEMPLATES["endurance_ride"] if roll < 0.58 else TEMPLATES["trail"]
        case _:
            return TEMPLATES["long_run"]


# --------------------------------------------------------------------------- dataset


@dataclass
class DemoDataset:
    generated_for: date
    athlete: dict[str, Any]
    activities: list[dict[str, Any]]  # SummaryActivity, newest first
    stats: dict[str, Any]
    template_by_id: dict[int, str]
    _details: dict[int, tuple[dict[str, Any], dict[str, Any]]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        self._by_id = {a["id"]: a for a in self.activities}

    def summary(self, activity_id: int) -> dict[str, Any] | None:
        return self._by_id.get(activity_id)

    def detail_and_streams(self, activity_id: int) -> tuple[dict[str, Any], dict[str, Any]] | None:
        summary = self._by_id.get(activity_id)
        if summary is None:
            return None
        if activity_id not in self._details:
            template = TEMPLATES[self.template_by_id[activity_id]]
            self._details[activity_id] = build_detail_and_streams(summary, template)
        return self._details[activity_id]


def _iso_z(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


def build_demo_dataset(now: datetime | None = None) -> DemoDataset:
    now = (now or datetime.now(PARIS)).astimezone(PARIS)
    today = now.date()
    activities: list[dict[str, Any]] = []
    template_by_id: dict[int, str] = {}

    for days_ago in range(HISTORY_DAYS, -1, -1):
        day = today - timedelta(days=days_ago)
        rng = random.Random(f"{SEED}:{day.isoformat()}")
        template = _pick_template(day.weekday(), rng)
        if template is None:
            continue
        if days_ago > 7 and rng.random() < 0.11:
            continue  # realistic missed sessions

        start_local = datetime.combine(
            day, time(8 if day.weekday() >= 5 else 7, int(rng.random() * 45)), PARIS
        )
        summary = _build_summary(template, day, days_ago, start_local, rng)
        if start_local + timedelta(seconds=summary["elapsed_time"]) > now:
            continue  # today's session has not finished yet
        activities.append(summary)
        template_by_id[summary["id"]] = template.key

    activities.sort(key=lambda a: a["start_date"], reverse=True)
    return DemoDataset(
        generated_for=today,
        athlete=_build_athlete(now),
        activities=activities,
        stats=_build_stats(activities, now),
        template_by_id=template_by_id,
    )


def _build_summary(
    template: WorkoutTemplate,
    day: date,
    days_ago: int,
    start_local: datetime,
    rng: random.Random,
) -> dict[str, Any]:
    progress = (HISTORY_DAYS - days_ago) / HISTORY_DAYS
    is_deload = (day.toordinal() // 7) % 4 == 3 and days_ago > 14
    recent_boost = 1.14 if days_ago <= 12 else 1.0
    volume_scale = (0.72 if is_deload else 0.9 + progress * 0.22) * recent_boost
    speed_gain = 1 + progress * 0.055
    hr_drop = round(progress * 4)

    distance_km = template.base_distance_km * volume_scale * (0.92 + rng.random() * 0.16)
    distance_m = round(distance_km * 1000, 1)
    avg_speed = round(template.base_speed_mps * speed_gain * (0.97 + rng.random() * 0.06), 3)
    moving_time = max(600, round(distance_m / avg_speed))
    elapsed_time = round(moving_time * (1.02 + rng.random() * 0.05))
    elevation = round(distance_km * template.elevation_per_km * (0.85 + rng.random() * 0.3), 1)
    avg_hr = round(min(186, max(122, template.base_hr - hr_drop + (rng.random() * 6 - 3))), 1)
    max_hr = float(
        min(ATHLETE_MAX_HR, round(avg_hr) + (18 if template.intensity == "intervals" else 11))
    )

    is_run = template.sport_type in ("Run", "TrailRun")
    is_ride = template.sport_type == "Ride"
    avg_cadence = (
        round(84 + rng.random() * 5, 1)
        if is_run
        else round(86 + rng.random() * 6, 1)
        if is_ride
        else None
    )
    avg_watts = (
        round(
            195 + (35 if template.intensity == "tempo" else 0) + progress * 16 + rng.random() * 14,
            1,
        )
        if is_ride
        else None
    )
    intensity_factor = {"intervals": 1.55, "tempo": 1.35, "long": 1.05}.get(
        template.intensity, 0.75
    )
    suffer_score = round((moving_time / 60) * intensity_factor * (avg_hr / 150))
    is_quality = template.intensity in ("tempo", "intervals")
    activity_id = 13_000_000_000 + day.toordinal() * 10 + 1

    route = ROUTES.get(template.route_key) if template.route_key else None
    start_utc = start_local.astimezone(UTC)
    offset = start_local.utcoffset() or timedelta(0)
    offset_h = int(offset.total_seconds() // 3600)
    start_latlng = list(route.smoothed[0]) if route else []

    summary: dict[str, Any] = {
        "resource_state": 2,
        "athlete": {"id": DEMO_ATHLETE_ID, "resource_state": 1},
        "name": template.name,
        "distance": distance_m,
        "moving_time": moving_time,
        "elapsed_time": elapsed_time,
        "total_elevation_gain": elevation,
        "type": "Run" if template.sport_type == "TrailRun" else template.sport_type,
        "sport_type": template.sport_type,
        "workout_type": (3 if is_quality else 2 if template.intensity == "long" else 0)
        if is_run
        else (12 if is_ride and is_quality else 10 if is_ride else None),
        "id": activity_id,
        "start_date": _iso_z(start_utc),
        "start_date_local": _iso_z(start_local.replace(tzinfo=None)),
        "timezone": f"(GMT+{offset_h:02d}:00) Europe/Paris",
        "utc_offset": offset.total_seconds(),
        "location_city": None,
        "location_state": None,
        "location_country": "France",
        "achievement_count": int(1 + rng.random() * 4) if is_quality else int(rng.random() * 2),
        "kudos_count": int(4 + rng.random() * 19),
        "comment_count": int(rng.random() * 3),
        "athlete_count": 1,
        "photo_count": 0,
        "map": {
            "id": f"a{activity_id}",
            "summary_polyline": encode_polyline((*route.smoothed[::2], route.smoothed[-1]))
            if route
            else "",
            "resource_state": 2,
        },
        "trainer": False,
        "commute": False,
        "manual": False,
        "private": False,
        "visibility": "everyone",
        "flagged": False,
        "gear_id": template.gear_id,
        "start_latlng": start_latlng,
        "end_latlng": start_latlng,
        "average_speed": avg_speed,
        "max_speed": round(avg_speed * (1.38 if template.intensity == "intervals" else 1.18), 3),
        "has_heartrate": True,
        "average_heartrate": avg_hr,
        "max_heartrate": max_hr,
        "heartrate_opt_out": False,
        "display_hide_heartrate_option": True,
        "elev_high": round((route.base_altitude_m if route else 0) + elevation * 0.18, 1),
        "elev_low": round((route.base_altitude_m if route else 0) - elevation * 0.06, 1),
        "upload_id": 14_000_000_000 + day.toordinal(),
        "upload_id_str": str(14_000_000_000 + day.toordinal()),
        "external_id": f"garmin_ping_{300_000_000_000 + day.toordinal()}",
        "from_accepted_tag": False,
        "pr_count": int(rng.random() * 2) if is_quality else 0,
        "total_photo_count": 0,
        "has_kudoed": False,
        "suffer_score": float(suffer_score),
    }
    if avg_cadence is not None:
        summary["average_cadence"] = avg_cadence
    if avg_watts is not None:
        summary["average_watts"] = avg_watts
        summary["kilojoules"] = round(avg_watts * moving_time / 1000, 1)
        summary["device_watts"] = True
    return summary


def _build_athlete(now: datetime) -> dict[str, Any]:
    return {
        "id": DEMO_ATHLETE_ID,
        "username": "louislhotte",
        "resource_state": 3,
        "firstname": "Louis",
        "lastname": "Lhotte",
        "bio": "Paris-based runner & cyclist. Data-driven, zero-AI training telemetry.",
        "city": "Paris",
        "state": "Île-de-France",
        "country": "France",
        "sex": None,
        "premium": True,
        "summit": True,
        "created_at": "2019-03-12T18:42:07Z",
        "updated_at": _iso_z(now.astimezone(UTC)),
        "badge_type_id": 1,
        "weight": 71.5,
        "profile_medium": "avatar/athlete/medium.png",
        "profile": "avatar/athlete/large.png",
        "friend": None,
        "follower": None,
        "follower_count": 148,
        "friend_count": 163,
        "mutual_friend_count": 0,
        "athlete_type": 1,
        "date_preference": "%m/%d/%Y",
        "measurement_preference": "meters",
        "clubs": [],
        "ftp": 265,
        "bikes": [
            {"id": gid, "primary": g["primary"], "name": g["name"], "resource_state": 2}
            for gid, g in GEAR.items()
            if gid.startswith("b")
        ],
        "shoes": [
            {"id": gid, "primary": g["primary"], "name": g["name"], "resource_state": 2}
            for gid, g in GEAR.items()
            if gid.startswith("g")
        ],
    }


def _totals(items: list[dict[str, Any]], with_achievements: bool = False) -> dict[str, Any]:
    totals: dict[str, Any] = {
        "count": len(items),
        "distance": round(sum(a["distance"] for a in items), 1),
        "moving_time": sum(a["moving_time"] for a in items),
        "elapsed_time": sum(a["elapsed_time"] for a in items),
        "elevation_gain": round(sum(a["total_elevation_gain"] for a in items), 1),
    }
    if with_achievements:
        totals["achievement_count"] = sum(a["achievement_count"] for a in items)
    return totals


# Lifetime totals logged before the generated window (Strava "all_*" spans all history).
_HISTORICAL_BASELINE = {
    "run": {
        "count": 612,
        "distance": 6_480_500.0,
        "moving_time": 2_051_300,
        "elapsed_time": 2_140_200,
        "elevation_gain": 41_250.0,
    },
    "ride": {
        "count": 188,
        "distance": 9_840_200.0,
        "moving_time": 1_268_400,
        "elapsed_time": 1_342_100,
        "elevation_gain": 96_410.0,
    },
    "swim": {
        "count": 74,
        "distance": 151_800.0,
        "moving_time": 172_900,
        "elapsed_time": 190_400,
        "elevation_gain": 0.0,
    },
}


def _build_stats(activities: list[dict[str, Any]], now: datetime) -> dict[str, Any]:
    four_weeks_ago = _iso_z((now - timedelta(days=28)).astimezone(UTC))
    year_start = _iso_z(datetime(now.year, 1, 1, tzinfo=PARIS).astimezone(UTC))
    groups = {
        "run": lambda a: a["sport_type"] in ("Run", "TrailRun"),
        "ride": lambda a: a["sport_type"] == "Ride",
        "swim": lambda a: a["sport_type"] == "Swim",
    }
    stats: dict[str, Any] = {}
    rides = [a for a in activities if groups["ride"](a)]
    stats["biggest_ride_distance"] = max((a["distance"] for a in rides), default=0.0)
    stats["biggest_climb_elevation_gain"] = max(
        (a["total_elevation_gain"] for a in rides), default=0.0
    )
    for name, predicate in groups.items():
        sport = [a for a in activities if predicate(a)]
        stats[f"recent_{name}_totals"] = _totals(
            [a for a in sport if a["start_date"] >= four_weeks_ago], with_achievements=True
        )
        stats[f"ytd_{name}_totals"] = _totals([a for a in sport if a["start_date"] >= year_start])
        lifetime = _totals(sport)
        for key, value in _HISTORICAL_BASELINE[name].items():
            lifetime[key] = round(lifetime[key] + value, 1)
        stats[f"all_{name}_totals"] = lifetime
    return stats


# --------------------------------------------------------------------------- detail & streams


def _intensity_profile(intensity: Intensity, frac: float) -> tuple[float, float]:
    """(relative speed, heart-rate offset in bpm) at a fraction of the session."""
    if intensity == "intervals":
        if frac < 0.18 or frac > 0.86:
            return 0.86, -14.0
        phase = ((frac - 0.18) / 0.68 * 6) % 1
        return (1.16, 12.0) if phase < 0.6 else (0.8, -6.0)
    if intensity == "tempo":
        if frac < 0.16 or frac > 0.88:
            return 0.88, -12.0
        phase = ((frac - 0.16) / 0.72 * 4) % 1
        return (1.08, 8.0) if phase < 0.82 else (0.85, -2.0)
    if intensity == "long":
        return 0.96 + 0.08 * frac, (frac - 0.5) * 10
    if intensity == "recovery":
        return 1.0, (frac - 0.5) * 4
    return 1.0, (frac - 0.5) * 6


class _AltitudeProfile:
    """Smooth periodic terrain: identical altitude at the start/end of each loop lap.

    Longer loops get more, shorter rollers (extra harmonics), so big climbing totals come
    from many hills instead of one implausibly tall one. The lowest point of the lap sits
    on ``base_m`` (the valley floor), so altitudes never go below it.
    """

    def __init__(
        self,
        rng: random.Random,
        base_m: float,
        total_gain_m: float,
        laps: int,
        lap_length_m: float = 0.0,
    ) -> None:
        lap_km = lap_length_m / 1000
        orders = [1, 2, 3, 5, 8] + [
            k for k, min_km in ((13, 15), (21, 30), (34, 45)) if lap_km >= min_km
        ]
        self._harmonics = [
            (k, rng.uniform(0.35, 1.0) / k, rng.uniform(0, 2 * math.pi)) for k in orders
        ]
        grid = [self._unit(i / 800) for i in range(801)]
        unit_gain = sum(max(0.0, b - a) for a, b in pairwise(grid))
        self._amplitude = total_gain_m / (laps * unit_gain) if unit_gain > 0 and laps else 0.0
        self._offset = base_m - self._amplitude * min(grid)
        self._laps = laps

    def _unit(self, s: float) -> float:
        return sum(w * math.sin(2 * math.pi * k * s + phi) for k, w, phi in self._harmonics)

    def at(self, fraction: float) -> float:
        lap_pos = (fraction * self._laps) % 1.0
        return self._offset + self._amplitude * self._unit(lap_pos)


def _interpolate_route(route: Route, fraction: float, laps: int) -> list[float]:
    target = ((fraction * laps) % 1.0) * route.length_m
    cum = route.cumulative_m
    lo, hi = 0, len(cum) - 1
    while lo < hi - 1:
        mid = (lo + hi) // 2
        if cum[mid] <= target:
            lo = mid
        else:
            hi = mid
    seg = cum[hi] - cum[lo] or 1.0
    t = (target - cum[lo]) / seg
    a, b = route.smoothed[lo], route.smoothed[hi]
    return [round(a[0] + (b[0] - a[0]) * t, 6), round(a[1] + (b[1] - a[1]) * t, 6)]


def _stream(data: list[Any], series_type: str = "distance") -> dict[str, Any]:
    return {
        "data": data,
        "series_type": series_type,
        "original_size": len(data),
        "resolution": "high",
    }


def build_detail_and_streams(
    summary: dict[str, Any], template: WorkoutTemplate
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Return (DetailedActivity, key_by_type StreamSet) calibrated to the summary."""
    rng = random.Random(f"{SEED}:detail:{summary['id']}")
    total_time = int(summary["moving_time"])
    total_dist = float(summary["distance"])
    avg_hr = float(summary["average_heartrate"])
    max_hr = float(summary["max_heartrate"])
    route = ROUTES.get(template.route_key) if template.route_key else None
    is_ride = template.sport_type == "Ride"
    is_run = template.sport_type in ("Run", "TrailRun")

    dt = 5 if total_time <= 2 * 3600 else 10
    times = [*range(0, total_time, dt), total_time]
    n = len(times)
    fracs = [t / total_time for t in times]
    profile = [_intensity_profile(template.intensity, f) for f in fracs]

    noise, wander = [], 0.0
    for _ in range(n):
        wander = 0.85 * wander + 0.15 * rng.gauss(0, 1)
        noise.append(wander)

    laps = max(1, round(total_dist / route.length_m)) if route else 1
    terrain = _AltitudeProfile(
        rng,
        route.base_altitude_m if route else 0.0,
        float(summary["total_elevation_gain"]),
        laps,
        route.length_m if route else 0.0,
    )
    # Speed response to gradient: riders lose/gain far more speed on climbs/descents.
    grade_sensitivity, grade_floor, grade_cap = (
        (0.04, 0.55, 1.45) if is_ride else (0.02, 0.85, 1.12)
    )

    def grade_at(distance_m: float) -> float:
        """Gradient over a ±25 m window, like a GPS unit's smoothed grade."""
        lo, hi = max(0.0, distance_m - 25), min(total_dist, distance_m + 25)
        if hi - lo < 1:
            return 0.0
        return 100 * (terrain.at(hi / total_dist) - terrain.at(lo / total_dist)) / (hi - lo)

    def integrate(speeds: list[float]) -> list[float]:
        dist = [0.0]
        for i in range(1, n):
            dist.append(dist[-1] + speeds[i] * (times[i] - times[i - 1]))
        scale = total_dist / dist[-1] if dist[-1] > 0 else 1.0
        return [d * scale for d in dist]

    rel_speed = [max(0.3, p[0] * (1 + 0.02 * noise[i])) for i, p in enumerate(profile)]
    distances = integrate(rel_speed)
    if route and summary["total_elevation_gain"] > 0:
        rel_speed = [
            max(0.25, s * min(grade_cap, max(grade_floor, 1 - grade_sensitivity * grade_at(d))))
            for s, d in zip(rel_speed, distances, strict=True)
        ]
        distances = integrate(rel_speed)

    velocities = [0.0] * n
    for i in range(1, n):
        velocities[i] = (distances[i] - distances[i - 1]) / (times[i] - times[i - 1])
    velocities[0] = velocities[1] if n > 1 else 0.0

    altitudes = [terrain.at(d / total_dist) for d in distances] if route else []
    smooth_grades = [0.0] * n
    for i in range(n):
        lo, hi = max(0, i - 2), min(n - 1, i + 2)
        run = distances[hi] - distances[lo]
        if altitudes and run > 1:
            smooth_grades[i] = 100 * (altitudes[hi] - altitudes[lo]) / run

    # Heart rate: first-order lag toward an intensity/terrain/drift target.
    hr_raw: list[float] = []
    hr = avg_hr - 32
    for i in range(n):
        target = avg_hr + profile[i][1] + 0.9 * max(0.0, smooth_grades[i]) + 3 * fracs[i]
        step = 1 - math.exp(-(times[i] - times[i - 1]) / 28) if i else 0.0
        hr += (target - hr) * step + rng.gauss(0, 0.6)
        hr_raw.append(hr)
    shift = avg_hr - sum(hr_raw) / n
    heartrate = [int(min(max_hr, max(92.0, h + shift))) for h in hr_raw]

    streams: dict[str, Any] = {
        "time": _stream(times),
        "distance": _stream([round(d, 1) for d in distances]),
        "velocity_smooth": _stream([round(v, 3) for v in velocities]),
        "heartrate": _stream(heartrate),
        "moving": _stream([True] * n),
    }
    if route:
        streams["latlng"] = _stream(
            [_interpolate_route(route, d / total_dist, laps) for d in distances]
        )
        streams["altitude"] = _stream([round(a, 1) for a in altitudes])
        streams["grade_smooth"] = _stream([round(g, 1) for g in smooth_grades])
    avg_speed = float(summary["average_speed"]) or 1.0
    if summary.get("average_cadence") is not None:
        cad = float(summary["average_cadence"])
        streams["cadence"] = _stream(
            [
                int(max(0, cad + (v / avg_speed - 1) * (14 if is_run else 8) + rng.gauss(0, 1)))
                for v in velocities
            ]
        )
    if summary.get("average_watts") is not None:
        raw_watts = [
            max(0.0, (0.7 + 0.3 * (v / avg_speed) ** 2) + 0.06 * smooth_grades[i])
            for i, v in enumerate(velocities)
        ]
        w_scale = float(summary["average_watts"]) / (sum(raw_watts) / n)
        streams["watts"] = _stream([int(w * w_scale) for w in raw_watts])

    splits = _splits_metric(times, distances, altitudes, heartrate, is_run) if route else []
    polyline = encode_polyline(streams["latlng"]["data"]) if route else ""
    gear = GEAR.get(template.gear_id or "")

    detail = dict(summary)
    detail.update(
        {
            "resource_state": 3,
            "description": template.description,
            "calories": round((total_time / 60) * (10.5 if is_ride else 12.2), 1),
            "perceived_exertion": None,
            "prefer_perceived_exertion": False,
            "device_name": "Garmin Forerunner 965" if not is_ride else "Garmin Edge 840",
            "embed_token": f"{summary['id']:x}",
            "segment_efforts": [],
            "best_efforts": [],
            "splits_metric": splits,
            "laps": [
                {
                    "id": summary["id"] * 10,
                    "resource_state": 2,
                    "name": "Lap 1",
                    "elapsed_time": summary["elapsed_time"],
                    "moving_time": total_time,
                    "distance": total_dist,
                    "average_speed": summary["average_speed"],
                    "max_speed": summary["max_speed"],
                    "average_heartrate": avg_hr,
                    "max_heartrate": max_hr,
                    "lap_index": 1,
                    "split": 1,
                    "total_elevation_gain": summary["total_elevation_gain"],
                }
            ],
            "gear": {
                "id": template.gear_id,
                "primary": gear["primary"],
                "name": gear["name"],
                "resource_state": 2,
            }
            if gear
            else None,
            "photos": {"primary": None, "count": 0},
            "hide_from_home": False,
            "map": {
                "id": summary["map"]["id"],
                "polyline": polyline,
                "summary_polyline": summary["map"]["summary_polyline"],
                "resource_state": 3,
            },
        }
    )
    return detail, streams


def _splits_metric(
    times: list[int],
    distances: list[float],
    altitudes: list[float],
    heartrate: list[int],
    is_run: bool,
) -> list[dict[str, Any]]:
    total = distances[-1]
    boundaries = [float(k * 1000) for k in range(1, int(total // 1000) + 1)]
    if total - (boundaries[-1] if boundaries else 0.0) >= 50:
        boundaries.append(total)

    def interp(arr: list[float] | list[int], d: float) -> float:
        for i in range(1, len(distances)):
            if distances[i] >= d:
                span = distances[i] - distances[i - 1] or 1.0
                t = (d - distances[i - 1]) / span
                return arr[i - 1] + (arr[i] - arr[i - 1]) * t
        return float(arr[-1])

    splits: list[dict[str, Any]] = []
    prev_d, prev_t, prev_alt = 0.0, 0.0, altitudes[0]
    for idx, boundary in enumerate(boundaries, start=1):
        t = interp(times, boundary)
        alt = interp(altitudes, boundary)
        seg_hr = [h for h, tt in zip(heartrate, times, strict=False) if prev_t <= tt <= t]
        moving = max(1, round(t - prev_t))
        dist = boundary - prev_d
        speed = dist / moving
        ratio = speed / THRESHOLD_SPEED_MPS
        split: dict[str, Any] = {
            "distance": round(dist, 1),
            "elapsed_time": moving,
            "elevation_difference": round(alt - prev_alt, 1),
            "moving_time": moving,
            "split": idx,
            "average_speed": round(speed, 2),
            "average_heartrate": round(sum(seg_hr) / len(seg_hr), 1) if seg_hr else None,
            "pace_zone": (
                1
                if ratio < 0.78
                else 2
                if ratio < 0.88
                else 3
                if ratio < 0.95
                else 4
                if ratio < 1.02
                else 5
            )
            if is_run
            else 0,
        }
        if is_run:
            grade = (alt - prev_alt) / dist if dist else 0.0
            split["average_grade_adjusted_speed"] = round(speed * (1 + 3.3 * grade), 2)
        splits.append(split)
        prev_d, prev_t, prev_alt = boundary, t, alt
    return splits
