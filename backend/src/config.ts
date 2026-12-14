import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_ENV_PATH = path.resolve(__dirname, '..', '..', '.env');

dotenv.config({ path: ROOT_ENV_PATH });

export interface AppConfig {
  port: number;
  frontendUrl: string;
  stravaClientId: string | undefined;
  stravaClientSecret: string | undefined;
  stravaRedirectUri: string;
  stravaScopes: string;
  stravaRefreshToken: string | undefined;
  stravaAccessToken: string | undefined;
  stravaTokenExpiresAt: number | undefined;
  stravaApiBaseUrl: string;
  stravaOAuthTokenUrl: string;
  athleteMaxHr: number;
  athleteRestingHr: number;
  athleteThresholdPaceSecPerKm: number;
}

function readOptionalEnv(key: string): string | undefined {
  const raw = process.env[key];
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readNumberEnv(key: string, defaultValue: number): number {
  const raw = readOptionalEnv(key);
  if (raw === undefined) {
    return defaultValue;
  }
  const parsed = Number(raw);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${key} must be a finite number, received "${raw}"`);
  }
  return parsed;
}

function readOptionalNumberEnv(key: string): number | undefined {
  const raw = readOptionalEnv(key);
  if (raw === undefined) {
    return undefined;
  }
  const parsed = Number(raw);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    throw new Error(`Environment variable ${key} must be a finite number, received "${raw}"`);
  }
  return parsed;
}

export function loadConfig(): AppConfig {
  return {
    port: readNumberEnv('BACKEND_PORT', 8000),
    frontendUrl: readOptionalEnv('FRONTEND_URL') ?? 'http://localhost:5173',
    stravaClientId: readOptionalEnv('STRAVA_CLIENT_ID'),
    stravaClientSecret: readOptionalEnv('STRAVA_CLIENT_SECRET'),
    stravaRedirectUri:
      readOptionalEnv('STRAVA_REDIRECT_URI') ?? 'http://localhost:8000/api/auth/callback',
    stravaScopes: readOptionalEnv('STRAVA_SCOPES') ?? 'read,activity:read_all,profile:read_all',
    stravaRefreshToken: readOptionalEnv('STRAVA_REFRESH_TOKEN'),
    stravaAccessToken: readOptionalEnv('STRAVA_ACCESS_TOKEN'),
    stravaTokenExpiresAt: readOptionalNumberEnv('STRAVA_TOKEN_EXPIRES_AT'),
    stravaApiBaseUrl: readOptionalEnv('STRAVA_API_BASE_URL') ?? 'https://www.strava.com/api/v3',
    stravaOAuthTokenUrl:
      readOptionalEnv('STRAVA_OAUTH_TOKEN_URL') ?? 'https://www.strava.com/oauth/token',
    athleteMaxHr: readNumberEnv('ATHLETE_MAX_HR', 192),
    athleteRestingHr: readNumberEnv('ATHLETE_RESTING_HR', 50),
    athleteThresholdPaceSecPerKm: readNumberEnv('ATHLETE_THRESHOLD_PACE_SEC_KM', 255),
  };
}

export const config: AppConfig = loadConfig();
