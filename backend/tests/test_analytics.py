"""Deterministic analytics: every number is reproducible from documented formulas."""

from __future__ import annotations

from datetime import timedelta
from itertools import pairwise

import pytest

from app.analytics.brief import build_coach_brief, format_pace
from app.analytics.common import AthleteProfile
from app.analytics.efficiency import (
    activity_efficiency_factor,
    aerobic_decoupling,
    build_consistency,
    build_efficiency_trend,
    compute_best_efforts,
)
from app.analytics.feedback import (
    FeedbackInput,
    generate_activity_insights,
    generate_training_feedback,
)
from app.analytics.training_load import (
    build_daily_load_series,
    classify_acwr_zone,
    classify_form_status,
    compute_activity_load,
)
from app.analytics.zones import (
    aggregate_zone_distribution,
    build_sport_breakdown,
    build_weekly_volume,
    classify_hr_zone,
    polarized_ratios,
    zone_distribution_from_streams,
)
from app.schemas import ActivitySplit, ActivityStreamPoint, DailyLoadPoint, StravaAthlete
from tests.conftest import TODAY, make_activity

# --------------------------------------------------------------------------- training load


def test_trimp_load_hits_documented_anchor(profile: AthleteProfile) -> None:
    # 60 min at ~82% heart-rate reserve ≈ 100–115 load points.
    hr_at_82pct_hrr = profile.resting_hr + 0.82 * (profile.max_hr - profile.resting_hr)
    activity = make_activity(moving_time=3600, avg_hr=hr_at_82pct_hrr)
    assert 100 <= compute_activity_load(activity, profile) <= 115


def test_load_increases_with_intensity_and_falls_back_without_hr(
    profile: AthleteProfile,
) -> None:
    easy = compute_activity_load(make_activity(avg_hr=135), profile)
    hard = compute_activity_load(make_activity(avg_hr=175), profile)
    assert hard > easy > 0
    no_hr_run = compute_activity_load(make_activity(avg_hr=None, elevation=100), profile)
    assert no_hr_run == round(50 * 1.15 + 4.5)
    assert compute_activity_load(make_activity(moving_time=0), profile) == 0


@pytest.mark.parametrize(
    ("acwr", "zone"),
    [
        (0.5, "undertraining"),
        (0.8, "sweet_spot"),
        (1.3, "sweet_spot"),
        (1.45, "caution"),
        (1.8, "high_risk"),
    ],
)
def test_acwr_zones(acwr: float, zone: str) -> None:
    assert classify_acwr_zone(acwr) == zone


@pytest.mark.parametrize(
    ("tsb", "status"),
    [
        (8, "fresh"),
        (0, "optimal"),
        (-10, "optimal"),
        (-20, "productive_fatigue"),
        (-30, "overreaching"),
    ],
)
def test_form_status(tsb: float, status: str) -> None:
    assert classify_form_status(tsb) == status


def test_pmc_series_ewma_math(profile: AthleteProfile) -> None:
    activities = [make_activity(i, day=TODAY - timedelta(days=i)) for i in range(0, 60, 2)]
    series = build_daily_load_series(activities, 30, profile, today=TODAY)
    assert len(series) == 30
    assert series[-1].date == TODAY.isoformat()
    for prev, curr in pairwise(series):
        assert curr.ctl == pytest.approx(prev.ctl + (curr.load - prev.ctl) / 42, abs=0.11)
        assert curr.atl == pytest.approx(prev.atl + (curr.load - prev.atl) / 7, abs=0.11)
        assert curr.tsb == pytest.approx(curr.ctl - curr.atl, abs=0.11)
    assert series[-1].activities_count == 1
    assert series[-2].activities_count == 0


def test_pmc_series_with_no_activities_decays_towards_zero(profile: AthleteProfile) -> None:
    series = build_daily_load_series([], 14, profile, today=TODAY)
    assert series[-1].ctl < 1 and series[-1].atl < 1


# --------------------------------------------------------------------------- zones & volume


def test_hr_zone_boundaries(profile: AthleteProfile) -> None:
    assert classify_hr_zone(120, profile) == 0  # 62.5% of 192
    assert classify_hr_zone(140, profile) == 1  # 72.9%
    assert classify_hr_zone(155, profile) == 2  # 80.7%
    assert classify_hr_zone(170, profile) == 3  # 88.5%
    assert classify_hr_zone(185, profile) == 4  # 96.4%
    assert classify_hr_zone(250, profile) == 4


def test_stream_zone_distribution_is_time_weighted(profile: AthleteProfile) -> None:
    points = [
        ActivityStreamPoint(
            distance_km=i / 10,
            time_sec=t,
            altitude_m=0,
            heartrate=hr,
            velocity_mps=3,
            pace_sec_per_km=333,
            grade_percent=0,
        )
        for i, (t, hr) in enumerate([(0, 120), (60, 140), (120, 140), (300, 185)])
    ]
    zones = zone_distribution_from_streams(points, profile)
    assert [z.seconds for z in zones] == [0, 120, 0, 0, 180]
    assert sum(z.percentage for z in zones) == pytest.approx(100)


def test_aggregate_zones_and_polarization(profile: AthleteProfile) -> None:
    activities = [make_activity(1, avg_hr=140, moving_time=3600)]
    zones = aggregate_zone_distribution(activities, profile)
    assert [z.percentage for z in zones] == [22.0, 68.0, 10.0, 0.0, 0.0]
    ratios = polarized_ratios(zones)
    assert (ratios.easy_pct, ratios.moderate_pct, ratios.hard_pct) == (90.0, 10.0, 0.0)


def test_weekly_volume_buckets_by_monday_and_computes_ramp(profile: AthleteProfile) -> None:
    monday = TODAY - timedelta(days=TODAY.weekday())
    activities = [
        make_activity(1, day=monday - timedelta(days=7), distance_m=20_000),
        make_activity(2, day=monday, distance_m=15_000),
        make_activity(3, day=monday + timedelta(days=1), distance_m=10_000, sport="Ride"),
    ]
    weeks = build_weekly_volume(activities, 3, profile, today=TODAY)
    assert [w.week_start for w in weeks][-1] == monday.isoformat()
    assert weeks[-1].total_distance_km == 25.0
    assert weeks[-1].by_sport_km == {"Run": 15.0, "Ride": 10.0}
    assert weeks[-1].ramp_rate_pct == 25.0
    assert weeks[0].ramp_rate_pct is None


def test_sport_breakdown_shares(profile: AthleteProfile) -> None:
    activities = [
        make_activity(1, moving_time=3600),
        make_activity(2, moving_time=1200, sport="Swim", distance_m=2000),
    ]
    breakdown = build_sport_breakdown(activities, profile)
    assert [b.sport_type for b in breakdown] == ["Run", "Swim"]
    assert [b.share_pct for b in breakdown] == [75.0, 25.0]


# --------------------------------------------------------------------------- efficiency


def test_efficiency_factor_and_trend(profile: AthleteProfile) -> None:
    assert activity_efficiency_factor(
        make_activity(distance_m=10_000, moving_time=3000, avg_hr=150)
    ) == pytest.approx(1.333, abs=1e-3)
    assert activity_efficiency_factor(make_activity(avg_hr=None)) is None

    # Same HR, steadily faster pace → positive EF delta.
    runs = [
        make_activity(
            i,
            day=TODAY - timedelta(days=40 - i * 4),
            distance_m=10_000 + i * 200,
            moving_time=3000,
            avg_hr=150,
        )
        for i in range(8)
    ]
    trend = build_efficiency_trend(runs)
    assert len(trend.points) == 8
    assert trend.delta_pct is not None and trend.delta_pct > 2
    assert trend.points[0].rolling_ef == trend.points[0].efficiency_factor


def test_efficiency_trend_ignores_short_trail_or_non_run_sessions() -> None:
    activities = [
        make_activity(1, moving_time=1000),
        make_activity(2, sport="Ride"),
        make_activity(3, avg_hr=None),
        make_activity(4, sport="TrailRun"),
    ]
    trend = build_efficiency_trend(activities)
    assert trend.points == [] and trend.delta_pct is None


def test_aerobic_decoupling() -> None:
    def stream(hrs: list[int]) -> list[ActivityStreamPoint]:
        return [
            ActivityStreamPoint(
                distance_km=i,
                time_sec=i * 60,
                altitude_m=0,
                heartrate=hr,
                velocity_mps=3.0,
                pace_sec_per_km=333,
                grade_percent=0,
            )
            for i, hr in enumerate(hrs)
        ]

    assert aerobic_decoupling(stream([150] * 20)) == 0.0
    drifting = aerobic_decoupling(stream([140] * 10 + [154] * 10))
    assert drifting == pytest.approx(9.1, abs=0.1)
    assert aerobic_decoupling(stream([150] * 10)) is None


def test_consistency_heatmap_and_streaks(profile: AthleteProfile) -> None:
    activities = [make_activity(i, day=TODAY - timedelta(days=i)) for i in range(5)]
    activities += [
        make_activity(100 + w, day=TODAY - timedelta(days=7 * w + 3)) for w in range(1, 8)
    ]
    summary = build_consistency(activities, 90, profile, today=TODAY)
    assert len(summary.heatmap) == 90
    assert summary.heatmap[-1].date == TODAY.isoformat()
    assert summary.longest_streak_days == 5
    assert summary.current_streak_weeks == 1  # week 2 has a single session
    assert {d.intensity_level for d in summary.heatmap} <= {0, 1, 2, 3, 4}


def test_best_efforts_choose_fastest_qualifying_session() -> None:
    activities = [
        make_activity(1, distance_m=5_000, moving_time=1_200),
        make_activity(2, distance_m=10_500, moving_time=2_700),
        make_activity(3, distance_m=45_000, moving_time=5_400, sport="Ride"),
    ]
    efforts = {e.label: e for e in compute_best_efforts(activities)}
    assert efforts["Fastest 5K Effort"].activity_id == 1
    assert efforts["Fastest 5K Effort"].time_sec == 1_200
    assert efforts["Fastest 10K Effort"].activity_id == 2
    assert "Fastest Half Marathon" not in efforts
    assert efforts["Fastest 40K+ Ride"].activity_id == 3


# --------------------------------------------------------------------------- feedback


def pmc_point(load: int = 50, ctl: float = 50, atl: float = 50) -> DailyLoadPoint:
    return DailyLoadPoint(
        date=TODAY.isoformat(),
        load=load,
        ctl=ctl,
        atl=atl,
        tsb=round(ctl - atl, 1),
        acwr=round(atl / ctl, 2),
        distance_km=0,
        moving_time_min=0,
        activities_count=0,
    )


def feedback_ids(**overrides) -> list[str]:
    data = {
        "pmc_series": [pmc_point()],
        "weekly_volume": [],
        "zone_distribution": [],
        "efficiency_delta_pct": None,
        "current_streak_weeks": 0,
    } | overrides
    return [s.id for s in generate_training_feedback(FeedbackInput(**data))]


def test_feedback_load_rules() -> None:
    assert feedback_ids(pmc_series=[]) == []
    assert feedback_ids() == ["acwr-sweet-spot"]
    assert "acwr-high-risk" in feedback_ids(pmc_series=[pmc_point(ctl=40, atl=70)])
    ids = feedback_ids(pmc_series=[pmc_point(ctl=40, atl=70)])
    assert "form-overreaching" in ids
    assert "form-fresh" in feedback_ids(pmc_series=[pmc_point(ctl=60, atl=40)])
    hard_block = [pmc_point(load=95)] * 3 + [pmc_point(load=20)]
    assert "recovery-consec-hard" in feedback_ids(pmc_series=hard_block)


def test_feedback_intensity_efficiency_and_consistency_rules(profile: AthleteProfile) -> None:
    tempo_heavy = aggregate_zone_distribution([make_activity(avg_hr=158)], profile)
    assert "intensity-grey-zone" in feedback_ids(zone_distribution=tempo_heavy)
    easy = aggregate_zone_distribution([make_activity(avg_hr=135)], profile)
    assert "intensity-polarized-strong" in feedback_ids(zone_distribution=easy)
    assert "ef-improving" in feedback_ids(efficiency_delta_pct=3.1)
    assert "ef-declining" in feedback_ids(efficiency_delta_pct=-4.0)
    assert "consistency-streak" in feedback_ids(current_streak_weeks=6)


def test_feedback_volume_ramp_rule(profile: AthleteProfile) -> None:
    monday = TODAY - timedelta(days=TODAY.weekday())
    activities = [
        make_activity(w, day=monday - timedelta(weeks=w), distance_m=30_000 if w > 1 else 45_000)
        for w in range(1, 5)
    ]
    weeks = build_weekly_volume(activities, 5, profile, today=TODAY)
    assert "volume-ramp-high" in feedback_ids(weekly_volume=weeks)


def test_every_signal_explains_its_formula(profile: AthleteProfile) -> None:
    signals = generate_training_feedback(FeedbackInput([pmc_point(ctl=40, atl=70)], [], [], 5.0, 8))
    assert signals
    for signal in signals:
        assert signal.metric_value and signal.formula_explanation and signal.recommendation


def test_activity_insights_pacing_and_load(profile: AthleteProfile) -> None:
    def split(i: int, speed: float) -> ActivitySplit:
        return ActivitySplit(
            split=i,
            distance=1000,
            elapsed_time=300,
            moving_time=300,
            elevation_difference=0,
            average_speed=speed,
        )

    negative = [split(i, 3.0 + i * 0.05) for i in range(1, 9)]
    fading = [split(i, 3.6 - i * 0.08) for i in range(1, 9)]
    activity = make_activity(moving_time=5400, avg_hr=170)
    ids = [s.id for s in generate_activity_insights(activity, negative, 3.2, profile)]
    assert ids == ["act-decoupling-good", "act-negative-split", "act-load-summary"]
    insights = generate_activity_insights(activity, fading, 7.5, profile)
    assert [s.id for s in insights] == [
        "act-decoupling-high",
        "act-positive-split",
        "act-load-summary",
    ]
    assert insights[-1].severity == "caution"  # high-stimulus key session


# --------------------------------------------------------------------------- coach brief


def test_coach_brief_markdown_and_structured_agree(profile: AthleteProfile) -> None:
    activities = [
        make_activity(i, day=TODAY - timedelta(days=i), name="Easy | Run") for i in range(12)
    ]
    pmc = build_daily_load_series(activities, 30, profile, today=TODAY)
    zones = aggregate_zone_distribution(activities, profile)
    feedback = generate_training_feedback(FeedbackInput(pmc, [], zones, None, 2))
    athlete = StravaAthlete(
        id=1, username="u", firstname="Louis", lastname="Lhotte", city="Paris", country="France"
    )
    brief = build_coach_brief(
        mode="demo",
        window_days=30,
        athlete=athlete,
        activities=activities,
        pmc_series=pmc,
        weekly_volume=[],
        zone_distribution=zones,
        efficiency_delta_pct=None,
        feedback=feedback,
        profile=profile,
    )
    s = brief.structured
    assert s.volume_summary.total_activities == 12
    assert s.volume_summary.total_distance_km == 120.0
    assert len(s.recent_key_sessions) == 10
    assert s.load_state.ctl_fitness == pmc[-1].ctl
    assert "# Strava Training Telemetry Brief (Last 30 Days)" in brief.markdown
    assert "Louis Lhotte (Paris, France)" in brief.markdown
    assert "Easy \\| Run" in brief.markdown  # table cells are escaped
    assert f"**[{feedback[0].severity.upper()}] {feedback[0].title}**" in brief.markdown
    assert format_pace(300) == "5:00/km" and format_pace(None) == "N/A"
