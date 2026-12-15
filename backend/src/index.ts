import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { ZodError } from 'zod';
import { config } from './config.js';
import { logger } from './logger.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { StravaAuthError } from './strava/auth.js';
import { StravaApiError } from './strava/client.js';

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

  app.use('/api/auth', authRouter);
  app.use('/api', dashboardRouter);

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      logger.error('Request validation error', { issues: err.issues });
      res.status(400).json({
        error: 'ValidationError',
        message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
      });
      return;
    }

    if (err instanceof StravaAuthError || err instanceof StravaApiError) {
      logger.error('Strava integration error', {
        name: err.name,
        statusCode: err.statusCode,
        message: err.message,
      });
      res.status(err.statusCode).json({
        error: err.name,
        message: err.message,
      });
      return;
    }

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
