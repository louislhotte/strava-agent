"""Dashboard, activities, analytics, coach brief, and sync endpoints."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query

from app.analytics.brief import build_coach_brief
from app.analytics.common import started_at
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
    polarized_ratios,
    zone_distribution_from_streams,
)
from app.routes.deps import get_sources
from app.schemas import (
    ActivitiesListResponse,
    ActivityWithMetrics,
    AnalyticsResponse,
    CoachBriefResponse,
    DashboardResponse,
    DashboardSummaryKpis,
    StravaActivityDetail,
    StravaActivitySummary,
    StravaAthlete,
    StravaAthleteStats,
    SyncResponse,
)
from app.sources import DataSources

router = APIRouter(prefix="/api", tags=["training"])
Sources = Annotated[DataSources, Depends(get_sources)]

# Always load enough history for the 42-day CTL to converge before the visible window.
MIN_HISTORY_DAYS = 180


async def _athlete_stats_activities(
    sources: DataSources, days_back: int
) -> tuple[StravaAthlete, StravaAthleteStats, list[StravaActivitySummary]]:
    client = sources.client
    athlete = await client.get_athlete()
    stats, activities = await asyncio.gather(
        client.get_athlete_stats(athlete.id), client.list_activities(days_back)
    )
    return athlete, stats, activities


def _within(activities: list[StravaActivitySummary], days: int) -> list[StravaActivitySummary]:
    cutoff = datetime.now(UTC) - timedelta(days=days)
    return [a for a in activities if started_at(a) >= cutoff]


def _with_metrics(
    activity: StravaActivitySummary, sources: DataSources, include_ef: bool = False
) -> ActivityWithMetrics:
    return ActivityWithMetrics(
        **activity.model_dump(),
        computed_load=compute_activity_load(activity, sources.profile),
        efficiency_factor=activity_efficiency_factor(activity) if include_ef else None,
    )


@router.get("/dashboard", response_model=DashboardResponse)
async def dashboard(
    sources: Sources, days: Annotated[int, Query(ge=14, le=365)] = 90
) -> DashboardResponse:
    profile = sources.profile
    athlete, stats, activities = await _athlete_stats_activities(
        sources, max(MIN_HISTORY_DAYS, days)
    )
    window = _within(activities, days)

    pmc = build_daily_load_series(activities, days, profile)
    weekly = build_weekly_volume(activities, min(20, -(-days // 7)), profile)
    zones = aggregate_zone_distribution(window, profile)
    consistency = build_consistency(activities, MIN_HISTORY_DAYS, profile)
    feedback = generate_training_feedback(
        FeedbackInput(
            pmc_series=pmc,
            weekly_volume=weekly,
            zone_distribution=zones,
            efficiency_delta_pct=build_efficiency_trend(window).delta_pct,
            current_streak_weeks=consistency.current_streak_weeks,
        )
    )

    last7 = _within(activities, 7)
    last7_ids = {a.id for a in last7}
    prev7 = [a for a in _within(activities, 14) if a.id not in last7_ids]
    week_km = round(sum(a.distance for a in last7) / 1000, 1)
    prev_km = sum(a.distance for a in prev7) / 1000
    latest = pmc[-1]
    ratios = polarized_ratios(zones)

    return DashboardResponse(
        mode=sources.mode,
        generated_at=datetime.now(UTC).isoformat(),
        window_days=days,
        athlete=athlete,
        stats=stats,
        kpis=DashboardSummaryKpis(
            weekly_distance_km=week_km,
            weekly_distance_delta_pct=round((week_km - prev_km) / prev_km * 100, 1)
            if prev_km > 2
            else None,
            weekly_time_hours=round(sum(a.moving_time for a in last7) / 3600, 1),
            weekly_elevation_m=round(sum(a.total_elevation_gain for a in last7)),
            weekly_activities=len(last7),
            current_ctl=latest.ctl,
            current_atl=latest.atl,
            current_tsb=latest.tsb,
            current_acwr=latest.acwr,
            acwr_zone=classify_acwr_zone(latest.acwr),
            form_status=classify_form_status(latest.tsb),
            current_streak_weeks=consistency.current_streak_weeks,
            polarized_easy_pct=ratios.easy_pct,
            polarized_moderate_pct=ratios.moderate_pct,
            polarized_hard_pct=ratios.hard_pct,
        ),
        pmc_series=pmc,
        weekly_volume=weekly,
        zone_distribution=zones,
        sport_breakdown=build_sport_breakdown(window, profile),
        feedback=feedback,
        recent_activities=[_with_metrics(a, sources) for a in window[:12]],
        rate_limit=sources.client.rate_limit.snapshot(),
    )


@router.get("/activities", response_model=ActivitiesListResponse)
async def list_activities(
    sources: Sources,
    days: Annotated[int, Query(ge=7, le=365)] = 180,
    sport: Annotated[str, Query(max_length=40)] = "All",
    search: Annotated[str, Query(max_length=100)] = "",
) -> ActivitiesListResponse:
    activities = await sources.client.list_activities(days)
    sport = sport.strip() or "All"
    needle = search.strip().lower()
    filtered = [
        _with_metrics(a, sources, include_ef=True)
        for a in activities
        if (sport == "All" or a.sport_type == sport) and (not needle or needle in a.name.lower())
    ]
    return ActivitiesListResponse(
        mode=sources.mode,
        total=len(filtered),
        available_sports=sorted({a.sport_type for a in activities}),
        activities=filtered,
    )


@router.get("/activities/{activity_id}", response_model=StravaActivityDetail)
async def activity_detail(
    sources: Sources, activity_id: Annotated[int, Path(gt=0)]
) -> StravaActivityDetail:
    profile = sources.profile
    bundle = await sources.client.get_activity_detail(activity_id)
    activity = bundle.activity
    decoupling = aerobic_decoupling(bundle.streams)
    return StravaActivityDetail(
        **activity.model_dump(),
        description=bundle.description,
        gear_name=bundle.gear_name,
        device_name=bundle.device_name,
        polyline=bundle.polyline,
        splits_metric=bundle.splits_metric,
        streams=bundle.streams,
        computed_load=compute_activity_load(activity, profile),
        efficiency_factor=activity_efficiency_factor(activity),
        aerobic_decoupling_pct=decoupling,
        zone_breakdown_sec=zone_distribution_from_streams(bundle.streams, profile),
        activity_insights=generate_activity_insights(
            activity, bundle.splits_metric, decoupling, profile
        ),
    )


@router.get("/analytics", response_model=AnalyticsResponse)
async def analytics(
    sources: Sources, days: Annotated[int, Query(ge=30, le=365)] = 180
) -> AnalyticsResponse:
    profile = sources.profile
    activities = await sources.client.list_activities(days)
    trend = build_efficiency_trend(activities)
    consistency = build_consistency(activities, min(MIN_HISTORY_DAYS, days), profile)
    return AnalyticsResponse(
        mode=sources.mode,
        generated_at=datetime.now(UTC).isoformat(),
        window_days=days,
        efficiency_trend=trend.points,
        efficiency_delta_pct=trend.delta_pct,
        heatmap=consistency.heatmap,
        best_efforts=compute_best_efforts(activities),
        sport_breakdown=build_sport_breakdown(activities, profile),
        zone_distribution=aggregate_zone_distribution(activities, profile),
        longest_streak_days=consistency.longest_streak_days,
        active_days_last_90d=consistency.active_days_last_90d,
    )


@router.get("/coach-brief", response_model=CoachBriefResponse)
async def coach_brief(
    sources: Sources, days: Annotated[int, Query(ge=7, le=180)] = 30
) -> CoachBriefResponse:
    profile = sources.profile
    athlete, _, activities = await _athlete_stats_activities(sources, max(MIN_HISTORY_DAYS, days))
    window = _within(activities, days)
    pmc = build_daily_load_series(activities, days, profile)
    weekly = build_weekly_volume(activities, max(4, -(-days // 7)), profile)
    zones = aggregate_zone_distribution(window, profile)
    ef_delta = build_efficiency_trend(window).delta_pct
    consistency = build_consistency(activities, MIN_HISTORY_DAYS, profile)
    feedback = generate_training_feedback(
        FeedbackInput(pmc, weekly, zones, ef_delta, consistency.current_streak_weeks)
    )
    return build_coach_brief(
        mode=sources.mode,
        window_days=days,
        athlete=athlete,
        activities=window,
        pmc_series=pmc,
        weekly_volume=weekly,
        zone_distribution=zones,
        efficiency_delta_pct=ef_delta,
        feedback=feedback,
        profile=profile,
    )


@router.post("/sync", response_model=SyncResponse)
async def sync(sources: Sources) -> SyncResponse:
    sources.client.clear_cache()
    athlete, _, activities = await _athlete_stats_activities(sources, MIN_HISTORY_DAYS)
    return SyncResponse(
        status="synced",
        mode=sources.mode,
        athlete=f"{athlete.firstname} {athlete.lastname}",
        activities_loaded=len(activities),
        synced_at=datetime.now(UTC).isoformat(),
        rate_limit=sources.client.rate_limit.snapshot(),
    )
