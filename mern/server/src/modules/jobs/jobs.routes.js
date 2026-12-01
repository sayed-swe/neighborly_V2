import { Router } from 'express';
import { timingSafeEqual } from 'node:crypto';
import env from '../../config/env.js';
import { errors } from '../../utils/AppError.js';
import { sendEventReminders } from './reminders.js';
import { communityHousekeeping } from '../communities/access.js';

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
  // The one daily cron also runs building housekeeping (expired rentals, old proof documents)
  res.json({ ...(await sendEventReminders()), communities: await communityHousekeeping() });
});

export default r;
