import { config } from '../config.js';
import type {
  CoachBriefResponse,
  DailyLoadPoint,
  DataSourceMode,
  FeedbackSignal,
  StravaActivitySummary,
  StravaAthlete,
  WeeklyVolumePoint,
  ZoneTimeBreakdown,
} from '../types.js';
import { classifyAcwrZone, classifyFormStatus, computeActivityLoad, toIsoDay } from './trainingLoad.js';
import { computePolarizedRatios } from './zones.js';

function formatPace(secPerKm: number | null): string {
  if (secPerKm === null || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return 'N/A';
  }
  const mins = Math.floor(secPerKm / 60);
  const secs = Math.round(secPerKm % 60);
  return `${mins}:${String(secs).padStart(2, '0')}/km`;
}

export function buildCoachBrief(params: {
  mode: DataSourceMode;
  windowDays: number;
  athlete: StravaAthlete;
  activities: StravaActivitySummary[];
  pmcSeries: DailyLoadPoint[];
  weeklyVolume: WeeklyVolumePoint[];
  zoneDistribution: ZoneTimeBreakdown[];
  efficiencyDeltaPct: number | null;
  feedback: FeedbackSignal[];
}): CoachBriefResponse {
  const {
    mode,
    windowDays,
    athlete,
    activities,
    pmcSeries,
    weeklyVolume,
    zoneDistribution,
    efficiencyDeltaPct,
    feedback,
  } = params;

  const latest = pmcSeries[pmcSeries.length - 1] ?? {
    ctl: 0,
    atl: 0,
    tsb: 0,
    acwr: 0,
  };
  const acwrZone = classifyAcwrZone(latest.acwr);
  const formStatus = classifyFormStatus(latest.tsb);

  const totalDistKm = Number(
    activities.reduce((s, a) => s + a.distance / 1000, 0).toFixed(1),
  );
  const totalTimeHours = Number(
    (activities.reduce((s, a) => s + a.moving_time, 0) / 3600).toFixed(1),
  );
  const totalElevationM = Math.round(
    activities.reduce((s, a) => s + a.total_elevation_gain, 0),
  );
  const weeksInWindow = Math.max(1, windowDays / 7);
  const avgWeeklyDistKm = Number((totalDistKm / weeksInWindow).toFixed(1));
  const latestWeek = weeklyVolume[weeklyVolume.length - 1];
  const polarized = computePolarizedRatios(zoneDistribution);

  const recentKeySessions = activities.slice(0, 10).map((a) => ({
    date: toIsoDay(a.start_date_local || a.start_date),
    name: a.name,
    sport_type: a.sport_type,
    distance_km: Number((a.distance / 1000).toFixed(1)),
    moving_time_min: Math.round(a.moving_time / 60),
    elevation_m: Math.round(a.total_elevation_gain),
    avg_hr: a.average_heartrate ? Math.round(a.average_heartrate) : null,
    avg_pace_sec_km:
      (a.sport_type === 'Run' || a.sport_type === 'TrailRun') && a.average_speed > 0.5
        ? Math.round(1000 / a.average_speed)
        : null,
    load: computeActivityLoad(a),
  }));

  const flagLines =
    feedback.length > 0
      ? feedback
          .map(
            (f) =>
              `- **[${f.severity.toUpperCase()}] ${f.title}** (${f.metric_label}: \`${f.metric_value}\`) — ${f.summary} _Suggested action:_ ${f.recommendation}`,
          )
          .join('\n')
      : '- No deterministic alerts triggered.';

  const sessionTableRows = recentKeySessions
    .map(
      (s) =>
        `| ${s.date} | ${s.sport_type} | ${s.name} | ${s.distance_km} km | ${s.moving_time_min} min | ${s.elevation_m} m | ${s.avg_hr ?? '—'} bpm | ${formatPace(s.avg_pace_sec_km)} | ${s.load} |`,
    )
    .join('\n');

  const generatedAt = new Date().toISOString();
  const markdown = `# Strava Training Telemetry Brief (Last ${windowDays} Days)

> Generated deterministically by **Strava Pulse** on ${generatedAt.slice(0, 10)} (Source: \`${mode}\`, Zero-AI local math).
> Paste this brief into an AI assistant whenever you want qualitative coaching interpretation or next-week workout planning.

## 1. Athlete & Load State
- **Athlete:** ${athlete.firstname} ${athlete.lastname} (${athlete.city}, ${athlete.country})
- **Configured HR Reference:** Max HR ${config.athleteMaxHr} bpm · Resting HR ${config.athleteRestingHr} bpm
- **Fitness (CTL, 42d EWMA):** ${latest.ctl}
- **Fatigue (ATL, 7d EWMA):** ${latest.atl}
- **Form (TSB = CTL − ATL):** ${latest.tsb >= 0 ? `+${latest.tsb}` : latest.tsb} (\`${formStatus}\`)
- **ACWR (ATL / CTL):** ${latest.acwr.toFixed(2)} (\`${acwrZone}\`)

## 2. Volume & Intensity Summary (${windowDays}d)
- **Total Sessions:** ${activities.length}
- **Total Distance:** ${totalDistKm} km (avg **${avgWeeklyDistKm} km/wk**)
- **Total Moving Time:** ${totalTimeHours} hrs · **Elevation Gain:** ${totalElevationM} m
- **HR Zone Split (80/20):** Easy Z1–Z2 **${polarized.easyPct}%** · Moderate Z3 **${polarized.moderatePct}%** · Hard Z4–Z5 **${polarized.hardPct}%**
- **Aerobic Efficiency (EF) Trend:** ${efficiencyDeltaPct !== null ? `${efficiencyDeltaPct >= 0 ? '+' : ''}${efficiencyDeltaPct}%` : 'Insufficient steady run samples'}

## 3. Deterministic Rule-Based Flags
${flagLines}

## 4. Recent Sessions
| Date | Sport | Session | Dist | Time | Elev | Avg HR | Pace | Load |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
${sessionTableRows}

---
**Suggested prompt for external coaching advice:**
_"Based on my load state (CTL/ATL/TSB/ACWR), 80/20 intensity distribution, and recent sessions above, what adjustments should I make for next week's training block?"_
`;

  return {
    mode,
    generated_at: generatedAt,
    window_days: windowDays,
    markdown,
    structured: {
      athlete: {
        name: `${athlete.firstname} ${athlete.lastname}`,
        location: `${athlete.city}, ${athlete.country}`,
        max_hr: config.athleteMaxHr,
        resting_hr: config.athleteRestingHr,
      },
      period_days: windowDays,
      load_state: {
        ctl_fitness: latest.ctl,
        atl_fatigue: latest.atl,
        tsb_form: latest.tsb,
        acwr: latest.acwr,
        acwr_zone: acwrZone,
        form_status: formStatus,
      },
      volume_summary: {
        total_activities: activities.length,
        total_distance_km: totalDistKm,
        total_time_hours: totalTimeHours,
        total_elevation_m: totalElevationM,
        avg_weekly_distance_km: avgWeeklyDistKm,
        latest_week_ramp_pct: latestWeek?.ramp_rate_pct ?? null,
      },
      intensity_distribution: {
        easy_z1_z2_pct: polarized.easyPct,
        moderate_z3_pct: polarized.moderatePct,
        hard_z4_z5_pct: polarized.hardPct,
      },
      aerobic_efficiency_delta_pct: efficiencyDeltaPct,
      deterministic_flags: feedback,
      recent_key_sessions: recentKeySessions,
    },
  };
}
