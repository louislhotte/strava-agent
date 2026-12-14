import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from './config.js';
import { logger } from './logger.js';
import type { AuthStatusResponse } from './types.js';

export function createApp(): express.Express {
  const app = express();

  app.use(
    cors({
      origin: config.frontendUrl,
      credentials: true,
    }),
  );
  app.use(express.json());

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'strava-agent-backend',
      timestamp: new Date().toISOString(),
      strava_configured: Boolean(config.stravaClientId && config.stravaClientSecret),
    });
  });

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const stravaConfigured = Boolean(config.stravaClientId && config.stravaClientSecret);
    const refreshTokenSet = Boolean(config.stravaRefreshToken);
    const payload: AuthStatusResponse = {
      mode: 'demo',
      strava_configured: stravaConfigured,
      live_connected: false,
      can_switch_to_live: stravaConfigured && refreshTokenSet,
      env_checklist: {
        client_id_set: Boolean(config.stravaClientId),
        client_secret_set: Boolean(config.stravaClientSecret),
        refresh_token_set: refreshTokenSet,
        redirect_uri: config.stravaRedirectUri,
        scopes: config.stravaScopes,
      },
      rate_limit: {
        short_term_usage: 0,
        short_term_limit: 200,
        daily_usage: 0,
        daily_limit: 2000,
        updated_at: null,
      },
      athlete_summary: null,
      last_synced_at: null,
    };
    res.json(payload);
  });

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    logger.error('Unhandled API error', {
      name: err.name,
      message: err.message,
      stack: err.stack,
    });
    res.status(500).json({
      error: err.name || 'InternalServerError',
      message: err.message,
    });
  });

  return app;
}

const app = createApp();

app.listen(config.port, '127.0.0.1', () => {
  logger.info('Strava Pulse backend listening', {
    url: `http://127.0.0.1:${config.port}`,
    frontendUrl: config.frontendUrl,
    stravaConfigured: Boolean(config.stravaClientId && config.stravaClientSecret),
  });
});
