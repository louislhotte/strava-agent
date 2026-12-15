import type {
  ActivityStreamPoint,
  BestEffort,
  EfficiencyPoint,
  HeatmapDay,
  StravaActivitySummary,
} from '../types.js';
import { computeActivityLoad, toIsoDay } from './trainingLoad.js';

/**
 * Aerobic Efficiency Factor (EF) = Speed (meters / min) / Average Heart Rate (bpm).
 * Higher EF means faster pace at the same cardiovascular cost.
 */
export function computeActivityEfficiencyFactor(activity: StravaActivitySummary): number | null {
  if (
    activity.average_heartrate === null ||
    activity.average_heartrate <= 90 ||
    activity.average_speed <= 0.5
  ) {
    return null;
  }
  const speedMetersPerMin = activity.average_speed * 60;
  return Number((speedMetersPerMin / activity.average_heartrate).toFixed(3));
}

/**
 * Joe Friel Pa:Hr aerobic decoupling between first half and second half of a session.
 * Values < 5% indicate solid aerobic durability at the chosen pace.
 */
export function computeAerobicDecoupling(streams: ActivityStreamPoint[]): number | null {
  const valid = streams.filter((pt) => pt.heartrate !== null && pt.heartrate > 90 && pt.velocity_mps > 0.5);
  if (valid.length < 16) {
    return null;
  }

  const mid = Math.floor(valid.length / 2);
  const firstHalf = valid.slice(0, mid);
  const secondHalf = valid.slice(mid);

  const avgEf = (pts: ActivityStreamPoint[]): number => {
    const avgSpeed = pts.reduce((s, p) => s + p.velocity_mps * 60, 0) / pts.length;
    const avgHr = pts.reduce((s, p) => s + (p.heartrate ?? 0), 0) / pts.length;
    return avgSpeed / avgHr;
  };

  const ef1 = avgEf(firstHalf);
  const ef2 = avgEf(secondHalf);
  if (ef1 <= 0) {
    return null;
  }
  return Number((((ef1 - ef2) / ef1) * 100).toFixed(1));
}

export function buildEfficiencyTrend(activities: StravaActivitySummary[]): {
  points: EfficiencyPoint[];
  deltaPct: number | null;
} {
  // Focus on steady running sessions >= 25 min with HR data for an apples-to-apples aerobic signal
  const eligible = activities
    .filter(
      (a) =>
        (a.sport_type === 'Run' || a.sport_type === 'TrailRun') &&
        a.moving_time >= 1500 &&
        a.average_heartrate !== null &&
        a.average_heartrate >= 115 &&
        a.average_speed > 1.5,
    )
    .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime());

  const points: EfficiencyPoint[] = [];
  for (let i = 0; i < eligible.length; i += 1) {
    const act = eligible[i];
    const ef = computeActivityEfficiencyFactor(act);
    if (ef === null || act.average_heartrate === null) {
      continue;
    }

    const windowStart = Math.max(0, points.length - 4);
    const windowValues = [...points.slice(windowStart).map((p) => p.efficiency_factor), ef];
    const rolling = windowValues.reduce((s, v) => s + v, 0) / windowValues.length;

    points.push({
      date: toIsoDay(act.start_date_local || act.start_date),
      activity_id: act.id,
      activity_name: act.name,
      sport_type: act.sport_type,
      efficiency_factor: ef,
      rolling_ef: Number(rolling.toFixed(3)),
      avg_hr: Math.round(act.average_heartrate),
      avg_pace_sec_km: Math.round(1000 / act.average_speed),
      distance_km: Number((act.distance / 1000).toFixed(1)),
    });
  }

  let deltaPct: number | null = null;
  if (points.length >= 6) {
    const split = Math.floor(points.length / 2);
    const earlyAvg =
      points.slice(0, split).reduce((s, p) => s + p.efficiency_factor, 0) / split;
    const recentAvg =
      points.slice(split).reduce((s, p) => s + p.efficiency_factor, 0) / (points.length - split);
    if (earlyAvg > 0) {
      deltaPct = Number((((recentAvg - earlyAvg) / earlyAvg) * 100).toFixed(1));
    }
  }

  return { points, deltaPct };
}

export function buildConsistencyHeatmap(
  activities: StravaActivitySummary[],
  days = 180,
): {
  heatmap: HeatmapDay[];
  longestStreakDays: number;
  activeDaysLast90d: number;
  currentStreakWeeks: number;
} {
  const byDay = new Map<
    string,
    { count: number; distKm: number; timeMin: number; load: number; sports: Set<string> }
  >();

  for (const act of activities) {
    const key = toIsoDay(act.start_date_local || act.start_date);
    const prev = byDay.get(key) ?? {
      count: 0,
      distKm: 0,
      timeMin: 0,
      load: 0,
      sports: new Set<string>(),
    };
    prev.count += 1;
    prev.distKm += act.distance / 1000;
    prev.timeMin += act.moving_time / 60;
    prev.load += computeActivityLoad(act);
    prev.sports.add(act.sport_type);
    byDay.set(key, prev);
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const heatmap: HeatmapDay[] = [];
  let currentRun = 0;
  let longestStreakDays = 0;
  let activeDaysLast90d = 0;

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(today.getTime() - offset * 24 * 3600 * 1000);
    const key = toIsoDay(d);
    const entry = byDay.get(key);
    const load = entry ? Math.round(entry.load) : 0;

    let level: 0 | 1 | 2 | 3 | 4 = 0;
    if (load > 0 && load < 45) {
      level = 1;
    } else if (load >= 45 && load < 85) {
      level = 2;
    } else if (load >= 85 && load < 130) {
      level = 3;
    } else if (load >= 130) {
      level = 4;
    }

    if (entry && entry.count > 0) {
      currentRun += 1;
      longestStreakDays = Math.max(longestStreakDays, currentRun);
      if (offset < 90) {
        activeDaysLast90d += 1;
      }
    } else {
      currentRun = 0;
    }

    heatmap.push({
      date: key,
      count: entry?.count ?? 0,
      distance_km: Number((entry?.distKm ?? 0).toFixed(1)),
      moving_time_min: Math.round(entry?.timeMin ?? 0),
      load,
      intensity_level: level,
      sports: entry ? Array.from(entry.sports) : [],
    });
  }

  // Count consecutive recent weeks with >= 2 training sessions
  let currentStreakWeeks = 0;
  for (let w = 0; w < 26; w += 1) {
    let sessionsInWeek = 0;
    for (let d = 0; d < 7; d += 1) {
      const idx = heatmap.length - 1 - (w * 7 + d);
      if (idx >= 0) {
        sessionsInWeek += heatmap[idx].count;
      }
    }
    if (sessionsInWeek >= 2) {
      currentStreakWeeks += 1;
    } else {
      break;
    }
  }

  return { heatmap, longestStreakDays, activeDaysLast90d, currentStreakWeeks };
}

export function computeBestEfforts(activities: StravaActivitySummary[]): BestEffort[] {
  const runs = activities.filter(
    (a) => (a.sport_type === 'Run' || a.sport_type === 'TrailRun') && a.average_speed > 1.5,
  );
  const rides = activities.filter((a) => a.sport_type === 'Ride' && a.distance >= 20000);

  const benchmarks: Array<{
    label: string;
    minDistanceM: number;
    targetDistanceM: number;
    pool: StravaActivitySummary[];
  }> = [
    { label: 'Fastest 5K Effort', minDistanceM: 5000, targetDistanceM: 5000, pool: runs },
    { label: 'Fastest 10K Effort', minDistanceM: 10000, targetDistanceM: 10000, pool: runs },
    { label: 'Fastest 15K+ Run', minDistanceM: 15000, targetDistanceM: 15000, pool: runs },
    { label: 'Fastest Half Marathon', minDistanceM: 21000, targetDistanceM: 21097, pool: runs },
    { label: 'Fastest 40K+ Ride', minDistanceM: 40000, targetDistanceM: 40000, pool: rides },
  ];

  const efforts: BestEffort[] = [];
  for (const bench of benchmarks) {
    const candidates = bench.pool.filter((a) => a.distance >= bench.minDistanceM);
    if (candidates.length === 0) {
      continue;
    }
    // Fastest average speed among qualifying activities
    const best = candidates.reduce((top, curr) =>
      curr.average_speed > top.average_speed ? curr : top,
    );
    const estTimeSec = Math.round(bench.targetDistanceM / best.average_speed);
    efforts.push({
      label: bench.label,
      distance_m: bench.targetDistanceM,
      time_sec: estTimeSec,
      pace_sec_per_km: Math.round(1000 / best.average_speed),
      activity_id: best.id,
      activity_name: best.name,
      date: toIsoDay(best.start_date_local || best.start_date),
      sport_type: best.sport_type,
    });
  }

  return efforts;
}
