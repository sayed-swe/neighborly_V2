import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app, startDB, stopDB, clearDB, createVerifiedUser } from './setup.js';
import env from '../src/config/env.js';
import { sendEventReminders } from '../src/modules/jobs/reminders.js';
import { Notification } from '../src/modules/notifications/notification.model.js';

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);
afterEach(() => { delete env.CRON_SECRET; });

const auth = (u) => ({ Authorization: `Bearer ${u.accessToken}` });
const inHours = (h) => new Date(Date.now() + h * 3600e3).toISOString();
async function member(email) {
  const u = await createVerifiedUser({ email, name: `${email.split('@')[0]} Test` });
  await request(app).put('/api/users/me/location').set(auth(u)).send({ lat: 23.7561, lng: 90.3742, areaName: 'Dhanmondi', radiusKm: 3 }).expect(200);
  return u;
}
const event = (u, title, hours) => request(app).post('/api/posts').set(auth(u))
  .send({ category: 'event', title, event: { startsAt: inHours(hours), place: 'Lake gate' } }).then((r) => r.body.post);

describe('event reminders', () => {
  it('reminds everyone who RSVP’d to events in the next 24 hours, exactly once', async () => {
    const host = await member('host@example.com');
    const going = await member('going@example.com');
    const maybe = await member('maybe@example.com');
    const bystander = await member('by@example.com');
    const soon = await event(host, 'Lake cleanup', 20);
    const later = await event(host, 'Cricket final', 60);
    await request(app).put(`/api/posts/${soon.id}/rsvp`).set(auth(going)).send({ status: 'going' }).expect(200);
    await request(app).put(`/api/posts/${soon.id}/rsvp`).set(auth(maybe)).send({ status: 'interested' }).expect(200);
    await request(app).put(`/api/posts/${later.id}/rsvp`).set(auth(going)).send({ status: 'going' }).expect(200);

    expect(await sendEventReminders()).toEqual({ events: 1, people: 2 });
    const reminders = await Notification.find({ type: 'event_reminder' }).lean();
    expect(reminders.map((n) => String(n.user)).sort()).toEqual([going.user.id, maybe.user.id].sort());
    expect(reminders[0].message).toMatch(/^Reminder: Lake cleanup · .* · Lake gate$/);
    expect(await Notification.countDocuments({ user: bystander.user.id, type: 'event_reminder' })).toBe(0);

    expect(await sendEventReminders()).toEqual({ events: 0, people: 0 }); // never twice
  });

  it('runs from the cron endpoint only with the secret, and is hidden when no secret is set', async () => {
    expect((await request(app).get('/api/jobs/event-reminders')).status).toBe(404);
    env.CRON_SECRET = 'a-long-random-cron-secret';
    expect((await request(app).get('/api/jobs/event-reminders')).status).toBe(401);
    expect((await request(app).get('/api/jobs/event-reminders').set('Authorization', 'Bearer wrong')).status).toBe(401);
    const ok = await request(app).get('/api/jobs/event-reminders').set('Authorization', 'Bearer a-long-random-cron-secret');
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ events: 0, people: 0, communities: { expired: 0, documentsPurged: 0 } }); // the same cron runs building housekeeping
  });
});
