import { Router } from 'express';
import { z } from 'zod';
import env from '../../config/env.js';
import { authenticate, requireVerified } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { errors } from '../../utils/AppError.js';
import { PushSubscription } from './push.js';

const r = Router();
r.use(authenticate, requireVerified);

// The public VAPID key the browser needs to subscribe; null when push isn't configured
r.get('/key', (_req, res) => res.json({ key: env.pushEnabled ? env.VAPID_PUBLIC_KEY : null }));

const subscription = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'Must be https'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

r.post('/subscriptions', validate({ body: subscription.passthrough() }), async (req, res) => {
  if (!env.pushEnabled) throw errors.badRequest('Push notifications aren’t set up on this server.', 'PUSH_DISABLED');
  const { endpoint, keys } = req.body;
  // An endpoint belongs to one browser: if someone else signs in there, it moves to them
  await PushSubscription.updateOne(
    { endpoint },
    { $set: { user: req.user._id, keys, userAgent: req.get('user-agent')?.slice(0, 300) } },
    { upsert: true },
  );
  res.status(201).json({ ok: true });
});

r.delete('/subscriptions', validate({ body: z.object({ endpoint: z.string().max(1000) }).passthrough() }), async (req, res) => {
  await PushSubscription.deleteOne({ endpoint: req.body.endpoint, user: req.user._id });
  res.status(204).end();
});

export default r;
