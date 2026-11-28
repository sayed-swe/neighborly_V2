import mongoose from 'mongoose';
import webpush from 'web-push';
import env from '../../config/env.js';

/* One row per browser that turned on push. The endpoint is the browser vendor's push URL. */
const subscriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    endpoint: { type: String, required: true, unique: true, maxlength: 1000 },
    keys: { p256dh: { type: String, required: true, maxlength: 200 }, auth: { type: String, required: true, maxlength: 100 } },
    userAgent: { type: String, maxlength: 300 },
  },
  { timestamps: true },
);
export const PushSubscription = mongoose.model('PushSubscription', subscriptionSchema);

if (env.pushEnabled) webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);

// Swappable in tests
export const transport = { send: (sub, payload, opts) => webpush.sendNotification(sub, payload, opts) };

/**
 * Sends a push to every device of the given users. Never throws; subscriptions the
 * push service says are gone (404/410) are deleted.
 */
export async function pushTo(userIds, { title, body, link = '/', tag, urgent = false }) {
  if (!env.pushEnabled || !userIds.length) return { sent: 0 };
  const subs = await PushSubscription.find({ user: { $in: userIds } }).lean();
  const payload = JSON.stringify({ title, body, link, tag });
  const opts = { TTL: urgent ? 3600 : 86400, urgency: urgent ? 'high' : 'normal' };
  const gone = [];
  let sent = 0;
  await Promise.allSettled(subs.map(async (s) => {
    try {
      await transport.send({ endpoint: s.endpoint, keys: s.keys }, payload, opts);
      sent += 1;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) gone.push(s._id);
      else console.error('push failed', err.statusCode ?? err.message);
    }
  }));
  if (gone.length) await PushSubscription.deleteMany({ _id: { $in: gone } });
  return { sent };
}
