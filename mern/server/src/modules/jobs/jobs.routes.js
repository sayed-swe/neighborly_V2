import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import env from '../../config/env.js';
import { errors } from '../../utils/AppError.js';
import { sendEventReminders } from './reminders.js';

/* Scheduled jobs. Vercel Cron calls these with "Authorization: Bearer <CRON_SECRET>". */
const r = Router();

function requireCronSecret(req, _res, next) {
  if (!env.CRON_SECRET) return next(errors.notFound());
  const given = Buffer.from(req.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return next(errors.unauthorized());
  next();
}

r.get('/event-reminders', requireCronSecret, async (_req, res) => {
  res.json(await sendEventReminders());
});

export default r;
