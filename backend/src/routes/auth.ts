import crypto from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { logger } from '../logger.js';
import { stravaAuth } from '../strava/auth.js';
import { stravaClient } from '../strava/client.js';

export const authRouter = Router();

const modeSchema = z.object({
  mode: z.enum(['demo', 'live']),
});

authRouter.get('/status', (_req: Request, res: Response) => {
  res.json(stravaAuth.getStatus());
});

authRouter.get('/login', (_req: Request, res: Response, next: NextFunction) => {
  try {
    const state = crypto.randomBytes(16).toString('hex');
    const authorizeUrl = stravaAuth.buildAuthorizeUrl(state);
    res.redirect(authorizeUrl);
  } catch (err) {
    next(err);
  }
});

authRouter.get('/callback', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const errorParam = req.query.error;
    if (typeof errorParam === 'string' && errorParam.length > 0) {
      logger.error('Strava OAuth authorization denied or failed', { error: errorParam });
      res.redirect(`${config.frontendUrl}/?oauth_error=${encodeURIComponent(errorParam)}`);
      return;
    }

    const code = req.query.code;
    if (typeof code !== 'string' || code.trim().length === 0) {
      const message = 'Missing OAuth authorization code in Strava callback query string';
      logger.error(message);
      res.status(400).json({ error: 'InvalidOAuthCallback', message });
      return;
    }

    await stravaAuth.exchangeAuthorizationCode(code);
    stravaClient.clearCache();
    res.redirect(`${config.frontendUrl}/?connected=1`);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mode', (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = modeSchema.parse(req.body);
    stravaAuth.setMode(parsed.mode);
    res.json(stravaAuth.getStatus());
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (_req: Request, res: Response) => {
  stravaAuth.logout();
  stravaClient.clearCache();
  res.json(stravaAuth.getStatus());
});
