import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { app, startDB, stopDB, clearDB, createVerifiedUser } from './setup.js';
import env from '../src/config/env.js';
import { PushSubscription, transport } from '../src/modules/push/push.js';
import { User } from '../src/modules/users/user.model.js';

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const auth = (u) => ({ Authorization: `Bearer ${u.accessToken}` });
const HOME = { lat: 23.7561, lng: 90.3742, areaName: 'Dhanmondi', radiusKm: 3 };
const sub = (n) => ({ endpoint: `https://push.example.com/send/${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });
const realSend = transport.send;
let sent;

beforeEach(() => {
  env.pushEnabled = true;
  env.VAPID_PUBLIC_KEY = 'test-public-key';
  sent = [];
  transport.send = async (s, payload) => {
    if (s.endpoint.endsWith('/gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push({ endpoint: s.endpoint, ...JSON.parse(payload) });
  };
});
afterEach(() => { transport.send = realSend; env.pushEnabled = false; });

async function member(email, role) {
  const u = await createVerifiedUser({ email, name: `${email.split('@')[0]} Test` });
  await request(app).put('/api/users/me/location').set(auth(u)).send(HOME).expect(200);
  if (role) await User.updateOne({ email }, { role });
  return u;
}

describe('web push', () => {
  it('hands out the public key only when configured', async () => {
    const a = await member('a@example.com');
    expect((await request(app).get('/api/push/key').set(auth(a))).body.key).toBe('test-public-key');
    env.pushEnabled = false;
    expect((await request(app).get('/api/push/key').set(auth(a))).body.key).toBeNull();
    expect((await request(app).post('/api/push/subscriptions').set(auth(a)).send(sub(1))).status).toBe(400);
    expect((await request(app).get('/api/push/key')).status).toBe(401);
  });

  it('pushes emergency alerts to devices in range and drops dead subscriptions', async () => {
    const mod = await member('mod@example.com', 'moderator');
    const near = await member('near@example.com');
    await request(app).post('/api/push/subscriptions').set(auth(near)).send(sub('near')).expect(201);
    await request(app).post('/api/push/subscriptions').set(auth(near)).send(sub('gone')).expect(201);
    await request(app).post('/api/push/subscriptions').set(auth(mod)).send(sub('mod')).expect(201);

    await request(app).post('/api/alerts').set(auth(mod))
      .send({ title: 'Gas leak on Road 7', message: 'Keep windows open and avoid flames', severity: 'critical', radiusKm: 3 }).expect(201);

    expect(sent.map((s) => s.endpoint)).toEqual(['https://push.example.com/send/near']); // not the sender
    expect(sent[0]).toMatchObject({ title: '⚠ Gas leak on Road 7', link: '/alerts' });
    expect(await PushSubscription.countDocuments({ endpoint: /gone$/ })).toBe(0);
  });

  it('moves a browser to whoever subscribes on it, and only the owner can remove it', async () => {
    const a = await member('a@example.com');
    const b = await member('b@example.com');
    await request(app).post('/api/push/subscriptions').set(auth(a)).send(sub('shared')).expect(201);
    await request(app).post('/api/push/subscriptions').set(auth(b)).send(sub('shared')).expect(201);
    const row = await PushSubscription.findOne({ endpoint: /shared$/ });
    expect(String(row.user)).toBe(b.user.id);
    await request(app).delete('/api/push/subscriptions').set(auth(a)).send({ endpoint: row.endpoint }).expect(204);
    expect(await PushSubscription.countDocuments()).toBe(1); // a can't remove b's
    await request(app).delete('/api/push/subscriptions').set(auth(b)).send({ endpoint: row.endpoint }).expect(204);
    expect(await PushSubscription.countDocuments()).toBe(0);
  });

  it('rejects non-https endpoints', async () => {
    const a = await member('a@example.com');
    expect((await request(app).post('/api/push/subscriptions').set(auth(a)).send({ ...sub(1), endpoint: 'http://push.example.com/x' })).status).toBe(422);
  });
});
