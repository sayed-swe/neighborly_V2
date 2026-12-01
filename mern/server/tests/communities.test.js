import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { app, startDB, stopDB, clearDB, createVerifiedUser, tokenFromEmail, ORIGIN } from './setup.js';
import { User } from '../src/modules/users/user.model.js';
import { Membership, CommunityDocument } from '../src/modules/communities/models.js';
import { communityHousekeeping } from '../src/modules/communities/access.js';
import { Notification } from '../src/modules/notifications/notification.model.js';

beforeAll(startDB);
afterAll(stopDB);
beforeEach(clearDB);

const auth = (u) => ({ Authorization: `Bearer ${u.accessToken}` });
const PDF = Buffer.from('%PDF-1.4\n% rental agreement test\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const NID = '1990123456789';
const day = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

async function person(email, role) {
  const u = await createVerifiedUser({ email, name: `${email.split('@')[0].replace(/\W/g, '')} Test` });
  if (role) await User.updateOne({ email }, { role });
  return u;
}
const residence = (communityId, extra = {}) => ({
  communityId, phone: '01712-345678', nid: NID, unit: '4B', address: 'House 12, Road 27, Dhanmondi, Dhaka',
  ownerName: 'Karim Chowdhury', ownerContact: '01811-222333', rentalStart: day(-30), notes: 'Moved in last month', ...extra,
});
const apply = (u, body, file = PDF) => {
  const req = request(app).post('/api/communities/applications').set(auth(u)).field('data', JSON.stringify(body));
  return file ? req.attach('proof', file, 'agreement.pdf') : req;
};

/** Admin, two buildings, each with its own manager. */
async function setup() {
  const admin = await person('admin@example.com', 'admin');
  const ownerA = await person('owner-a@example.com');
  const ownerB = await person('owner-b@example.com', 'provider');
  const mk = (name, managerEmails) => request(app).post('/api/communities/admin').set(auth(admin)).send({ name, address: `${name}, Dhaka`, areaName: 'Dhanmondi', managerEmails });
  const a = (await mk('Lake View Apartments', ['owner-a@example.com'])).body.community;
  const b = (await mk('Green Tower', ['owner-b@example.com'])).body.community;
  return { admin, ownerA, ownerB, a, b };
}

describe('buildings: creation and directory', () => {
  it('only admins create buildings and assign managers; anyone can see the directory', async () => {
    const { a, b } = await setup();
    expect(a).toMatchObject({ name: 'Lake View Apartments', managers: [{ email: 'owner-a@example.com' }] });
    expect(a.code).toMatch(/^[A-Z2-9]{4}$/);
    const resident = await person('r@example.com');
    expect((await request(app).post('/api/communities/admin').set(auth(resident)).send({ name: 'Mine', address: 'Somewhere 1' })).status).toBe(403);
    const dir = await request(app).get('/api/communities/directory'); // no sign-in needed
    expect(dir.body.communities.map((c) => c.name)).toEqual(['Green Tower', 'Lake View Apartments']);
    expect(JSON.stringify(dir.body)).not.toContain('owner-a'); // managers aren't exposed
    expect(b.id).toBeTruthy();
  });
});

describe('resident verification workflow', () => {
  it('pending → info requested → updated → verified, with access to that building only', async () => {
    const { ownerA, ownerB, a, b } = await setup();
    const r = await person('r@example.com');

    const res = await apply(r, residence(a.id));
    expect(res.status).toBe(201);
    expect(res.body.application).toMatchObject({ status: 'pending', statusLabel: 'Pending verification', nid: '•••• 6789', hasDocument: true });
    expect((await apply(r, residence(a.id))).status).toBe(409); // one open application per building

    // Stored encrypted: the full NID and the PDF bytes are not in the database as plain text
    const raw = await Membership.findOne({ user: r.user.id }).select('+nidSealed').lean();
    expect(Buffer.from(raw.nidSealed.buffer).toString('latin1')).not.toContain(NID);
    const doc = await CommunityDocument.findOne().select('+data').lean();
    expect(Buffer.from(doc.data.buffer).toString('latin1')).not.toContain('rental agreement');

    // Pending: no private access, whatever the request looks like
    for (const path of ['', '/posts', '/residents']) expect((await request(app).get(`/api/communities/${a.id}${path}`).set(auth(r))).status).toBe(404);

    // Owner A sees it; owner B (a different building) can't see or decide it
    const queueA = (await request(app).get('/api/communities/manage/applications').set(auth(ownerA))).body.applications;
    expect(queueA).toHaveLength(1);
    const appId = queueA[0].id;
    expect(queueA[0].applicant.email).toBe('r@example.com');
    expect(JSON.stringify(queueA)).not.toContain(NID);
    expect((await request(app).get('/api/communities/manage/applications').set(auth(ownerB))).body.applications).toHaveLength(0);
    expect((await request(app).get(`/api/communities/manage/applications/${appId}`).set(auth(ownerB))).status).toBe(404);
    expect((await request(app).post(`/api/communities/manage/applications/${appId}/decision`).set(auth(ownerB)).send({ action: 'approve' })).status).toBe(404);
    expect((await request(app).get(`/api/communities/manage/applications?community=${b.id}`).set(auth(ownerA))).status).toBe(404);

    // The proof document: applicant and owner A yes, owner B and strangers no
    const docA = await request(app).get(`/api/communities/applications/${appId}/document`).set(auth(ownerA));
    expect(docA.status).toBe(200);
    expect(docA.headers['content-type']).toBe('application/pdf');
    expect(docA.headers['cache-control']).toContain('no-store');
    expect((await request(app).get(`/api/communities/applications/${appId}/document`).set(auth(r))).status).toBe(200);
    expect((await request(app).get(`/api/communities/applications/${appId}/document`).set(auth(ownerB))).status).toBe(404);

    // Request more information → applicant updates → pending again
    await request(app).post(`/api/communities/manage/applications/${appId}/decision`).set(auth(ownerA)).send({ action: 'request_info', message: 'Please upload the signed page of the agreement.' }).expect(200);
    const mine = (await request(app).get('/api/communities/mine').set(auth(r))).body.applications[0];
    expect(mine).toMatchObject({ status: 'info_requested', infoRequest: { message: 'Please upload the signed page of the agreement.' } });
    const upd = await request(app).put(`/api/communities/applications/${appId}`).set(auth(r)).field('data', JSON.stringify(residence(a.id, { unit: '4B (top floor)' }))).attach('proof', PDF, 'signed.pdf');
    expect(upd.body.application).toMatchObject({ status: 'pending', unit: '4B (top floor)' });

    // Approve → unique resident ID, access to building A only
    const ok = await request(app).post(`/api/communities/manage/applications/${appId}/decision`).set(auth(ownerA)).send({ action: 'approve' });
    expect(ok.body.application.status).toBe('verified');
    expect(ok.body.application.residentId).toMatch(new RegExp(`^NB-${a.code}-[A-Z2-9]{6}$`));
    const space = await request(app).get(`/api/communities/${a.id}`).set(auth(r));
    expect(space.body).toMatchObject({ community: { name: 'Lake View Apartments', residents: 1 }, me: { role: 'member', residentId: ok.body.application.residentId, unit: '4B (top floor)' } });
    expect((await request(app).get(`/api/communities/${b.id}`).set(auth(r))).status).toBe(404);
    expect((await request(app).get(`/api/communities/${b.id}/posts`).set(auth(r))).status).toBe(404);
    expect(await Notification.countDocuments({ user: r.user.id, type: 'community_update' })).toBe(2); // info request + approval
  });

  it('rejects with a reason, lets them apply again, and revoking or rental expiry ends access', async () => {
    const { ownerA, a } = await setup();
    const r = await person('r@example.com');
    const first = (await apply(r, residence(a.id))).body.application;
    expect((await request(app).post(`/api/communities/manage/applications/${first.id}/decision`).set(auth(ownerA)).send({ action: 'reject', message: 'x' })).status).toBe(422); // needs a reason
    await request(app).post(`/api/communities/manage/applications/${first.id}/decision`).set(auth(ownerA)).send({ action: 'reject', message: 'Unit 4B is rented to someone else.' }).expect(200);
    const rejected = (await request(app).get('/api/communities/mine').set(auth(r))).body.applications[0];
    expect(rejected).toMatchObject({ status: 'rejected', decisionReason: 'Unit 4B is rented to someone else.' });
    expect((await request(app).get(`/api/communities/${a.id}`).set(auth(r))).status).toBe(404);

    const second = (await apply(r, residence(a.id, { unit: '5A', rentalEnd: day(60) }))).body.application;
    await request(app).post(`/api/communities/manage/applications/${second.id}/decision`).set(auth(ownerA)).send({ action: 'approve' }).expect(200);
    expect((await request(app).get(`/api/communities/${a.id}`).set(auth(r))).status).toBe(200);

    // Rental end passes: access stops at once, and housekeeping marks it expired
    await Membership.updateOne({ _id: second.id }, { rentalEnd: new Date(Date.now() - 1000) });
    expect((await request(app).get(`/api/communities/${a.id}`).set(auth(r))).status).toBe(404);
    expect((await communityHousekeeping()).expired).toBe(1);
    expect((await Membership.findById(second.id)).status).toBe('expired');

    // A third, open-ended membership that the owner revokes when they move out
    const third = (await apply(r, residence(a.id, { unit: '5A' }))).body.application;
    await request(app).post(`/api/communities/manage/applications/${third.id}/decision`).set(auth(ownerA)).send({ action: 'approve' }).expect(200);
    await request(app).post(`/api/communities/manage/applications/${third.id}/decision`).set(auth(ownerA)).send({ action: 'revoke', message: 'Moved out at the end of November.' }).expect(200);
    expect((await request(app).get(`/api/communities/${a.id}/posts`).set(auth(r))).status).toBe(404);
  });

  it('deletes proof documents 30 days after a decision', async () => {
    const { ownerA, a } = await setup();
    const r = await person('r@example.com');
    const x = (await apply(r, residence(a.id))).body.application;
    await request(app).post(`/api/communities/manage/applications/${x.id}/decision`).set(auth(ownerA)).send({ action: 'approve' }).expect(200);
    expect((await communityHousekeeping()).documentsPurged).toBe(0);
    expect((await communityHousekeeping(new Date(Date.now() + 31 * 864e5))).documentsPurged).toBe(1);
    expect((await request(app).get(`/api/communities/applications/${x.id}/document`).set(auth(ownerA))).status).toBe(404);
  });

  it('validates the form and requires proof when the building asks for it', async () => {
    const { a } = await setup();
    const r = await person('r@example.com');
    const bad = await apply(r, residence(a.id, { phone: 'nope', nid: '!!', unit: '', rentalStart: day(-5), rentalEnd: day(-10) }));
    expect(bad.status).toBe(422);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['nid', 'phone', 'rentalEnd', 'unit']);
    expect((await apply(r, residence(a.id), null)).body.error.fields).toEqual({ proof: 'Upload your rental agreement or another proof of residence' });
    // An empty end date (as the form sends it) means no end date
    for (const rentalEnd of [null, '']) {
      const res = await apply(r, residence(a.id, { rentalEnd }));
      expect(res.status).toBe(201);
      expect(res.body.application.rentalEnd).toBeUndefined();
      await request(app).delete(`/api/communities/applications/${res.body.application.id}`).set(auth(r)).expect(204);
    }
    const fake = await request(app).post('/api/communities/applications').set(auth(r)).field('data', JSON.stringify(residence(a.id))).attach('proof', Buffer.from('<script>x</script>'), 'agreement.pdf');
    expect(fake.body.error.fields).toEqual({ proof: 'Upload a PDF, JPEG or PNG' });
  });
});

describe('resident registration, then applying', () => {
  it('registers without building, proof or end date; the saved details carry into the application', async () => {
    const { ownerA, a } = await setup();
    const reg = { name: 'Nusrat Jahan', email: 'nusrat@example.com', password: 'a-long-passphrase-42', phone: '01712-345678', nid: NID, unit: '4B', address: 'House 12, Road 27, Dhanmondi, Dhaka', ownerName: 'Karim Chowdhury', ownerContact: '01811-222333', rentalStart: day(-30) };
    // The removed fields are refused, not silently stored
    for (const extra of [{ communityId: a.id }, { rentalEnd: day(90) }, { proof: 'x' }]) {
      expect((await request(app).post('/api/communities/join').set('Origin', ORIGIN).send({ ...reg, ...extra })).status).toBe(422);
    }
    const res = await request(app).post('/api/communities/join').set('Origin', ORIGIN).send(reg);
    expect(res.status).toBe(201);
    expect(await Membership.countDocuments()).toBe(0); // no application yet
    const stored = await User.findOne({ email: 'nusrat@example.com' }).select('+residence.nidSealed').lean();
    expect(stored).toMatchObject({ role: 'resident', residence: { unit: '4B', nidLast4: '6789' } });
    expect(Buffer.from(stored.residence.nidSealed.buffer).toString('latin1')).not.toContain(NID);

    // Confirm email (signs in), then the details are offered back for the application, without the ID number
    const token = tokenFromEmail('nusrat@example.com', '/verify-email');
    const signedIn = await request(app).post('/api/auth/verify-email').set('Origin', ORIGIN).send({ token }).expect(200);
    const me = { accessToken: signedIn.body.accessToken, user: signedIn.body.user };
    expect(JSON.stringify(signedIn.body)).not.toContain('nidSealed');
    const mine = (await request(app).get('/api/communities/mine').set(auth(me))).body;
    expect(mine.residence).toMatchObject({ unit: '4B', ownerName: 'Karim Chowdhury', nidOnFile: true });
    expect(JSON.stringify(mine)).not.toContain(NID);

    // Apply to the building without retyping the ID number; owner verification is unchanged
    const { nid: _omit, ...withoutNid } = residence(a.id);
    const applied = await apply(me, withoutNid);
    expect(applied.status).toBe(201);
    expect(applied.body.application).toMatchObject({ status: 'pending', nid: '•••• 6789' });
    const queue = (await request(app).get('/api/communities/manage/applications').set(auth(ownerA))).body.applications;
    expect(queue.map((x) => x.applicant.email)).toEqual(['nusrat@example.com']);

    // Same answer for an email that already exists
    const again = await request(app).post('/api/communities/join').set('Origin', ORIGIN).send(reg);
    expect(again.body).toEqual(res.body);
  });
});

describe('the private space', () => {
  it('members post, only managers announce, residents see names but not units', async () => {
    const { ownerA, a } = await setup();
    const r = await person('r@example.com');
    const x = (await apply(r, residence(a.id))).body.application;
    await request(app).post(`/api/communities/manage/applications/${x.id}/decision`).set(auth(ownerA)).send({ action: 'approve' }).expect(200);

    expect((await request(app).post(`/api/communities/${a.id}/posts`).set(auth(r)).send({ kind: 'announcement', text: 'Hi' })).status).toBe(403);
    await request(app).post(`/api/communities/${a.id}/posts`).set(auth(r)).send({ kind: 'post', text: 'Lift is noisy again' }).expect(201);
    await request(app).post(`/api/communities/${a.id}/posts`).set(auth(ownerA)).send({ kind: 'announcement', title: 'Water off Friday', text: '10 AM to 1 PM for tank cleaning', pinned: true }).expect(201);
    await request(app).post(`/api/communities/${a.id}/posts`).set(auth(r)).send({ kind: 'event', title: 'Rooftop iftar', event: { startsAt: day(5), place: 'Roof' } }).expect(201);
    const posts = (await request(app).get(`/api/communities/${a.id}/posts`).set(auth(r))).body.posts;
    expect(posts.map((p) => p.kind)).toEqual(['announcement', 'event', 'post']); // pinned first, then newest
    expect(await Notification.countDocuments({ user: r.user.id, message: /Water off Friday/ })).toBe(1);

    const memberView = (await request(app).get(`/api/communities/${a.id}/residents`).set(auth(r))).body;
    expect(memberView.residents[0]).not.toHaveProperty('unit');
    const managerView = (await request(app).get(`/api/communities/${a.id}/residents`).set(auth(ownerA))).body;
    expect(managerView.residents[0]).toMatchObject({ unit: '4B' });
  });
});
