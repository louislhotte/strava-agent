import { config } from '../config.js';
import { logger } from '../logger.js';
import type { AuthStatusResponse, DataSourceMode, RateLimitStatus, StravaAthlete } from '../types.js';

interface OAuthTokenResponse {
  token_type: string;
  expires_at: number;
  expires_in: number;
  refresh_token: string;
  access_token: string;
  athlete?: {
    id: number;
    username?: string;
    firstname?: string;
    lastname?: string;
    city?: string;
    country?: string;
    profile_medium?: string;
    weight?: number;
  };
}

export class StravaAuthError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'StravaAuthError';
    this.statusCode = statusCode;
  }
}

interface TokenSession {
  accessToken: string | undefined;
  refreshToken: string | undefined;
  expiresAt: number | undefined;
  athleteSummary: StravaAthlete | null;
}

class StravaAuthManager {
  private mode: DataSourceMode;
  private session: TokenSession;
  private lastSyncedAt: string | null = null;
  private rateLimit: RateLimitStatus = {
    short_term_usage: 0,
    short_term_limit: 200,
    daily_usage: 0,
    daily_limit: 2000,
    updated_at: null,
  };

  constructor() {
    this.session = {
      accessToken: config.stravaAccessToken,
      refreshToken: config.stravaRefreshToken,
      expiresAt: config.stravaTokenExpiresAt,
      athleteSummary: null,
    };
    const hasEnvCredentials = Boolean(
      config.stravaClientId && config.stravaClientSecret && config.stravaRefreshToken,
    );
    this.mode = hasEnvCredentials ? 'live' : 'demo';
  }

  public getMode(): DataSourceMode {
    return this.mode;
  }

  public setMode(nextMode: DataSourceMode): DataSourceMode {
    if (nextMode === 'live' && !this.canUseLiveMode()) {
      const message =
        'Cannot switch to live Strava mode without STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, and a valid OAuth session or STRAVA_REFRESH_TOKEN.';
      logger.error(message, {
        clientIdSet: Boolean(config.stravaClientId),
        clientSecretSet: Boolean(config.stravaClientSecret),
        refreshTokenSet: Boolean(this.session.refreshToken),
      });
      throw new StravaAuthError(message, 400);
    }
    this.mode = nextMode;
    logger.info('Data source mode updated', { mode: this.mode });
    return this.mode;
  }

  public isStravaConfigured(): boolean {
    return Boolean(config.stravaClientId && config.stravaClientSecret);
  }

  public canUseLiveMode(): boolean {
    return Boolean(
      this.isStravaConfigured() && (this.session.refreshToken || this.session.accessToken),
    );
  }

  public updateRateLimit(headers: Headers): void {
    const readUsage = headers.get('x-readratelimit-usage') ?? headers.get('x-ratelimit-usage');
    const readLimit = headers.get('x-readratelimit-limit') ?? headers.get('x-ratelimit-limit');
    if (!readUsage || !readLimit) {
      return;
    }

    const [shortUsage, dailyUsage] = readUsage.split(',').map((v) => Number(v.trim()));
    const [shortLimit, dailyLimit] = readLimit.split(',').map((v) => Number(v.trim()));

    if (
      !Number.isFinite(shortUsage) ||
      !Number.isFinite(dailyUsage) ||
      !Number.isFinite(shortLimit) ||
      !Number.isFinite(dailyLimit)
    ) {
      logger.warning('Received unparseable Strava rate-limit headers', { readUsage, readLimit });
      return;
    }

    this.rateLimit = {
      short_term_usage: shortUsage,
      short_term_limit: shortLimit,
      daily_usage: dailyUsage,
      daily_limit: dailyLimit,
      updated_at: new Date().toISOString(),
    };

    if (shortLimit > 0 && shortUsage / shortLimit >= 0.8) {
      logger.warning('Approaching Strava 15-minute API rate limit', {
        shortUsage,
        shortLimit,
      });
    }
    if (dailyLimit > 0 && dailyUsage / dailyLimit >= 0.8) {
      logger.warning('Approaching Strava daily API rate limit', {
        dailyUsage,
        dailyLimit,
      });
    }
  }

  public getRateLimit(): RateLimitStatus {
    return { ...this.rateLimit };
  }

  public markSynced(athlete?: StravaAthlete): void {
    this.lastSyncedAt = new Date().toISOString();
    if (athlete) {
      this.session.athleteSummary = athlete;
    }
  }

  public buildAuthorizeUrl(state: string): string {
    if (!config.stravaClientId || !config.stravaClientSecret) {
      const message =
        'STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET must be set in .env before starting Strava OAuth.';
      logger.error(message);
      throw new StravaAuthError(message, 400);
    }

    const params = new URLSearchParams({
      client_id: config.stravaClientId,
      redirect_uri: config.stravaRedirectUri,
      response_type: 'code',
      approval_prompt: 'auto',
      scope: config.stravaScopes,
      state,
    });

    return `https://www.strava.com/oauth/authorize?${params.toString()}`;
  }

  public async exchangeAuthorizationCode(code: string): Promise<void> {
    if (!config.stravaClientId || !config.stravaClientSecret) {
      const message = 'Cannot exchange OAuth code: STRAVA_CLIENT_ID or STRAVA_CLIENT_SECRET missing.';
      logger.error(message);
      throw new StravaAuthError(message, 400);
    }

    const response = await fetch(config.stravaOAuthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.stravaClientId,
        client_secret: config.stravaClientSecret,
        code,
        grant_type: 'authorization_code',
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      const message = `Strava OAuth token exchange failed (${response.status}): ${body}`;
      logger.error(message, { status: response.status });
      throw new StravaAuthError(message, response.status);
    }

    const data = (await response.json()) as OAuthTokenResponse;
    this.applyTokenPayload(data);
    this.mode = 'live';
    logger.info('Strava OAuth code exchanged successfully', {
      expiresAt: data.expires_at,
      athleteId: data.athlete?.id,
    });
  }

  public async getValidAccessToken(): Promise<string> {
    const nowSec = Math.floor(Date.now() / 1000);
    const hasFreshAccessToken =
      Boolean(this.session.accessToken) &&
      this.session.expiresAt !== undefined &&
      this.session.expiresAt - nowSec > 60;

    if (hasFreshAccessToken && this.session.accessToken) {
      return this.session.accessToken;
    }

    if (!this.session.refreshToken) {
      if (this.session.accessToken && this.session.expiresAt === undefined) {
        return this.session.accessToken;
      }
      const message =
        'No valid Strava access token or refresh token available. Connect via OAuth or set STRAVA_REFRESH_TOKEN in .env.';
      logger.error(message);
      throw new StravaAuthError(message, 401);
    }

    return this.refreshAccessToken();
  }

  private async refreshAccessToken(): Promise<string> {
    if (!config.stravaClientId || !config.stravaClientSecret || !this.session.refreshToken) {
      const message =
        'Cannot refresh Strava token: STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, and refresh token are required.';
      logger.error(message);
      throw new StravaAuthError(message, 401);
    }

    const response = await fetch(config.stravaOAuthTokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.stravaClientId,
        client_secret: config.stravaClientSecret,
        grant_type: 'refresh_token',
        refresh_token: this.session.refreshToken,
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      const message = `Strava OAuth token refresh failed (${response.status}): ${body}`;
      logger.error(message, { status: response.status });
      throw new StravaAuthError(message, response.status);
    }

    const data = (await response.json()) as OAuthTokenResponse;
    this.applyTokenPayload(data);
    logger.info('Strava OAuth access token refreshed', { expiresAt: data.expires_at });
    return data.access_token;
  }

  private applyTokenPayload(data: OAuthTokenResponse): void {
    this.session.accessToken = data.access_token;
    this.session.refreshToken = data.refresh_token;
    this.session.expiresAt = data.expires_at;

    if (data.athlete) {
      this.session.athleteSummary = {
        id: data.athlete.id,
        username: data.athlete.username ?? 'athlete',
        firstname: data.athlete.firstname ?? 'Strava',
        lastname: data.athlete.lastname ?? 'Athlete',
        city: data.athlete.city ?? 'Unknown',
        country: data.athlete.country ?? 'Unknown',
        profile_medium: data.athlete.profile_medium ?? null,
        weight: data.athlete.weight ?? null,
        ftp: null,
      };
    }
  }

  public logout(): void {
    this.session = {
      accessToken: undefined,
      refreshToken: undefined,
      expiresAt: undefined,
      athleteSummary: null,
    };
    this.mode = 'demo';
    this.lastSyncedAt = null;
    logger.info('Cleared in-memory Strava session and switched to demo mode');
  }

  public getStatus(): AuthStatusResponse {
    return {
      mode: this.mode,
      strava_configured: this.isStravaConfigured(),
      live_connected: this.mode === 'live' && this.canUseLiveMode(),
      can_switch_to_live: this.canUseLiveMode(),
      env_checklist: {
        client_id_set: Boolean(config.stravaClientId),
        client_secret_set: Boolean(config.stravaClientSecret),
        refresh_token_set: Boolean(this.session.refreshToken),
        redirect_uri: config.stravaRedirectUri,
        scopes: config.stravaScopes,
      },
      rate_limit: this.getRateLimit(),
      athlete_summary: this.session.athleteSummary,
      last_synced_at: this.lastSyncedAt,
    };
  }
}

export const stravaAuth = new StravaAuthManager();
