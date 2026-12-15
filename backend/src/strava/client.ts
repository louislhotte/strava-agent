import { config } from '../config.js';
import { logger } from '../logger.js';
import type {
  ActivitySplit,
  ActivityStreamPoint,
  StravaActivitySummary,
  StravaAthlete,
  StravaAthleteStats,
} from '../types.js';
import { stravaAuth } from './auth.js';

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_ACTIVITY_PAGES = 15;
const ACTIVITIES_PER_PAGE = 100;

export class StravaApiError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'StravaApiError';
    this.statusCode = statusCode;
  }
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface RawStravaDetailedActivity extends StravaActivitySummary {
  description?: string | null;
  gear?: { name?: string | null } | null;
  splits_metric?: ActivitySplit[];
}

interface RawStravaStreamSet {
  time?: { data: number[] };
  distance?: { data: number[] };
  altitude?: { data: number[] };
  heartrate?: { data: number[] };
  velocity_smooth?: { data: number[] };
  grade_smooth?: { data: number[] };
}

export interface LiveActivityDetailBundle {
  activity: StravaActivitySummary;
  description: string | null;
  gearName: string | null;
  splitsMetric: ActivitySplit[];
  streams: ActivityStreamPoint[];
}

class StravaApiClient {
  private cache = new Map<string, CacheEntry<unknown>>();

  public clearCache(): void {
    this.cache.clear();
    logger.info('Cleared in-memory Strava API cache');
  }

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) {
      return null;
    }
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached<T>(key: string, value: T): void {
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
  }

  private async request<T>(path: string, query?: Record<string, string | number>): Promise<T> {
    const token = await stravaAuth.getValidAccessToken();
    const url = new URL(`${config.stravaApiBaseUrl}${path}`);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, String(v));
      }
    }

    const response = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    stravaAuth.updateRateLimit(response.headers);

    if (!response.ok) {
      const body = await response.text();
      const message = `Strava API request failed for ${path} (${response.status}): ${body}`;
      logger.error(message, { path, status: response.status });
      throw new StravaApiError(message, response.status);
    }

    return (await response.json()) as T;
  }

  public async getAthlete(): Promise<StravaAthlete> {
    const cacheKey = 'athlete';
    const cached = this.getCached<StravaAthlete>(cacheKey);
    if (cached) {
      return cached;
    }

    const raw = await this.request<StravaAthlete>('/athlete');
    const normalized: StravaAthlete = {
      id: raw.id,
      username: raw.username ?? 'athlete',
      firstname: raw.firstname ?? 'Strava',
      lastname: raw.lastname ?? 'Athlete',
      city: raw.city ?? 'Unknown',
      country: raw.country ?? 'Unknown',
      profile_medium: raw.profile_medium ?? null,
      weight: raw.weight ?? null,
      ftp: raw.ftp ?? null,
    };

    this.setCached(cacheKey, normalized);
    stravaAuth.markSynced(normalized);
    return normalized;
  }

  public async getAthleteStats(athleteId: number): Promise<StravaAthleteStats> {
    const cacheKey = `stats:${athleteId}`;
    const cached = this.getCached<StravaAthleteStats>(cacheKey);
    if (cached) {
      return cached;
    }

    const stats = await this.request<StravaAthleteStats>(`/athletes/${athleteId}/stats`);
    this.setCached(cacheKey, stats);
    return stats;
  }

  public async getActivities(daysBack = 180): Promise<StravaActivitySummary[]> {
    const cacheKey = `activities:${daysBack}`;
    const cached = this.getCached<StravaActivitySummary[]>(cacheKey);
    if (cached) {
      return cached;
    }

    const afterEpoch = Math.floor((Date.now() - daysBack * 24 * 3600 * 1000) / 1000);
    const collected: StravaActivitySummary[] = [];
    const seenIds = new Set<number>();

    for (let page = 1; page <= MAX_ACTIVITY_PAGES; page += 1) {
      if (page > 5) {
        logger.warning('Fetching high page count from Strava /athlete/activities', {
          page,
          collectedCount: collected.length,
        });
      }

      const batch = await this.request<StravaActivitySummary[]>('/athlete/activities', {
        after: afterEpoch,
        per_page: ACTIVITIES_PER_PAGE,
        page,
      });

      if (batch.length === 0) {
        break;
      }

      let addedOnPage = 0;
      for (const item of batch) {
        if (seenIds.has(item.id)) {
          logger.warning('Encountered duplicate activity ID while paginating Strava API', {
            activityId: item.id,
            page,
          });
          continue;
        }
        seenIds.add(item.id);
        collected.push({
          ...item,
          sport_type: item.sport_type ?? item.type,
          average_heartrate: item.average_heartrate ?? null,
          max_heartrate: item.max_heartrate ?? null,
          average_cadence: item.average_cadence ?? null,
          average_watts: item.average_watts ?? null,
          suffer_score: item.suffer_score ?? null,
          calories: item.calories ?? null,
          workout_type: item.workout_type ?? null,
          map: {
            id: item.map?.id ?? String(item.id),
            summary_polyline: item.map?.summary_polyline ?? null,
          },
        });
        addedOnPage += 1;
      }

      if (addedOnPage === 0) {
        logger.warning('Stopping Strava activity pagination after page with zero new records', {
          page,
        });
        break;
      }

      if (batch.length < ACTIVITIES_PER_PAGE) {
        break;
      }

      if (page === MAX_ACTIVITY_PAGES) {
        logger.warning('Reached MAX_ACTIVITY_PAGES cap while paginating Strava activities', {
          maxPages: MAX_ACTIVITY_PAGES,
          collectedCount: collected.length,
        });
      }
    }

    collected.sort(
      (a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime(),
    );

    this.setCached(cacheKey, collected);
    stravaAuth.markSynced();
    return collected;
  }

  public async getActivityDetail(activityId: number): Promise<LiveActivityDetailBundle> {
    const cacheKey = `activity:${activityId}`;
    const cached = this.getCached<LiveActivityDetailBundle>(cacheKey);
    if (cached) {
      return cached;
    }

    const [detail, rawStreams] = await Promise.all([
      this.request<RawStravaDetailedActivity>(`/activities/${activityId}`),
      this.request<RawStravaStreamSet>(`/activities/${activityId}/streams`, {
        keys: 'time,distance,altitude,heartrate,velocity_smooth,grade_smooth',
        key_by_type: 'true',
      }),
    ]);

    const streams = this.normalizeStreams(rawStreams);

    const bundle: LiveActivityDetailBundle = {
      activity: {
        ...detail,
        sport_type: detail.sport_type ?? detail.type,
        average_heartrate: detail.average_heartrate ?? null,
        max_heartrate: detail.max_heartrate ?? null,
        average_cadence: detail.average_cadence ?? null,
        average_watts: detail.average_watts ?? null,
        suffer_score: detail.suffer_score ?? null,
        calories: detail.calories ?? null,
        workout_type: detail.workout_type ?? null,
        map: {
          id: detail.map?.id ?? String(detail.id),
          summary_polyline: detail.map?.summary_polyline ?? null,
        },
      },
      description: detail.description ?? null,
      gearName: detail.gear?.name ?? null,
      splitsMetric: detail.splits_metric ?? [],
      streams,
    };

    this.setCached(cacheKey, bundle);
    return bundle;
  }

  private normalizeStreams(raw: RawStravaStreamSet): ActivityStreamPoint[] {
    const timeArr = raw.time?.data ?? [];
    const distArr = raw.distance?.data ?? [];
    const altArr = raw.altitude?.data ?? [];
    const hrArr = raw.heartrate?.data ?? [];
    const velArr = raw.velocity_smooth?.data ?? [];
    const gradeArr = raw.grade_smooth?.data ?? [];

    const totalPoints = Math.min(timeArr.length, distArr.length);
    if (totalPoints === 0) {
      return [];
    }

    // Downsample evenly to <= 120 points for fast deterministic rendering
    const step = Math.max(1, Math.floor(totalPoints / 120));
    const points: ActivityStreamPoint[] = [];

    for (let i = 0; i < totalPoints; i += step) {
      const velocity = velArr[i] ?? 0;
      const paceSecPerKm = velocity > 0.4 ? Math.round(1000 / velocity) : null;
      points.push({
        distance_km: Number(((distArr[i] ?? 0) / 1000).toFixed(2)),
        time_sec: timeArr[i] ?? 0,
        altitude_m: Number((altArr[i] ?? 0).toFixed(1)),
        heartrate: hrArr[i] !== undefined ? Math.round(hrArr[i]) : null,
        velocity_mps: Number(velocity.toFixed(2)),
        pace_sec_per_km: paceSecPerKm,
        grade_percent: Number((gradeArr[i] ?? 0).toFixed(1)),
      });
    }

    return points;
  }
}

export const stravaClient = new StravaApiClient();
