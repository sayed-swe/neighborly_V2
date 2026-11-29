import { Notification } from './notification.model.js';
import { pushTo } from '../push/push.js';
import { Block } from '../users/block.model.js';

const clip = (s, n = 60) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s ?? '');
export { clip };

/**
 * Creates an in-app notification. Never notifies people about their own actions, and
 * collapses repeats (e.g. someone switching reactions) into a single entry.
 * Fire-and-forget: a failed notification must never break the action that caused it.
 */
export function notify({ user, actor, type, message, link, ref, dedupe = false }) {
  if (!user || (actor && String(user) === String(actor))) return;
  const doc = { user, actor, type, message, link, ref };
  (async () => {
    if (actor && (await Block.exists({ blocker: user, blocked: actor }))) return; // they blocked this person
    await (dedupe
      ? Notification.updateOne({ user, actor, type, ref }, { $set: { ...doc, read: false }, $currentDate: { updatedAt: true } }, { upsert: true })
      : Notification.create(doc));
    await pushTo([user], { title: 'Neighborly', body: message, link, tag: dedupe ? `${type}:${ref}` : undefined });
  })().catch((err) => console.error('notify failed', err.message));
}

/** One notification each for many recipients (emergency alerts). */
export async function notifyMany(userIds, data) {
  if (!userIds.length) return;
  const to = userIds.filter((u) => String(u) !== String(data.actor));
  await Notification.insertMany(to.map((user) => ({ ...data, user })));
  return to;
}
