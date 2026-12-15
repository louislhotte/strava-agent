export type DataSourceMode = 'demo' | 'live';

export interface StravaAthlete {
  id: number;
  username: string;
  firstname: string;
  lastname: string;
  city: string;
  country: string;
  profile_medium: string | null;
  weight: number | null;
  ftp: number | null;
}

export interface StravaTotals {
  count: number;
  distance: number;
  moving_time: number;
  elapsed_time: number;
  elevation_gain: number;
}

export interface StravaAthleteStats {
  recent_run_totals: StravaTotals;
  recent_ride_totals: StravaTotals;
  recent_swim_totals: StravaTotals;
  ytd_run_totals: StravaTotals;
  ytd_ride_totals: StravaTotals;
  ytd_swim_totals: StravaTotals;
  all_run_totals: StravaTotals;
  all_ride_totals: StravaTotals;
  all_swim_totals: StravaTotals;
}

export interface StravaActivitySummary {
  id: number;
  name: string;
  sport_type: string;
  type: string;
  start_date: string;
  start_date_local: string;
  distance: number;
  moving_time: number;
  elapsed_time: number;
  total_elevation_gain: number;
  average_speed: number;
  max_speed: number;
  average_heartrate: number | null;
  max_heartrate: number | null;
  average_cadence: number | null;
  average_watts: number | null;
  suffer_score: number | null;
  calories: number | null;
  kudos_count: number;
  achievement_count: number;
  workout_type: number | null;
  map: {
    id: string;
    summary_polyline: string | null;
  };
  computed_load?: number;
  efficiency_factor?: number | null;
}

export interface ActivitySplit {
  split: number;
  distance: number;
  elapsed_time: number;
  moving_time: number;
  elevation_difference: number;
  average_speed: number;
  average_heartrate: number | null;
  pace_zone: number;
}

export interface ActivityStreamPoint {
  distance_km: number;
  time_sec: number;
  altitude_m: number;
  heartrate: number | null;
  velocity_mps: number;
  pace_sec_per_km: number | null;
  grade_percent: number;
  cadence: number | null;
  watts: number | null;
  /** [lat, lng] from the latlng stream; null for activities without GPS. */
  latlng: [number, number] | null;
}

export interface ZoneTimeBreakdown {
  zone: string;
  label: string;
  min_hr: number;
  max_hr: number;
  seconds: number;
  percentage: number;
  color: string;
}

export type FeedbackSeverity = 'positive' | 'info' | 'caution' | 'warning';
export type FeedbackCategory =
  | 'load_management'
  | 'intensity_balance'
  | 'aerobic_trend'
  | 'recovery'
  | 'consistency'
  | 'pacing';

export interface FeedbackSignal {
  id: string;
  category: FeedbackCategory;
  severity: FeedbackSeverity;
  title: string;
  summary: string;
  recommendation: string;
  metric_label: string;
  metric_value: string;
  formula_explanation: string;
}

export interface StravaActivityDetail extends StravaActivitySummary {
  description: string | null;
  gear_name: string | null;
  device_name: string | null;
  /** Full-resolution encoded polyline from DetailedActivity.map.polyline. */
  polyline: string | null;
  splits_metric: ActivitySplit[];
  streams: ActivityStreamPoint[];
  computed_load: number;
  efficiency_factor: number | null;
  aerobic_decoupling_pct: number | null;
  zone_breakdown_sec: ZoneTimeBreakdown[];
  activity_insights: FeedbackSignal[];
}

export interface DailyLoadPoint {
  date: string;
  load: number;
  ctl: number;
  atl: number;
  tsb: number;
  acwr: number;
  distance_km: number;
  moving_time_min: number;
  activities_count: number;
}

export interface WeeklyVolumePoint {
  week_start: string;
  week_label: string;
  total_distance_km: number;
  total_time_hours: number;
  total_elevation_m: number;
  total_load: number;
  activity_count: number;
  by_sport_km: Record<string, number>;
  ramp_rate_pct: number | null;
}

export interface EfficiencyPoint {
  date: string;
  activity_id: number;
  activity_name: string;
  sport_type: string;
  efficiency_factor: number;
  rolling_ef: number;
  avg_hr: number;
  avg_pace_sec_km: number;
  distance_km: number;
}

export interface HeatmapDay {
  date: string;
  count: number;
  distance_km: number;
  moving_time_min: number;
  load: number;
  intensity_level: 0 | 1 | 2 | 3 | 4;
  sports: string[];
}

export interface BestEffort {
  label: string;
  distance_m: number;
  time_sec: number;
  pace_sec_per_km: number;
  activity_id: number;
  activity_name: string;
  date: string;
  sport_type: string;
}

export interface SportBreakdownItem {
  sport_type: string;
  count: number;
  distance_km: number;
  moving_time_hours: number;
  elevation_m: number;
  total_load: number;
  share_pct: number;
}

export interface RateLimitStatus {
  short_term_usage: number;
  short_term_limit: number;
  daily_usage: number;
  daily_limit: number;
  updated_at: string | null;
}

export interface AuthStatusResponse {
  mode: DataSourceMode;
  strava_configured: boolean;
  live_connected: boolean;
  can_switch_to_live: boolean;
  env_checklist: {
    client_id_set: boolean;
    client_secret_set: boolean;
    refresh_token_set: boolean;
    redirect_uri: string;
    scopes: string;
  };
  rate_limit: RateLimitStatus;
  athlete_summary: StravaAthlete | null;
  last_synced_at: string | null;
}

export interface DashboardSummaryKpis {
  weekly_distance_km: number;
  weekly_distance_delta_pct: number | null;
  weekly_time_hours: number;
  weekly_elevation_m: number;
  weekly_activities: number;
  current_ctl: number;
  current_atl: number;
  current_tsb: number;
  current_acwr: number;
  acwr_zone: 'undertraining' | 'sweet_spot' | 'caution' | 'high_risk';
  form_status: 'fresh' | 'optimal' | 'productive_fatigue' | 'overreaching';
  current_streak_weeks: number;
  polarized_easy_pct: number;
  polarized_moderate_pct: number;
  polarized_hard_pct: number;
}

export interface DashboardResponse {
  mode: DataSourceMode;
  generated_at: string;
  window_days: number;
  athlete: StravaAthlete;
  stats: StravaAthleteStats;
  kpis: DashboardSummaryKpis;
  pmc_series: DailyLoadPoint[];
  weekly_volume: WeeklyVolumePoint[];
  zone_distribution: ZoneTimeBreakdown[];
  sport_breakdown: SportBreakdownItem[];
  feedback: FeedbackSignal[];
  recent_activities: Array<StravaActivitySummary & { computed_load: number }>;
  rate_limit: RateLimitStatus;
}

export interface ActivitiesListResponse {
  mode: DataSourceMode;
  total: number;
  available_sports: string[];
  activities: Array<
    StravaActivitySummary & { computed_load: number; efficiency_factor: number | null }
  >;
}

export interface AnalyticsResponse {
  mode: DataSourceMode;
  generated_at: string;
  window_days: number;
  efficiency_trend: EfficiencyPoint[];
  efficiency_delta_pct: number | null;
  heatmap: HeatmapDay[];
  best_efforts: BestEffort[];
  sport_breakdown: SportBreakdownItem[];
  zone_distribution: ZoneTimeBreakdown[];
  longest_streak_days: number;
  active_days_last_90d: number;
}

export interface CoachBriefSession {
  date: string;
  name: string;
  sport_type: string;
  distance_km: number;
  moving_time_min: number;
  elevation_m: number;
  avg_hr: number | null;
  avg_pace_sec_km: number | null;
  load: number;
}

export interface CoachBriefStructured {
  athlete: { name: string; location: string; max_hr: number; resting_hr: number };
  period_days: number;
  load_state: {
    ctl_fitness: number;
    atl_fatigue: number;
    tsb_form: number;
    acwr: number;
    acwr_zone: DashboardSummaryKpis['acwr_zone'];
    form_status: DashboardSummaryKpis['form_status'];
  };
  volume_summary: {
    total_activities: number;
    total_distance_km: number;
    total_time_hours: number;
    total_elevation_m: number;
    avg_weekly_distance_km: number;
    latest_week_ramp_pct: number | null;
  };
  intensity_distribution: {
    easy_z1_z2_pct: number;
    moderate_z3_pct: number;
    hard_z4_z5_pct: number;
  };
  aerobic_efficiency_delta_pct: number | null;
  deterministic_flags: FeedbackSignal[];
  recent_key_sessions: CoachBriefSession[];
}

export interface CoachBriefResponse {
  mode: DataSourceMode;
  generated_at: string;
  window_days: number;
  markdown: string;
  structured: CoachBriefStructured;
}
