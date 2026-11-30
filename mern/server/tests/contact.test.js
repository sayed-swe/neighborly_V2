import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, startDB, stopDB, clearDB, createVerifiedUser } from './setup.js';
import { Post } from '../src/modules/posts/models.js';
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

describe('contact details on Buy & Sell and Lost & Found posts', () => {
  it('saves, shows to neighbours, edits and clears phone and email', async () => {
    const seller = await member('seller@example.com');
    const buyer = await member('buyer@example.com');
    const res = await post(seller, { category: 'sale', title: 'Bicycle', price: 4500, contact: { phone: '01712-345 678', email: 'Seller@Example.com' } });
    expect(res.status).toBe(201);
    expect(res.body.post.contact).toEqual({ phone: '01712345678', email: 'seller@example.com' });
    const stored = await Post.findById(res.body.post.id).lean();
    expect(stored.contact).toEqual({ phone: '01712345678', email: 'seller@example.com' });

    const seen = (await request(app).get(`/api/posts/${res.body.post.id}`).set(auth(buyer))).body.post;
    expect(seen.contact).toEqual({ phone: '01712345678', email: 'seller@example.com' });
    const list = (await request(app).get('/api/posts?category=sale').set(auth(buyer))).body.posts;
    expect(list[0].contact.phone).toBe('01712345678');

    const lost = await post(buyer, { category: 'lost-found', title: 'Grey cat', lost: { kind: 'lost', place: 'Road 5' }, contact: { phone: '+8801812345678' } });
    expect(lost.body.post.contact).toEqual({ phone: '+8801812345678' });

    const edited = await request(app).patch(`/api/posts/${res.body.post.id}`).set(auth(seller)).send({ contact: { email: 'new@example.com' } });
    expect(edited.body.post.contact).toEqual({ email: 'new@example.com' });
    const cleared = await request(app).patch(`/api/posts/${res.body.post.id}`).set(auth(seller)).send({ contact: {} });
    expect(cleared.body.post.contact).toBeUndefined();
  });

  it('rejects bad numbers and emails, and contact on other post types', async () => {
    const u = await member('u@example.com');
    const bad = await post(u, { category: 'sale', title: 'Lamp', contact: { phone: 'call me', email: 'nope' } });
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['contact.email', 'contact.phone']);
    expect((await post(u, { category: 'news', text: 'Hi', contact: { phone: '01712345678' } })).status).toBe(422);
    expect((await post(u, { category: 'sale', title: 'Lamp', contact: { phone: '', email: '' } })).body.post.contact).toBeUndefined();
  });
});
