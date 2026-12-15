import { config } from '../config.js';
import type {
  ActivityStreamPoint,
  SportBreakdownItem,
  StravaActivitySummary,
  WeeklyVolumePoint,
  ZoneTimeBreakdown,
} from '../types.js';
import { computeActivityLoad, toIsoDay } from './trainingLoad.js';

interface ZoneSpec {
  zone: string;
  label: string;
  minFrac: number;
  maxFrac: number;
  color: string;
}

const ZONE_SPECS: ZoneSpec[] = [
  { zone: 'Z1', label: 'Recovery', minFrac: 0.0, maxFrac: 0.68, color: '#94a3b8' },
  { zone: 'Z2', label: 'Aerobic Base', minFrac: 0.68, maxFrac: 0.78, color: '#3b82f6' },
  { zone: 'Z3', label: 'Tempo / Grey', minFrac: 0.78, maxFrac: 0.85, color: '#10b981' },
  { zone: 'Z4', label: 'Threshold', minFrac: 0.85, maxFrac: 0.92, color: '#f59e0b' },
  { zone: 'Z5', label: 'VO2max', minFrac: 0.92, maxFrac: 1.1, color: '#ef4444' },
];

export function getHrZoneBounds(): Array<{
  zone: string;
  label: string;
  min_hr: number;
  max_hr: number;
  color: string;
}> {
  const maxHr = config.athleteMaxHr;
  return ZONE_SPECS.map((spec) => ({
    zone: spec.zone,
    label: spec.label,
    min_hr: Math.round(maxHr * spec.minFrac),
    max_hr: Math.round(maxHr * Math.min(spec.maxFrac, 1.0)),
    color: spec.color,
  }));
}

function classifyHrToZoneIndex(hr: number): number {
  const frac = hr / config.athleteMaxHr;
  for (let i = 0; i < ZONE_SPECS.length; i += 1) {
    if (frac < ZONE_SPECS[i].maxFrac) {
      return i;
    }
  }
  return ZONE_SPECS.length - 1;
}

export function computeZoneDistributionFromStreams(
  streams: ActivityStreamPoint[],
): ZoneTimeBreakdown[] {
  const bounds = getHrZoneBounds();
  const buckets = [0, 0, 0, 0, 0];

  for (let i = 1; i < streams.length; i += 1) {
    const prev = streams[i - 1];
    const curr = streams[i];
    const dt = Math.max(0, curr.time_sec - prev.time_sec);
    if (curr.heartrate !== null && dt > 0) {
      buckets[classifyHrToZoneIndex(curr.heartrate)] += dt;
    }
  }

  const totalSec = buckets.reduce((sum, s) => sum + s, 0);
  return bounds.map((b, idx) => ({
    ...b,
    seconds: Math.round(buckets[idx]),
    percentage: totalSec > 0 ? Number(((buckets[idx] / totalSec) * 100).toFixed(1)) : 0,
  }));
}

/**
 * Estimates HR zone time distribution across a collection of summary activities
 * using average HR, max HR, and workout intensity spread.
 */
export function computeAggregateZoneDistribution(
  activities: StravaActivitySummary[],
): ZoneTimeBreakdown[] {
  const bounds = getHrZoneBounds();
  const buckets = [0, 0, 0, 0, 0];

  for (const act of activities) {
    if (act.average_heartrate === null || act.moving_time <= 0) {
      continue;
    }
    const primaryIdx = classifyHrToZoneIndex(act.average_heartrate);
    const dur = act.moving_time;

    // Distribute duration realistically around the average HR zone (warmup/cooldown tails)
    buckets[primaryIdx] += dur * 0.68;
    if (primaryIdx > 0) {
      buckets[primaryIdx - 1] += dur * 0.22;
    } else {
      buckets[primaryIdx] += dur * 0.22;
    }
    if (primaryIdx < buckets.length - 1) {
      buckets[primaryIdx + 1] += dur * 0.1;
    } else {
      buckets[primaryIdx] += dur * 0.1;
    }
  }

  const totalSec = buckets.reduce((sum, s) => sum + s, 0);
  return bounds.map((b, idx) => ({
    ...b,
    seconds: Math.round(buckets[idx]),
    percentage: totalSec > 0 ? Number(((buckets[idx] / totalSec) * 100).toFixed(1)) : 0,
  }));
}

export function computePolarizedRatios(zones: ZoneTimeBreakdown[]): {
  easyPct: number;
  moderatePct: number;
  hardPct: number;
} {
  const easy = (zones[0]?.percentage ?? 0) + (zones[1]?.percentage ?? 0);
  const moderate = zones[2]?.percentage ?? 0;
  const hard = (zones[3]?.percentage ?? 0) + (zones[4]?.percentage ?? 0);
  return {
    easyPct: Number(easy.toFixed(1)),
    moderatePct: Number(moderate.toFixed(1)),
    hardPct: Number(hard.toFixed(1)),
  };
}

function getMondayStart(dateInput: Date | string): Date {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : new Date(dateInput.getTime());
  d.setUTCHours(0, 0, 0, 0);
  const day = d.getUTCDay(); // 0=Sun .. 6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diffToMonday);
  return d;
}

export function buildWeeklyVolumeSeries(
  activities: StravaActivitySummary[],
  weeksCount = 12,
): WeeklyVolumePoint[] {
  const currentWeekMonday = getMondayStart(new Date());
  const weeksMap = new Map<
    string,
    {
      weekStart: string;
      weekLabel: string;
      totalDistKm: number;
      totalTimeSec: number;
      totalElevM: number;
      totalLoad: number;
      count: number;
      bySportKm: Record<string, number>;
    }
  >();

  const orderedKeys: string[] = [];
  for (let w = weeksCount - 1; w >= 0; w -= 1) {
    const monday = new Date(currentWeekMonday.getTime() - w * 7 * 24 * 3600 * 1000);
    const key = toIsoDay(monday);
    const label = monday.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    orderedKeys.push(key);
    weeksMap.set(key, {
      weekStart: key,
      weekLabel: label,
      totalDistKm: 0,
      totalTimeSec: 0,
      totalElevM: 0,
      totalLoad: 0,
      count: 0,
      bySportKm: {},
    });
  }

  for (const act of activities) {
    const mondayKey = toIsoDay(getMondayStart(act.start_date_local || act.start_date));
    const bucket = weeksMap.get(mondayKey);
    if (!bucket) {
      continue;
    }
    const km = act.distance / 1000;
    bucket.totalDistKm += km;
    bucket.totalTimeSec += act.moving_time;
    bucket.totalElevM += act.total_elevation_gain;
    bucket.totalLoad += computeActivityLoad(act);
    bucket.count += 1;
    bucket.bySportKm[act.sport_type] = Number(
      ((bucket.bySportKm[act.sport_type] ?? 0) + km).toFixed(1),
    );
  }

  const result: WeeklyVolumePoint[] = [];
  for (let i = 0; i < orderedKeys.length; i += 1) {
    const bucket = weeksMap.get(orderedKeys[i]);
    if (!bucket) {
      continue;
    }
    const prev = i > 0 ? result[i - 1] : null;
    const rampPct =
      prev && prev.total_distance_km > 5
        ? Number((((bucket.totalDistKm - prev.total_distance_km) / prev.total_distance_km) * 100).toFixed(1))
        : null;

    result.push({
      week_start: bucket.weekStart,
      week_label: bucket.weekLabel,
      total_distance_km: Number(bucket.totalDistKm.toFixed(1)),
      total_time_hours: Number((bucket.totalTimeSec / 3600).toFixed(2)),
      total_elevation_m: Math.round(bucket.totalElevM),
      total_load: Math.round(bucket.totalLoad),
      activity_count: bucket.count,
      by_sport_km: bucket.bySportKm,
      ramp_rate_pct: rampPct,
    });
  }

  return result;
}

export function buildSportBreakdown(activities: StravaActivitySummary[]): SportBreakdownItem[] {
  const bySport = new Map<
    string,
    { count: number; distanceKm: number; timeSec: number; elevM: number; load: number }
  >();

  let grandTotalTime = 0;
  for (const act of activities) {
    const sport = act.sport_type || act.type;
    const prev = bySport.get(sport) ?? {
      count: 0,
      distanceKm: 0,
      timeSec: 0,
      elevM: 0,
      load: 0,
    };
    prev.count += 1;
    prev.distanceKm += act.distance / 1000;
    prev.timeSec += act.moving_time;
    prev.elevM += act.total_elevation_gain;
    prev.load += computeActivityLoad(act);
    grandTotalTime += act.moving_time;
    bySport.set(sport, prev);
  }

  return Array.from(bySport.entries())
    .map(([sport_type, data]) => ({
      sport_type,
      count: data.count,
      distance_km: Number(data.distanceKm.toFixed(1)),
      moving_time_hours: Number((data.timeSec / 3600).toFixed(1)),
      elevation_m: Math.round(data.elevM),
      total_load: Math.round(data.load),
      share_pct:
        grandTotalTime > 0 ? Number(((data.timeSec / grandTotalTime) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.moving_time_hours - a.moving_time_hours);
}
