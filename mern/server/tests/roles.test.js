import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, startDB, stopDB, clearDB, createVerifiedUser, tokenFromEmail, ORIGIN } from './setup.js';
import { User } from '../src/modules/users/user.model.js';
import { Community } from '../src/modules/communities/models.js';

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const auth = (u) => ({ Authorization: `Bearer ${u.accessToken}` });
const PASSWORD = 'a-long-passphrase-42';
const base = (email, role, extra = {}) => ({ name: 'Test Person', email, password: PASSWORD, role, acceptTerms: true, ...extra });
const signUp = (body) => request(app).post('/api/auth/register').set('Origin', ORIGIN).send(body);
async function confirm(email) {
  const token = tokenFromEmail(email, '/verify-email');
  const res = await request(app).post('/api/auth/verify-email').set('Origin', ORIGIN).send({ token }).expect(200);
  return { accessToken: res.body.accessToken, user: res.body.user };
}
const login = (email, password = PASSWORD) => request(app).post('/api/auth/login').set('Origin', ORIGIN).send({ email, password });

describe('service provider sign-up: caretaker and building owner', () => {
  it('nobody can sign up as admin or moderator, or slip in fields for another role', async () => {
    for (const role of ['admin', 'moderator']) expect((await signUp(base(`${role}@example.com`, role))).status).toBe(422);
    expect((await signUp(base('c@example.com', 'caretaker', { buildingName: 'My Tower', buildingAddress: 'Road 1, Dhaka' }))).status).toBe(422);
    expect((await signUp(base('c@example.com', 'caretaker', { businessName: 'Fix It' }))).status).toBe(422);
    expect((await signUp(base('o@example.com', 'owner'))).body.error.fields).toMatchObject({ buildingName: expect.any(String), buildingAddress: expect.any(String) });
    expect(await User.countDocuments()).toBe(0);
  });

  it('a caretaker gets caretaker permissions only, and the same credentials work after signing out', async () => {
    expect((await signUp(base('care@example.com', 'caretaker'))).status).toBe(201);
    const c = await confirm('care@example.com');
    expect(c.user.role).toBe('caretaker');
    for (const path of ['/api/admin/overview', '/api/admin/users', '/api/communities/admin']) expect((await request(app).get(path).set(auth(c))).status).toBe(403);
    expect((await request(app).patch(`/api/users/me`).set(auth(c)).send({ role: 'admin' })).status).toBe(422); // can't promote themselves
    expect((await request(app).post('/api/communities/admin').set(auth(c)).send({ name: 'Mine', address: 'Road 1, Dhaka' })).status).toBe(403);

    await request(app).post('/api/auth/logout').set('Origin', ORIGIN).set(auth(c));
    expect((await login('care@example.com', 'wrong-password-1')).status).toBe(401);
    const again = await login('care@example.com');
    expect(again.status).toBe(200);
    expect(again.body.user.role).toBe('caretaker');
  });

  it('an owner’s building waits for admin approval; then the owner verifies residents and adds caretakers', async () => {
    expect((await signUp(base('owner@example.com', 'owner', { buildingName: 'Rose Villa', buildingAddress: 'House 4, Road 2, Banani, Dhaka' }))).status).toBe(201);
    const owner = await confirm('owner@example.com');
    expect(owner.user.role).toBe('owner');
    const building = await Community.findOne({ name: 'Rose Villa' });
    expect(building.approval).toBe('pending');

    // Pending: not listed, no private space, nothing to review
    expect((await request(app).get('/api/communities/directory')).body.communities).toHaveLength(0);
    expect((await request(app).get(`/api/communities/${building.id}`).set(auth(owner))).status).toBe(404);
    const mine = (await request(app).get('/api/communities/mine').set(auth(owner))).body.managing;
    expect(mine).toMatchObject([{ name: 'Rose Villa', approval: 'pending', myRole: 'owner' }]);
    expect((await request(app).get('/api/communities/admin').set(auth(owner))).status).toBe(403); // owner is not a platform admin

    // An admin approves
    const admin = await createVerifiedUser({ email: 'admin@example.com', name: 'Admin Test' });
    await User.updateOne({ email: 'admin@example.com' }, { role: 'admin' });
    expect((await request(app).patch(`/api/communities/admin/${building.id}`).set(auth(admin)).send({ approval: 'rejected', approvalNote: 'x' })).status).toBe(422);
    await request(app).patch(`/api/communities/admin/${building.id}`).set(auth(admin)).send({ approval: 'approved' }).expect(200);
    // A partial update leaves everything it doesn't mention alone (managers, proof setting)
    const after = await Community.findById(building.id).lean();
    expect(after.managers.map(String)).toEqual([owner.user.id]);
    expect(after.requireProof).toBe(true);
    expect((await request(app).get(`/api/communities/${building.id}`).set(auth(owner))).body.me.role).toBe('manager');
    expect((await request(app).get('/api/communities/directory')).body.communities.map((c) => c.name)).toEqual(['Rose Villa']);

    // Owner adds a caretaker (only caretaker accounts qualify)
    const resident = await createVerifiedUser({ email: 'res@example.com', name: 'Res Test' });
    expect((await request(app).post(`/api/communities/${building.id}/caretakers`).set(auth(owner)).send({ email: 'res@example.com' })).status).toBe(400);
    await signUp(base('care@example.com', 'caretaker'));
    const care = await confirm('care@example.com');
    await request(app).post(`/api/communities/${building.id}/caretakers`).set(auth(owner)).send({ email: 'care@example.com' }).expect(201);

    // The caretaker reviews residents and announces, but can't add staff or change settings
    expect((await request(app).get(`/api/communities/${building.id}`).set(auth(care))).body.me.role).toBe('caretaker');
    expect((await request(app).get('/api/communities/manage/applications').set(auth(care))).status).toBe(200);
    await request(app).post(`/api/communities/${building.id}/posts`).set(auth(care)).send({ kind: 'announcement', title: 'Gate closes at 11 PM', text: 'From Monday' }).expect(201);
    expect((await request(app).post(`/api/communities/${building.id}/caretakers`).set(auth(care)).send({ email: 'care@example.com' })).status).toBe(403);
    expect((await request(app).patch(`/api/communities/${building.id}/settings`).set(auth(care)).send({ requireProof: false })).status).toBe(403);
    expect((await request(app).patch(`/api/communities/admin/${building.id}`).set(auth(care)).send({ approval: 'approved' })).status).toBe(403);

    // A caretaker of one building sees nothing of another
    const other = await Community.create({ name: 'Other Tower', address: 'Road 9, Dhaka', code: 'ZZ99', approval: 'approved' });
    expect((await request(app).get(`/api/communities/${other.id}`).set(auth(care))).status).toBe(404);
    expect((await request(app).get(`/api/communities/manage/applications?community=${other.id}`).set(auth(care))).status).toBe(404);

    // Owner settings work; removing the caretaker ends their access
    await request(app).patch(`/api/communities/${building.id}/settings`).set(auth(owner)).send({ requireProof: false }).expect(200);
    await request(app).delete(`/api/communities/${building.id}/caretakers/${care.user.id}`).set(auth(owner)).expect(204);
    expect((await request(app).get(`/api/communities/${building.id}`).set(auth(care))).status).toBe(404);
    expect(resident).toBeTruthy();
  });
});

describe('buildings created before owner approval existed', () => {
  it('count as approved: listed in the directory', async () => {
    await Community.collection.insertOne({ name: 'Old Building', code: 'OLD2', address: 'House 1, Road 1, Dhaka', managers: [], active: true, requireProof: false, createdAt: new Date(), updatedAt: new Date() });
    const viewer = await createVerifiedUser({ email: 'legacy-viewer@example.com' });
    const res = await request(app).get('/api/communities/directory').set(auth(viewer)).expect(200);
    expect(res.body.communities.map((c) => c.name)).toContain('Old Building');
  });
});
