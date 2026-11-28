import { Post, Rsvp } from '../posts/models.js';
import { notifyMany, clip } from '../notifications/notify.js';
import { pushTo } from '../push/push.js';

const DAY = 864e5;

const when = (d) => new Date(d).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * Reminds everyone who RSVP'd "going" or "interested" to an event that starts within
 * the next 24 hours. Each event is claimed atomically (event.remindedAt) before anyone
 * is notified, so overlapping runs never send a reminder twice.
 */
export async function sendEventReminders(now = new Date()) {
  const due = await Post.find({
    category: 'event', status: 'active',
    'event.startsAt': { $gt: now, $lte: new Date(now.getTime() + DAY) },
    'event.remindedAt': { $exists: false },
  }).select('_id').limit(200).lean();

  let events = 0; let people = 0;
  for (const { _id } of due) {
    const post = await Post.findOneAndUpdate(
      { _id, 'event.remindedAt': { $exists: false } },
      { $set: { 'event.remindedAt': now } },
      { returnDocument: 'after' },
    ).lean();
    if (!post) continue; // another run took it
    const users = await Rsvp.find({ post: _id }).distinct('user');
    if (!users.length) continue;
    const message = `Reminder: ${clip(post.title, 80)} · ${when(post.event.startsAt)}${post.event.place ? ` · ${clip(post.event.place, 60)}` : ''}`;
    const to = await notifyMany(users, { type: 'event_reminder', ref: post._id, link: `/post/${post._id}`, message });
    await pushTo(to, { title: 'Event tomorrow', body: message, link: `/post/${post._id}`, tag: `event:${post._id}` });
    events += 1; people += to.length;
  }
  return { events, people };
}
