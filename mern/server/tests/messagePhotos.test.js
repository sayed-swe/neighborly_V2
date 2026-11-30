import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, startDB, stopDB, clearDB, createVerifiedUser } from './setup.js';
import { Message } from '../src/modules/messages/messages.routes.js';

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const auth = (u) => ({ Authorization: `Bearer ${u.accessToken}` });
async function member(email) {
  const u = await createVerifiedUser({ email, name: `${email.split('@')[0]} Test` });
  await request(app).put('/api/users/me/location').set(auth(u)).send({ lat: 23.7561, lng: 90.3742, areaName: 'Dhanmondi', radiusKm: 3 }).expect(200);
  return u;
}
const post = (u, body) => request(app).post('/api/posts').set(auth(u)).send(body);
// Smallest valid PNG: signature, IHDR, IEND
const png = () => Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from([0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.alloc(13), Buffer.alloc(4),
  Buffer.from([0, 0, 0, 0]), Buffer.from('IEND'), Buffer.alloc(4),
]);

describe('photos in messages', () => {
  it('sends a photo with or without text and shows it in the thread', async () => {
    const a = await member('a@example.com');
    const b = await member('b@example.com');
    const c = (await request(app).post('/api/conversations').set(auth(a)).send({ userId: b.user.id })).body;
    const up = await request(app).post('/api/uploads').set(auth(a)).attach('image', png(), 'photo.png').expect(201);

    const onlyPhoto = await request(app).post(`/api/conversations/${c.id}/messages`).set(auth(a)).send({ image: up.body.url });
    expect(onlyPhoto.status).toBe(201);
    expect(onlyPhoto.body.message).toMatchObject({ image: up.body.url, body: '' });
    await request(app).post(`/api/conversations/${c.id}/messages`).set(auth(a)).send({ body: 'Here it is', image: up.body.url }).expect(201);

    const thread = (await request(app).get(`/api/conversations/${c.id}/messages`).set(auth(b))).body.messages;
    expect(thread.map((m) => m.image)).toEqual([up.body.url, up.body.url]);
    expect((await request(app).get('/api/conversations').set(auth(b))).body.conversations[0].lastMessage.text).toBe('Here it is');
    expect(await Message.countDocuments({ conversation: c.id, image: up.body.url })).toBe(2);
  });

  it('refuses empty messages, outside images and photos that were never uploaded', async () => {
    const a = await member('a@example.com');
    const b = await member('b@example.com');
    const c = (await request(app).post('/api/conversations').set(auth(a)).send({ userId: b.user.id })).body;
    const send = (body) => request(app).post(`/api/conversations/${c.id}/messages`).set(auth(a)).send(body);
    expect((await send({ body: '' })).status).toBe(422);
    expect((await send({ image: 'https://evil.example/x.png' })).status).toBe(422);
    expect((await send({ image: `/api/uploads/${'b'.repeat(32)}.png` })).status).toBe(400);
  });
});
