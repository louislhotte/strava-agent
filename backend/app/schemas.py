"""Pydantic models shared by the Strava client, analytics engine, and HTTP API.

The ``Strava*`` models are normalized subsets of Strava API v3 resources. Response
models mirror ``frontend/src/types/api.ts`` one-to-one.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DataSourceMode = Literal["demo", "live"]
FeedbackSeverity = Literal["positive", "info", "caution", "warning"]
FeedbackCategory = Literal[
    "load_management",
    "intensity_balance",
    "aerobic_trend",
    "recovery",
    "consistency",
    "pacing",
]
AcwrZone = Literal["undertraining", "sweet_spot", "caution", "high_risk"]
FormStatus = Literal["fresh", "optimal", "productive_fatigue", "overreaching"]


class _Model(BaseModel):
    model_config = ConfigDict(extra="ignore")


# --------------------------------------------------------------------------- Strava resources


class StravaAthlete(_Model):
    id: int
    username: str
    firstname: str
    lastname: str
    city: str
    country: str
    profile_medium: str | None = None
    weight: float | None = None
    ftp: int | None = None


class StravaTotals(_Model):
    count: int = 0
    distance: float = 0
    moving_time: int = 0
    elapsed_time: int = 0
    elevation_gain: float = 0


class StravaAthleteStats(_Model):
    recent_run_totals: StravaTotals = Field(default_factory=StravaTotals)
    recent_ride_totals: StravaTotals = Field(default_factory=StravaTotals)
    recent_swim_totals: StravaTotals = Field(default_factory=StravaTotals)
    ytd_run_totals: StravaTotals = Field(default_factory=StravaTotals)
    ytd_ride_totals: StravaTotals = Field(default_factory=StravaTotals)
    ytd_swim_totals: StravaTotals = Field(default_factory=StravaTotals)
    all_run_totals: StravaTotals = Field(default_factory=StravaTotals)
    all_ride_totals: StravaTotals = Field(default_factory=StravaTotals)
    all_swim_totals: StravaTotals = Field(default_factory=StravaTotals)


class ActivityMap(_Model):
    id: str
    summary_polyline: str | None = None


class StravaActivitySummary(_Model):
    id: int
    name: str
    sport_type: str
    type: str
    start_date: str
    start_date_local: str
    distance: float
    moving_time: int
    elapsed_time: int
    total_elevation_gain: float
    average_speed: float
    max_speed: float
    average_heartrate: float | None = None
    max_heartrate: float | None = None
    average_cadence: float | None = None
    average_watts: float | None = None
    suffer_score: float | None = None
    calories: float | None = None
    kudos_count: int = 0
    achievement_count: int = 0
    workout_type: int | None = None
    map: ActivityMap


class ActivitySplit(_Model):
    split: int
    distance: float
    elapsed_time: int
    moving_time: int
    elevation_difference: float
    average_speed: float
    average_heartrate: float | None = None
    pace_zone: int = 0


class ActivityStreamPoint(_Model):
    distance_km: float
    time_sec: int
    altitude_m: float
    heartrate: int | None
    velocity_mps: float
    pace_sec_per_km: int | None
    grade_percent: float
    cadence: int | None = None
    watts: int | None = None
    latlng: tuple[float, float] | None = None


class ActivityDetailBundle(_Model):
    """Normalized ``GET /activities/{id}`` + ``GET /activities/{id}/streams`` payload."""

    activity: StravaActivitySummary
    description: str | None
    gear_name: str | None
    device_name: str | None = None
    polyline: str | None = None
    splits_metric: list[ActivitySplit]
    streams: list[ActivityStreamPoint]


# --------------------------------------------------------------------------- analytics outputs


class ZoneTimeBreakdown(_Model):
    zone: str
    label: str
    min_hr: int
    max_hr: int
    seconds: int
    percentage: float
    color: str


class DailyLoadPoint(_Model):
    date: str
    load: int
    ctl: float
    atl: float
    tsb: float
    acwr: float
    distance_km: float
    moving_time_min: int
    activities_count: int


class WeeklyVolumePoint(_Model):
    week_start: str
    week_label: str
    total_distance_km: float
    total_time_hours: float
    total_elevation_m: int
    total_load: int
    activity_count: int
    by_sport_km: dict[str, float]
    ramp_rate_pct: float | None


class EfficiencyPoint(_Model):
    date: str
    activity_id: int
    activity_name: str
    sport_type: str
    efficiency_factor: float
    rolling_ef: float
    avg_hr: int
    avg_pace_sec_km: int
    distance_km: float


class HeatmapDay(_Model):
    date: str
    count: int
    distance_km: float
    moving_time_min: int
    load: int
    intensity_level: Literal[0, 1, 2, 3, 4]
    sports: list[str]


class BestEffort(_Model):
    label: str
    distance_m: float
    time_sec: int
    pace_sec_per_km: int
    activity_id: int
    activity_name: str
    date: str
    sport_type: str


class SportBreakdownItem(_Model):
    sport_type: str
    count: int
    distance_km: float
    moving_time_hours: float
    elevation_m: int
    total_load: int
    share_pct: float


class FeedbackSignal(_Model):
    id: str
    category: FeedbackCategory
    severity: FeedbackSeverity
    title: str
    summary: str
    recommendation: str
    metric_label: str
    metric_value: str
    formula_explanation: str


# --------------------------------------------------------------------------- API responses


class RateLimitStatus(_Model):
    short_term_usage: int = 0
    short_term_limit: int = 200
    daily_usage: int = 0
    daily_limit: int = 2000
    updated_at: str | None = None


class EnvChecklist(_Model):
    client_id_set: bool
    client_secret_set: bool
    refresh_token_set: bool
    redirect_uri: str
    scopes: str


class AuthStatusResponse(_Model):
    mode: DataSourceMode
    strava_configured: bool
    live_connected: bool
    can_switch_to_live: bool
    env_checklist: EnvChecklist
    rate_limit: RateLimitStatus
    athlete_summary: StravaAthlete | None
    last_synced_at: str | None


class HealthResponse(_Model):
    status: Literal["ok"]
    service: str
    timestamp: str
    strava_configured: bool


class DashboardSummaryKpis(_Model):
    weekly_distance_km: float
    weekly_distance_delta_pct: float | None
    weekly_time_hours: float
    weekly_elevation_m: int
    weekly_activities: int
    current_ctl: float
    current_atl: float
    current_tsb: float
    current_acwr: float
    acwr_zone: AcwrZone
    form_status: FormStatus
    current_streak_weeks: int
    polarized_easy_pct: float
    polarized_moderate_pct: float
    polarized_hard_pct: float


class ActivityWithMetrics(StravaActivitySummary):
    computed_load: int
    efficiency_factor: float | None = None


class DashboardResponse(_Model):
    mode: DataSourceMode
    generated_at: str
    window_days: int
    athlete: StravaAthlete
    stats: StravaAthleteStats
    kpis: DashboardSummaryKpis
    pmc_series: list[DailyLoadPoint]
    weekly_volume: list[WeeklyVolumePoint]
    zone_distribution: list[ZoneTimeBreakdown]
    sport_breakdown: list[SportBreakdownItem]
    feedback: list[FeedbackSignal]
    recent_activities: list[ActivityWithMetrics]
    rate_limit: RateLimitStatus


class ActivitiesListResponse(_Model):
    mode: DataSourceMode
    total: int
    available_sports: list[str]
    activities: list[ActivityWithMetrics]


class StravaActivityDetail(StravaActivitySummary):
    description: str | None
    gear_name: str | None
    device_name: str | None
    polyline: str | None
    splits_metric: list[ActivitySplit]
    streams: list[ActivityStreamPoint]
    computed_load: int
    efficiency_factor: float | None
    aerobic_decoupling_pct: float | None
    zone_breakdown_sec: list[ZoneTimeBreakdown]
    activity_insights: list[FeedbackSignal]


class AnalyticsResponse(_Model):
    mode: DataSourceMode
    generated_at: str
    window_days: int
    efficiency_trend: list[EfficiencyPoint]
    efficiency_delta_pct: float | None
    heatmap: list[HeatmapDay]
    best_efforts: list[BestEffort]
    sport_breakdown: list[SportBreakdownItem]
    zone_distribution: list[ZoneTimeBreakdown]
    longest_streak_days: int
    active_days_last_90d: int


class BriefAthlete(_Model):
    name: str
    location: str
    max_hr: int
    resting_hr: int


class BriefLoadState(_Model):
    ctl_fitness: float
    atl_fatigue: float
    tsb_form: float
    acwr: float
    acwr_zone: AcwrZone
    form_status: FormStatus


class BriefVolumeSummary(_Model):
    total_activities: int
    total_distance_km: float
    total_time_hours: float
    total_elevation_m: int
    avg_weekly_distance_km: float
    latest_week_ramp_pct: float | None


class BriefIntensity(_Model):
    easy_z1_z2_pct: float
    moderate_z3_pct: float
    hard_z4_z5_pct: float


class BriefSession(_Model):
    date: str
    name: str
    sport_type: str
    distance_km: float
    moving_time_min: int
    elevation_m: int
    avg_hr: int | None
    avg_pace_sec_km: int | None
    load: int


class CoachBriefStructured(_Model):
    athlete: BriefAthlete
    period_days: int
    load_state: BriefLoadState
    volume_summary: BriefVolumeSummary
    intensity_distribution: BriefIntensity
    aerobic_efficiency_delta_pct: float | None
    deterministic_flags: list[FeedbackSignal]
    recent_key_sessions: list[BriefSession]


class CoachBriefResponse(_Model):
    mode: DataSourceMode
    generated_at: str
    window_days: int
    markdown: str
    structured: CoachBriefStructured


class SyncResponse(_Model):
    status: Literal["synced"]
    mode: DataSourceMode
    athlete: str
    activities_loaded: int
    synced_at: str
    rate_limit: RateLimitStatus


class ModeRequest(_Model):
    mode: DataSourceMode


class ErrorResponse(_Model):
    error: str
    message: str
