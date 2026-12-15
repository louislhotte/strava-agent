import { config } from '../config.js';
import { logger } from '../logger.js';
import type { DailyLoadPoint, StravaActivitySummary } from '../types.js';

const CTL_TIME_CONSTANT = 42;
const ATL_TIME_CONSTANT = 7;

export function toIsoDay(dateInput: Date | string): string {
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) {
    const message = `Invalid date encountered in training load calculation: "${String(dateInput)}"`;
    logger.error(message);
    throw new Error(message);
  }
  return date.toISOString().slice(0, 10);
}

/**
 * Deterministic Banister TRIMP-based training load (normalized to a TSS-like ~0..250 scale).
 * Falls back to duration + elevation + speed weighted load when no heart-rate data is recorded.
 */
export function computeActivityLoad(activity: StravaActivitySummary): number {
  const durationMin = activity.moving_time / 60;
  if (durationMin <= 0) {
    return 0;
  }

  if (activity.average_heartrate !== null && activity.average_heartrate > 0) {
    const hrSpan = Math.max(40, config.athleteMaxHr - config.athleteRestingHr);
    const hrr = Math.min(1.05, Math.max(0.15, (activity.average_heartrate - config.athleteRestingHr) / hrSpan));
    const trimp = durationMin * hrr * 0.64 * Math.exp(1.92 * hrr);
    // Normalize so 60 min at ~82% HRR (~threshold) equals ~100 load points
    const normalized = trimp * 0.72;
    return Math.round(normalized);
  }

  // Fallback for activities without HR strap (e.g. pool swim or watch-less ride)
  const elevationBonus = (activity.total_elevation_gain / 100) * 4.5;
  const sportFactor =
    activity.sport_type === 'Run' || activity.sport_type === 'TrailRun'
      ? 1.15
      : activity.sport_type === 'Ride'
        ? 0.9
        : 0.85;
  return Math.round(durationMin * sportFactor + elevationBonus);
}

export function classifyAcwrZone(
  acwr: number,
): 'undertraining' | 'sweet_spot' | 'caution' | 'high_risk' {
  if (acwr < 0.8) {
    return 'undertraining';
  }
  if (acwr <= 1.3) {
    return 'sweet_spot';
  }
  if (acwr <= 1.5) {
    return 'caution';
  }
  return 'high_risk';
}

export function classifyFormStatus(
  tsb: number,
): 'fresh' | 'optimal' | 'productive_fatigue' | 'overreaching' {
  if (tsb >= 5) {
    return 'fresh';
  }
  if (tsb >= -10) {
    return 'optimal';
  }
  if (tsb >= -25) {
    return 'productive_fatigue';
  }
  return 'overreaching';
}

export function buildDailyLoadSeries(
  activities: StravaActivitySummary[],
  windowDays: number,
): DailyLoadPoint[] {
  const byDay = new Map<
    string,
    { load: number; distanceKm: number; movingMin: number; count: number }
  >();

  for (const act of activities) {
    const dayKey = toIsoDay(act.start_date_local || act.start_date);
    const prev = byDay.get(dayKey) ?? { load: 0, distanceKm: 0, movingMin: 0, count: 0 };
    prev.load += computeActivityLoad(act);
    prev.distanceKm += act.distance / 1000;
    prev.movingMin += act.moving_time / 60;
    prev.count += 1;
    byDay.set(dayKey, prev);
  }

  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  // Warm up EWMA over at least 180 days so CTL (42-day constant) stabilizes
  const totalSimDays = Math.max(180, windowDays);
  const fullSeries: DailyLoadPoint[] = [];

  let ctl = 28;
  let atl = 28;

  for (let offset = totalSimDays - 1; offset >= 0; offset -= 1) {
    const dayDate = new Date(today.getTime() - offset * 24 * 3600 * 1000);
    const dayKey = toIsoDay(dayDate);
    const entry = byDay.get(dayKey);
    const dailyLoad = entry ? entry.load : 0;

    ctl = ctl + (dailyLoad - ctl) / CTL_TIME_CONSTANT;
    atl = atl + (dailyLoad - atl) / ATL_TIME_CONSTANT;
    const tsb = ctl - atl;
    const acwr = atl / Math.max(ctl, 12);

    fullSeries.push({
      date: dayKey,
      load: Math.round(dailyLoad),
      ctl: Number(ctl.toFixed(1)),
      atl: Number(atl.toFixed(1)),
      tsb: Number(tsb.toFixed(1)),
      acwr: Number(acwr.toFixed(2)),
      distance_km: Number((entry?.distanceKm ?? 0).toFixed(2)),
      moving_time_min: Math.round(entry?.movingMin ?? 0),
      activities_count: entry?.count ?? 0,
    });
  }

  return fullSeries.slice(-windowDays);
}
