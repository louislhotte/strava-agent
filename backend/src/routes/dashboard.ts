import { Router, type NextFunction, type Request, type Response } from 'express';
import { buildCoachBrief } from '../analytics/brief.js';
import {
  buildConsistencyHeatmap,
  buildEfficiencyTrend,
  computeActivityEfficiencyFactor,
  computeAerobicDecoupling,
  computeBestEfforts,
} from '../analytics/efficiency.js';
import { generateActivityInsights, generateTrainingFeedback } from '../analytics/feedback.js';
import {
  buildDailyLoadSeries,
  classifyAcwrZone,
  classifyFormStatus,
  computeActivityLoad,
} from '../analytics/trainingLoad.js';
import {
  buildSportBreakdown,
  buildWeeklyVolumeSeries,
  computeAggregateZoneDistribution,
  computePolarizedRatios,
  computeZoneDistributionFromStreams,
} from '../analytics/zones.js';
import { demoProvider } from '../demo/provider.js';
import { logger } from '../logger.js';
import { stravaAuth } from '../strava/auth.js';
import { stravaClient, type LiveActivityDetailBundle } from '../strava/client.js';
import type {
  AnalyticsResponse,
  DashboardResponse,
  StravaActivityDetail,
  StravaActivitySummary,
  StravaAthlete,
  StravaAthleteStats,
} from '../types.js';

export const dashboardRouter = Router();

function parsePositiveIntQuery(raw: unknown, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw === null || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    const message = `Query parameter must be an integer between ${min} and ${max}, received "${String(raw)}"`;
    logger.error(message);
    throw new Error(message);
  }
  return parsed;
}

async function fetchAthleteAndActivities(daysForHistory = 180): Promise<{
  mode: 'demo' | 'live';
  athlete: StravaAthlete;
  stats: StravaAthleteStats;
  activities: StravaActivitySummary[];
}> {
  const mode = stravaAuth.getMode();
  if (mode === 'live') {
    const athlete = await stravaClient.getAthlete();
    const [stats, activities] = await Promise.all([
      stravaClient.getAthleteStats(athlete.id),
      stravaClient.getActivities(daysForHistory),
    ]);
    return { mode, athlete, stats, activities };
  }

  return {
    mode: 'demo',
    athlete: demoProvider.getAthlete(),
    stats: demoProvider.getStats(),
    activities: demoProvider.getActivities(daysForHistory),
  };
}

async function fetchActivityBundle(activityId: number): Promise<LiveActivityDetailBundle> {
  if (stravaAuth.getMode() === 'live') {
    return stravaClient.getActivityDetail(activityId);
  }
  return demoProvider.getActivityDetail(activityId);
}

dashboardRouter.get('/dashboard', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const windowDays = parsePositiveIntQuery(req.query.days, 90, 14, 365);
    const { mode, athlete, stats, activities } = await fetchAthleteAndActivities(
      Math.max(180, windowDays),
    );

    const cutoffMs = Date.now() - windowDays * 24 * 3600 * 1000;
    const windowActivities = activities.filter(
      (a) => new Date(a.start_date).getTime() >= cutoffMs,
    );

    const pmcSeries = buildDailyLoadSeries(activities, windowDays);
    const weeklyVolume = buildWeeklyVolumeSeries(activities, Math.min(20, Math.ceil(windowDays / 7)));
    const zoneDistribution = computeAggregateZoneDistribution(windowActivities);
    const sportBreakdown = buildSportBreakdown(windowActivities);
    const { deltaPct: efficiencyDeltaPct } = buildEfficiencyTrend(windowActivities);
    const { currentStreakWeeks } = buildConsistencyHeatmap(activities, 180);

    const feedback = generateTrainingFeedback({
      pmcSeries,
      weeklyVolume,
      zoneDistribution,
      efficiencyDeltaPct,
      currentStreakWeeks,
      recentActivities: windowActivities,
    });

    const latestPmc = pmcSeries[pmcSeries.length - 1] ?? {
      ctl: 0,
      atl: 0,
      tsb: 0,
      acwr: 0,
    };

    const last7Cutoff = Date.now() - 7 * 24 * 3600 * 1000;
    const prev7Cutoff = Date.now() - 14 * 24 * 3600 * 1000;
    const last7 = activities.filter((a) => new Date(a.start_date).getTime() >= last7Cutoff);
    const prev7 = activities.filter((a) => {
      const t = new Date(a.start_date).getTime();
      return t >= prev7Cutoff && t < last7Cutoff;
    });

    const weeklyDistKm = Number(last7.reduce((s, a) => s + a.distance / 1000, 0).toFixed(1));
    const prevWeekDistKm = prev7.reduce((s, a) => s + a.distance / 1000, 0);
    const weeklyDistDeltaPct =
      prevWeekDistKm > 2
        ? Number((((weeklyDistKm - prevWeekDistKm) / prevWeekDistKm) * 100).toFixed(1))
        : null;

    const polarized = computePolarizedRatios(zoneDistribution);

    const payload: DashboardResponse = {
      mode,
      generated_at: new Date().toISOString(),
      window_days: windowDays,
      athlete,
      stats,
      kpis: {
        weekly_distance_km: weeklyDistKm,
        weekly_distance_delta_pct: weeklyDistDeltaPct,
        weekly_time_hours: Number(
          (last7.reduce((s, a) => s + a.moving_time, 0) / 3600).toFixed(1),
        ),
        weekly_elevation_m: Math.round(
          last7.reduce((s, a) => s + a.total_elevation_gain, 0),
        ),
        weekly_activities: last7.length,
        current_ctl: latestPmc.ctl,
        current_atl: latestPmc.atl,
        current_tsb: latestPmc.tsb,
        current_acwr: latestPmc.acwr,
        acwr_zone: classifyAcwrZone(latestPmc.acwr),
        form_status: classifyFormStatus(latestPmc.tsb),
        current_streak_weeks: currentStreakWeeks,
        polarized_easy_pct: polarized.easyPct,
        polarized_moderate_pct: polarized.moderatePct,
        polarized_hard_pct: polarized.hardPct,
      },
      pmc_series: pmcSeries,
      weekly_volume: weeklyVolume,
      zone_distribution: zoneDistribution,
      sport_breakdown: sportBreakdown,
      feedback,
      recent_activities: windowActivities.slice(0, 12).map((a) => ({
        ...a,
        computed_load: computeActivityLoad(a),
      })),
      rate_limit: stravaAuth.getRateLimit(),
    };

    res.json(payload);
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/activities', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const windowDays = parsePositiveIntQuery(req.query.days, 180, 7, 365);
    const sportFilter = typeof req.query.sport === 'string' ? req.query.sport.trim() : 'All';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const { mode, activities } = await fetchAthleteAndActivities(windowDays);
    const filtered = activities
      .filter((a) => {
        if (sportFilter !== 'All' && sportFilter.length > 0 && a.sport_type !== sportFilter) {
          return false;
        }
        if (search.length > 0 && !a.name.toLowerCase().includes(search)) {
          return false;
        }
        return true;
      })
      .map((a) => ({
        ...a,
        computed_load: computeActivityLoad(a),
        efficiency_factor: computeActivityEfficiencyFactor(a),
      }));

    const availableSports = Array.from(new Set(activities.map((a) => a.sport_type))).sort();

    res.json({
      mode,
      total: filtered.length,
      available_sports: availableSports,
      activities: filtered,
    });
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/activities/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const activityId = Number(req.params.id);
    if (!Number.isInteger(activityId) || activityId <= 0) {
      const message = `Invalid activity ID "${String(req.params.id)}"`;
      logger.error(message);
      res.status(400).json({ error: 'InvalidActivityId', message });
      return;
    }

    const bundle = await fetchActivityBundle(activityId);
    const decouplingPct = computeAerobicDecoupling(bundle.streams);
    const zoneBreakdown = computeZoneDistributionFromStreams(bundle.streams);
    const insights = generateActivityInsights(bundle.activity, bundle.splitsMetric, decouplingPct);

    const detail: StravaActivityDetail = {
      ...bundle.activity,
      description: bundle.description,
      gear_name: bundle.gearName,
      splits_metric: bundle.splitsMetric,
      streams: bundle.streams,
      computed_load: computeActivityLoad(bundle.activity),
      efficiency_factor: computeActivityEfficiencyFactor(bundle.activity),
      aerobic_decoupling_pct: decouplingPct,
      zone_breakdown_sec: zoneBreakdown,
      activity_insights: insights,
    };

    res.json(detail);
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/analytics', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const windowDays = parsePositiveIntQuery(req.query.days, 180, 30, 365);
    const { mode, activities } = await fetchAthleteAndActivities(windowDays);

    const { points: efficiencyTrend, deltaPct: efficiencyDeltaPct } =
      buildEfficiencyTrend(activities);
    const { heatmap, longestStreakDays, activeDaysLast90d } = buildConsistencyHeatmap(
      activities,
      Math.min(180, windowDays),
    );
    const bestEfforts = computeBestEfforts(activities);
    const sportBreakdown = buildSportBreakdown(activities);
    const zoneDistribution = computeAggregateZoneDistribution(activities);

    const payload: AnalyticsResponse = {
      mode,
      generated_at: new Date().toISOString(),
      window_days: windowDays,
      efficiency_trend: efficiencyTrend,
      efficiency_delta_pct: efficiencyDeltaPct,
      heatmap,
      best_efforts: bestEfforts,
      sport_breakdown: sportBreakdown,
      zone_distribution: zoneDistribution,
      longest_streak_days: longestStreakDays,
      active_days_last_90d: activeDaysLast90d,
    };

    res.json(payload);
  } catch (err) {
    next(err);
  }
});

dashboardRouter.get('/coach-brief', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const windowDays = parsePositiveIntQuery(req.query.days, 30, 7, 180);
    const { mode, athlete, activities } = await fetchAthleteAndActivities(
      Math.max(180, windowDays),
    );

    const cutoffMs = Date.now() - windowDays * 24 * 3600 * 1000;
    const windowActivities = activities.filter(
      (a) => new Date(a.start_date).getTime() >= cutoffMs,
    );

    const pmcSeries = buildDailyLoadSeries(activities, windowDays);
    const weeklyVolume = buildWeeklyVolumeSeries(activities, Math.max(4, Math.ceil(windowDays / 7)));
    const zoneDistribution = computeAggregateZoneDistribution(windowActivities);
    const { deltaPct: efficiencyDeltaPct } = buildEfficiencyTrend(windowActivities);
    const { currentStreakWeeks } = buildConsistencyHeatmap(activities, 180);

    const feedback = generateTrainingFeedback({
      pmcSeries,
      weeklyVolume,
      zoneDistribution,
      efficiencyDeltaPct,
      currentStreakWeeks,
      recentActivities: windowActivities,
    });

    const brief = buildCoachBrief({
      mode,
      windowDays,
      athlete,
      activities: windowActivities,
      pmcSeries,
      weeklyVolume,
      zoneDistribution,
      efficiencyDeltaPct,
      feedback,
    });

    res.json(brief);
  } catch (err) {
    next(err);
  }
});

dashboardRouter.post('/sync', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    stravaClient.clearCache();
    const { mode, athlete, activities } = await fetchAthleteAndActivities(180);
    res.json({
      status: 'synced',
      mode,
      athlete: `${athlete.firstname} ${athlete.lastname}`,
      activities_loaded: activities.length,
      synced_at: new Date().toISOString(),
      rate_limit: stravaAuth.getRateLimit(),
    });
  } catch (err) {
    next(err);
  }
});
