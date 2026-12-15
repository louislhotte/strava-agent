import type {
  ActivitySplit,
  ActivityStreamPoint,
  StravaActivitySummary,
  StravaAthlete,
  StravaAthleteStats,
  StravaTotals,
} from '../types.js';
import type { LiveActivityDetailBundle } from '../strava/client.js';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function encodePolyline(coords: Array<[number, number]>): string {
  let result = '';
  let prevLat = 0;
  let prevLng = 0;

  const encodeValue = (value: number): string => {
    let v = value < 0 ? ~(value << 1) : value << 1;
    let chunk = '';
    while (v >= 0x20) {
      chunk += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    chunk += String.fromCharCode(v + 63);
    return chunk;
  };

  for (const [lat, lng] of coords) {
    const e5Lat = Math.round(lat * 1e5);
    const e5Lng = Math.round(lng * 1e5);
    result += encodeValue(e5Lat - prevLat);
    result += encodeValue(e5Lng - prevLng);
    prevLat = e5Lat;
    prevLng = e5Lng;
  }
  return result;
}

const ROUTE_SHAPES: Record<string, Array<[number, number]>> = {
  seine_loop: [
    [48.8566, 2.3522],
    [48.8589, 2.3412],
    [48.8615, 2.3264],
    [48.8641, 2.3095],
    [48.8628, 2.2932],
    [48.8561, 2.2945],
    [48.8529, 2.3121],
    [48.8511, 2.3318],
    [48.8535, 2.3471],
    [48.8566, 2.3522],
  ],
  bois_boulogne: [
    [48.8634, 2.2642],
    [48.8712, 2.2564],
    [48.8748, 2.2412],
    [48.8682, 2.2311],
    [48.8564, 2.2345],
    [48.8501, 2.2492],
    [48.8548, 2.2618],
    [48.8634, 2.2642],
  ],
  buttes_chaumont: [
    [48.8809, 2.3828],
    [48.8842, 2.3885],
    [48.8819, 2.3951],
    [48.8768, 2.3912],
    [48.8752, 2.3821],
    [48.8781, 2.3765],
    [48.8825, 2.3788],
    [48.8809, 2.3828],
  ],
  chevreuse_ride: [
    [48.7891, 2.1312],
    [48.7582, 2.0941],
    [48.7124, 2.0412],
    [48.6851, 2.0085],
    [48.6725, 1.9642],
    [48.6982, 1.9481],
    [48.7321, 1.9812],
    [48.7655, 2.0485],
    [48.7842, 2.0982],
    [48.7891, 2.1312],
  ],
  meudon_trail: [
    [48.8021, 2.2141],
    [48.7955, 2.2012],
    [48.7894, 2.1895],
    [48.7842, 2.1988],
    [48.7885, 2.2155],
    [48.7962, 2.2261],
    [48.8041, 2.2225],
    [48.8021, 2.2141],
  ],
};

const ENCODED_ROUTES: Record<string, string> = Object.fromEntries(
  Object.entries(ROUTE_SHAPES).map(([key, coords]) => [key, encodePolyline(coords)]),
);

interface DemoWorkoutTemplate {
  name: string;
  sport_type: 'Run' | 'Ride' | 'TrailRun' | 'Swim';
  routeKey: keyof typeof ROUTE_SHAPES | null;
  baseDistanceKm: number;
  baseSpeedMps: number;
  baseHr: number;
  elevationPerKm: number;
  intensity: 'easy' | 'tempo' | 'intervals' | 'long' | 'recovery';
  gearName: string;
  description: string;
}

const RUN_TEMPLATES: DemoWorkoutTemplate[] = [
  {
    name: 'Morning Easy Aerobic Run — Seine Quays',
    sport_type: 'Run',
    routeKey: 'seine_loop',
    baseDistanceKm: 10.2,
    baseSpeedMps: 3.35,
    baseHr: 143,
    elevationPerKm: 6,
    intensity: 'easy',
    gearName: 'ASICS Superblast 2',
    description: 'Relaxed Z2 aerobic miles along the Seine. Kept cadence smooth and nose-breathing on flats.',
  },
  {
    name: 'Threshold Cruise Intervals (4 x 2km)',
    sport_type: 'Run',
    routeKey: 'bois_boulogne',
    baseDistanceKm: 13.4,
    baseSpeedMps: 3.92,
    baseHr: 171,
    elevationPerKm: 8,
    intensity: 'tempo',
    gearName: 'Nike Vaporfly 3',
    description: '2km warmup, 4x2km at lactate threshold (~4:05/km) with 90s jog recoveries, 2km cooldown.',
  },
  {
    name: 'Track VO2max Repeats (6 x 1000m)',
    sport_type: 'Run',
    routeKey: 'buttes_chaumont',
    baseDistanceKm: 11.2,
    baseSpeedMps: 4.08,
    baseHr: 177,
    elevationPerKm: 12,
    intensity: 'intervals',
    gearName: 'Nike Vaporfly 3',
    description: 'Sharp 1k repeats targeting VO2max ceiling. Solid leg turnover on reps 4-6.',
  },
  {
    name: 'Sunday Long Aerobic Progression',
    sport_type: 'Run',
    routeKey: 'bois_boulogne',
    baseDistanceKm: 21.6,
    baseSpeedMps: 3.55,
    baseHr: 152,
    elevationPerKm: 9,
    intensity: 'long',
    gearName: 'ASICS Superblast 2',
    description: 'Steady endurance long run with final 5km closing down near marathon pace.',
  },
  {
    name: 'Recovery Shakeout Jog',
    sport_type: 'Run',
    routeKey: 'seine_loop',
    baseDistanceKm: 6.8,
    baseSpeedMps: 3.12,
    baseHr: 134,
    elevationPerKm: 5,
    intensity: 'recovery',
    gearName: 'New Balance 1080v14',
    description: 'Easy recovery flush keeping heart rate firmly in Zone 1–2.',
  },
];

const TRAIL_TEMPLATE: DemoWorkoutTemplate = {
  name: 'Forêt de Meudon Rolling Trail',
  sport_type: 'TrailRun',
  routeKey: 'meudon_trail',
  baseDistanceKm: 15.8,
  baseSpeedMps: 3.05,
  baseHr: 156,
  elevationPerKm: 27,
  intensity: 'long',
  gearName: 'Salomon S/Lab Genesis',
  description: 'Singletrack hills and technical climbs through Meudon forest.',
};

const RIDE_TEMPLATES: DemoWorkoutTemplate[] = [
  {
    name: 'Vallée de Chevreuse Endurance Ride',
    sport_type: 'Ride',
    routeKey: 'chevreuse_ride',
    baseDistanceKm: 68.5,
    baseSpeedMps: 8.35,
    baseHr: 146,
    elevationPerKm: 11,
    intensity: 'easy',
    gearName: 'Canyon Ultimate CF SL 8',
    description: 'Aerobic base miles through Chevreuse rolling hills. Steady 215W average.',
  },
  {
    name: 'Sweet-Spot Tempo Loop — Longchamp',
    sport_type: 'Ride',
    routeKey: 'bois_boulogne',
    baseDistanceKm: 44.0,
    baseSpeedMps: 9.25,
    baseHr: 162,
    elevationPerKm: 6,
    intensity: 'tempo',
    gearName: 'Canyon Ultimate CF SL 8',
    description: '3x15min sweet-spot blocks on the Longchamp ring at 88-92% FTP.',
  },
];

const SWIM_TEMPLATE: DemoWorkoutTemplate = {
  name: 'Pool Aerobic Technique & Pull Sets',
  sport_type: 'Swim',
  routeKey: null,
  baseDistanceKm: 2.2,
  baseSpeedMps: 0.92,
  baseHr: 136,
  elevationPerKm: 0,
  intensity: 'recovery',
  gearName: 'Arena Cobra Ultra',
  description: '400m warmup, 8x200m aerobic freestyle on 3:45, 200m easy cooldown.',
};

export const DEMO_ATHLETE: StravaAthlete = {
  id: 96586510,
  username: 'louislhotte',
  firstname: 'Louis',
  lastname: 'Lhotte',
  city: 'Paris',
  country: 'France',
  profile_medium: null,
  weight: 71.5,
  ftp: 265,
};

interface GeneratedDemoDataset {
  activities: StravaActivitySummary[];
  detailById: Map<number, LiveActivityDetailBundle>;
  stats: StravaAthleteStats;
}

function buildDemoDataset(): GeneratedDemoDataset {
  const rand = createSeededRandom(20261215);
  const now = new Date();
  now.setHours(8, 30, 0, 0);

  const activities: StravaActivitySummary[] = [];
  const detailById = new Map<number, LiveActivityDetailBundle>();
  const totalDays = 180;
  let nextId = 1350000100;

  for (let daysAgo = totalDays; daysAgo >= 0; daysAgo -= 1) {
    const date = new Date(now.getTime() - daysAgo * 24 * 3600 * 1000);
    const dayOfWeek = date.getDay(); // 0=Sun .. 6=Sat
    const progress = (totalDays - daysAgo) / totalDays; // 0 -> 1 over 6 months

    // Create a realistic training mesocycle: 3-week build, 1-week deload, plus slight build surge in the last 10 days
    const weekIdx = Math.floor((totalDays - daysAgo) / 7);
    const isDeloadWeek = weekIdx % 4 === 3 && daysAgo > 14;
    const recentBuildBoost = daysAgo <= 12 ? 1.14 : 1.0;
    const volumeScale = (isDeloadWeek ? 0.72 : 0.9 + progress * 0.22) * recentBuildBoost;

    // Fitness improves steadily over 6 months: faster speed at slightly lower HR
    const fitnessSpeedGain = 1 + progress * 0.055;
    const fitnessHrDrop = Math.round(progress * 4);

    let template: DemoWorkoutTemplate | null = null;
    if (dayOfWeek === 1) {
      // Monday: rest or occasional swim
      template = rand() < 0.35 ? SWIM_TEMPLATE : null;
    } else if (dayOfWeek === 2) {
      // Tuesday: quality session (threshold or VO2 intervals)
      template = rand() < 0.55 ? RUN_TEMPLATES[1] : RUN_TEMPLATES[2];
    } else if (dayOfWeek === 3) {
      // Wednesday: easy run
      template = rand() < 0.85 ? RUN_TEMPLATES[0] : RUN_TEMPLATES[4];
    } else if (dayOfWeek === 4) {
      // Thursday: tempo ride or easy run
      template = rand() < 0.45 ? RIDE_TEMPLATES[1] : RUN_TEMPLATES[0];
    } else if (dayOfWeek === 5) {
      // Friday: recovery jog or rest
      template = rand() < 0.55 ? RUN_TEMPLATES[4] : null;
    } else if (dayOfWeek === 6) {
      // Saturday: endurance ride or trail run
      template = rand() < 0.58 ? RIDE_TEMPLATES[0] : TRAIL_TEMPLATE;
    } else if (dayOfWeek === 0) {
      // Sunday: long run
      template = RUN_TEMPLATES[3];
    }

    if (!template) {
      continue;
    }

    // Occasional missed day for realistic human consistency
    if (daysAgo > 7 && rand() < 0.11) {
      continue;
    }

    const jitterDist = 0.92 + rand() * 0.16;
    const jitterSpeed = 0.97 + rand() * 0.06;
    const distanceKm = Number((template.baseDistanceKm * volumeScale * jitterDist).toFixed(2));
    const distanceM = Math.round(distanceKm * 1000);
    const avgSpeed = Number((template.baseSpeedMps * fitnessSpeedGain * jitterSpeed).toFixed(3));
    const movingTimeSec = Math.max(600, Math.round(distanceM / avgSpeed));
    const elapsedTimeSec = Math.round(movingTimeSec * (1.02 + rand() * 0.05));
    const elevationGain = Math.round(distanceKm * template.elevationPerKm * (0.85 + rand() * 0.3));
    const avgHr = Math.min(
      186,
      Math.max(122, Math.round(template.baseHr - fitnessHrDrop + (rand() * 6 - 3))),
    );
    const maxHr = Math.min(194, avgHr + (template.intensity === 'intervals' ? 18 : 11));
    const avgWatts =
      template.sport_type === 'Ride'
        ? Math.round(195 + (template.intensity === 'tempo' ? 35 : 0) + progress * 16 + rand() * 14)
        : null;
    const avgCadence =
      template.sport_type === 'Run' || template.sport_type === 'TrailRun'
        ? Number((84 + rand() * 5).toFixed(1))
        : template.sport_type === 'Ride'
          ? Number((86 + rand() * 6).toFixed(1))
          : null;

    const intensityFactor =
      template.intensity === 'intervals'
        ? 1.55
        : template.intensity === 'tempo'
          ? 1.35
          : template.intensity === 'long'
            ? 1.05
            : 0.75;
    const sufferScore = Math.round((movingTimeSec / 60) * intensityFactor * (avgHr / 150));

    const startHour = dayOfWeek === 0 || dayOfWeek === 6 ? 8 : 7;
    date.setHours(startHour, Math.floor(rand() * 45), 0, 0);
    const isoDate = date.toISOString();

    const id = nextId;
    nextId += 1;

    const summary: StravaActivitySummary = {
      id,
      name: template.name,
      sport_type: template.sport_type,
      type: template.sport_type === 'TrailRun' ? 'Run' : template.sport_type,
      start_date: isoDate,
      start_date_local: isoDate,
      distance: distanceM,
      moving_time: movingTimeSec,
      elapsed_time: elapsedTimeSec,
      total_elevation_gain: elevationGain,
      average_speed: avgSpeed,
      max_speed: Number((avgSpeed * (template.intensity === 'intervals' ? 1.38 : 1.18)).toFixed(3)),
      average_heartrate: avgHr,
      max_heartrate: maxHr,
      average_cadence: avgCadence,
      average_watts: avgWatts,
      suffer_score: sufferScore,
      calories: Math.round((movingTimeSec / 60) * (template.sport_type === 'Ride' ? 10.5 : 12.2)),
      kudos_count: Math.floor(4 + rand() * 19),
      achievement_count: template.intensity === 'tempo' || template.intensity === 'intervals' ? Math.floor(1 + rand() * 4) : Math.floor(rand() * 2),
      workout_type: template.intensity === 'intervals' || template.intensity === 'tempo' ? 3 : template.intensity === 'long' ? 2 : 0,
      map: {
        id: `a${id}`,
        summary_polyline: template.routeKey ? ENCODED_ROUTES[template.routeKey] : null,
      },
    };

    const { splits, streams } = generateSplitsAndStreams(summary, template, rand);
    activities.push(summary);
    detailById.set(id, {
      activity: summary,
      description: template.description,
      gearName: template.gearName,
      splitsMetric: splits,
      streams,
    });
  }

  activities.sort((a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime());

  const stats = computeAthleteStats(activities);
  return { activities, detailById, stats };
}

function generateSplitsAndStreams(
  activity: StravaActivitySummary,
  template: DemoWorkoutTemplate,
  rand: () => number,
): { splits: ActivitySplit[]; streams: ActivityStreamPoint[] } {
  const totalKm = activity.distance / 1000;
  const fullKms = Math.max(1, Math.min(45, Math.ceil(totalKm)));
  const splits: ActivitySplit[] = [];
  const avgHr = activity.average_heartrate ?? 148;

  for (let km = 1; km <= fullKms; km += 1) {
    const frac = km / fullKms;
    const splitDist = km === fullKms ? Math.max(200, activity.distance - (fullKms - 1) * 1000) : 1000;

    let speedMod = 1.0;
    let hrMod = 0;

    if (template.intensity === 'intervals') {
      const isHardRep = km >= 3 && km <= fullKms - 2 && km % 2 === 1;
      speedMod = isHardRep ? 1.15 : 0.88;
      hrMod = isHardRep ? 12 : -10;
    } else if (template.intensity === 'tempo') {
      const isTempoBlock = km >= 3 && km <= fullKms - 2;
      speedMod = isTempoBlock ? 1.08 : 0.9;
      hrMod = isTempoBlock ? 8 : -11;
    } else if (template.intensity === 'long') {
      // Negative split finish + realistic mild cardiac drift
      speedMod = 0.96 + frac * 0.08;
      hrMod = Math.round((frac - 0.5) * 11);
    } else {
      speedMod = 0.97 + rand() * 0.06;
      hrMod = Math.round((frac - 0.5) * 6);
    }

    const splitSpeed = Number((activity.average_speed * speedMod).toFixed(3));
    const splitMovingSec = Math.max(60, Math.round(splitDist / splitSpeed));
    const elevDiff = Number(
      (((rand() - 0.45) * 2 * (activity.total_elevation_gain / fullKms))).toFixed(1),
    );
    const splitHr = Math.min(192, Math.max(118, Math.round(avgHr + hrMod + (rand() * 4 - 2))));

    splits.push({
      split: km,
      distance: Math.round(splitDist),
      elapsed_time: splitMovingSec + Math.round(rand() * 6),
      moving_time: splitMovingSec,
      elevation_difference: elevDiff,
      average_speed: splitSpeed,
      average_heartrate: splitHr,
      pace_zone: splitHr >= 175 ? 5 : splitHr >= 164 ? 4 : splitHr >= 152 ? 3 : splitHr >= 138 ? 2 : 1,
    });
  }

  const streamCount = 60;
  const streams: ActivityStreamPoint[] = [];
  let altitude = 38;

  for (let i = 0; i < streamCount; i += 1) {
    const frac = i / (streamCount - 1);
    const distKm = Number((totalKm * frac).toFixed(2));
    const timeSec = Math.round(activity.moving_time * frac);
    const hillWave =
      Math.sin(frac * Math.PI * 4) * (activity.total_elevation_gain * 0.14) +
      Math.cos(frac * Math.PI * 7) * (activity.total_elevation_gain * 0.05);
    const nextAlt = Number(Math.max(24, 42 + hillWave).toFixed(1));
    const deltaDistM = Math.max(50, (activity.distance / streamCount));
    const gradePct = Number((((nextAlt - altitude) / deltaDistM) * 100).toFixed(1));
    altitude = nextAlt;

    let speedWave = 1.0;
    let hrOffset = (frac - 0.5) * 8;
    if (template.intensity === 'intervals' && frac > 0.15 && frac < 0.85) {
      const repCycle = Math.sin(frac * Math.PI * 12);
      speedWave = repCycle > 0 ? 1.16 : 0.85;
      hrOffset = repCycle > 0 ? 13 : -9;
    } else if (template.intensity === 'tempo' && frac > 0.15 && frac < 0.85) {
      speedWave = 1.07;
      hrOffset = 7;
    }

    const velocity = Number(
      Math.max(0.5, activity.average_speed * speedWave * (1 - gradePct * 0.015)).toFixed(2),
    );
    const hr = Math.min(193, Math.max(116, Math.round(avgHr + hrOffset + gradePct * 1.1)));

    streams.push({
      distance_km: distKm,
      time_sec: timeSec,
      altitude_m: altitude,
      heartrate: hr,
      velocity_mps: velocity,
      pace_sec_per_km: Math.round(1000 / velocity),
      grade_percent: gradePct,
    });
  }

  return { splits, streams };
}

function sumTotals(items: StravaActivitySummary[]): StravaTotals {
  return items.reduce<StravaTotals>(
    (acc, a) => ({
      count: acc.count + 1,
      distance: acc.distance + a.distance,
      moving_time: acc.moving_time + a.moving_time,
      elapsed_time: acc.elapsed_time + a.elapsed_time,
      elevation_gain: acc.elevation_gain + a.total_elevation_gain,
    }),
    { count: 0, distance: 0, moving_time: 0, elapsed_time: 0, elevation_gain: 0 },
  );
}

function computeAthleteStats(activities: StravaActivitySummary[]): StravaAthleteStats {
  const now = Date.now();
  const fourWeeksAgo = now - 28 * 24 * 3600 * 1000;
  const yearStart = new Date(new Date().getFullYear(), 0, 1).getTime();

  const isRun = (a: StravaActivitySummary) => a.sport_type === 'Run' || a.sport_type === 'TrailRun';
  const isRide = (a: StravaActivitySummary) => a.sport_type === 'Ride';
  const isSwim = (a: StravaActivitySummary) => a.sport_type === 'Swim';

  const recent = activities.filter((a) => new Date(a.start_date).getTime() >= fourWeeksAgo);
  const ytd = activities.filter((a) => new Date(a.start_date).getTime() >= yearStart);

  return {
    recent_run_totals: sumTotals(recent.filter(isRun)),
    recent_ride_totals: sumTotals(recent.filter(isRide)),
    recent_swim_totals: sumTotals(recent.filter(isSwim)),
    ytd_run_totals: sumTotals(ytd.filter(isRun)),
    ytd_ride_totals: sumTotals(ytd.filter(isRide)),
    ytd_swim_totals: sumTotals(ytd.filter(isSwim)),
    all_run_totals: sumTotals(activities.filter(isRun)),
    all_ride_totals: sumTotals(activities.filter(isRide)),
    all_swim_totals: sumTotals(activities.filter(isSwim)),
  };
}

let cachedDataset: GeneratedDemoDataset | null = null;

function getDataset(): GeneratedDemoDataset {
  if (!cachedDataset) {
    cachedDataset = buildDemoDataset();
  }
  return cachedDataset;
}

export const demoProvider = {
  getAthlete(): StravaAthlete {
    return DEMO_ATHLETE;
  },
  getStats(): StravaAthleteStats {
    return getDataset().stats;
  },
  getActivities(daysBack = 180): StravaActivitySummary[] {
    const cutoff = Date.now() - daysBack * 24 * 3600 * 1000;
    return getDataset().activities.filter((a) => new Date(a.start_date).getTime() >= cutoff);
  },
  getActivityDetail(activityId: number): LiveActivityDetailBundle {
    const bundle = getDataset().detailById.get(activityId);
    if (!bundle) {
      throw new Error(`Demo activity with id ${activityId} was not found`);
    }
    return bundle;
  },
};
