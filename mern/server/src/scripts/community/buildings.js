/* Test buildings for the synthetic community: each with managers, verified residents,
   applications in every state, and some private posts. Everything is made up. */
import { randomBytes } from 'node:crypto';
import { Community, Membership, CommunityDocument, CommunityPost } from '../../modules/communities/models.js';
import { Notification } from '../../modules/notifications/notification.model.js';
import { seal, sealText } from '../../utils/secretBox.js';

const BUILDINGS = [
  ['Lake View Apartments', 'House 12, Road 27, Dhanmondi, Dhaka 1209', 'Dhanmondi 27, Dhaka', 'A 9-storey residential building beside Dhanmondi Lake. 36 flats.'],
  ['Shapla Tower', 'Plot 7, Road 3, Section 10, Mirpur, Dhaka 1216', 'Mirpur 10, Dhaka', 'Family flats near the Mirpur 10 metro station.'],
  ['Green Garden Residence', 'House 21, Road 17, Sector 7, Uttara, Dhaka 1230', 'Uttara Sector 7, Dhaka', 'Two blocks around a shared garden.'],
  ['Lakeshore Heights', 'House 5, Road 55, Gulshan 2, Dhaka 1212', 'Gulshan 2, Dhaka', 'Serviced apartments with a rooftop terrace.'],
];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code = (n) => Array.from(randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');
// A tiny synthetic PDF standing in for a rental agreement
const fakeAgreement = (name, unit) => Buffer.from(`%PDF-1.4\n% Synthetic test document: rental agreement for ${name}, unit ${unit}\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n`);

const ANNOUNCEMENTS = [
  ['Water off on Friday morning', 'The roof tank will be cleaned from 10 AM to 1 PM. Please store water on Thursday night.'],
  ['Lift maintenance', 'The lift will be serviced on Sunday between 2 and 4 PM. Sorry for the stairs!'],
  ['Generator test', 'We will test the generator on Saturday at 11 AM; expect a short power cut.'],
];
const POSTS = ['Has anyone else noticed the lift making a noise?', 'Lost a blue umbrella in the lobby, please leave it with the guard if found.', 'Thanks to whoever fixed the stair light on the 5th floor!', 'Is the parking gate code changing this month?'];
const EVENTS = [['Rooftop iftar', 'Rooftop', 4], ['Building meeting about the security guard', 'Ground floor lobby', 9]];

/**
 * @param {object} p  rand/pick/between helpers, the active users, NOW, and an admin to record as creator
 */
export async function seedBuildings({ rand, pick, active, admin, NOW }) {
  const DAY = 864e5;
  const inArea = (area) => active.filter((u) => u.location?.areaName === area);
  let made = 0; let members = 0;
  for (const [name, address, area, description] of BUILDINGS) {
    const people = inArea(area);
    const managers = [people.find((u) => u.role === 'moderator'), people.find((u) => u.role === 'provider')].filter(Boolean);
    const residents = people.filter((u) => u.role === 'resident').slice(0, 12);
    if (!managers.length || residents.length < 6) continue;
    let c; do c = code(4); while (await Community.exists({ code: c }));
    const community = await Community.create({ name, code: c, address, areaName: area.split(',')[0], description, managers: managers.map((m) => m._id), createdBy: admin._id, createdAt: new Date(NOW - 60 * DAY) });
    made++;

    // states: 7 verified, 2 pending, 1 info requested, 1 rejected, 1 expired
    const plan = ['verified', 'verified', 'verified', 'verified', 'verified', 'verified', 'verified', 'pending', 'pending', 'info_requested', 'rejected', 'expired'];
    for (const [i, u] of residents.entries()) {
      const status = plan[i] ?? 'verified';
      const unit = `${1 + Math.floor(rand() * 9)}${'ABCD'[Math.floor(rand() * 4)]}`;
      const applied = new Date(NOW - (status === 'pending' ? 1 + rand() * 3 : 10 + rand() * 40) * DAY);
      const nid = String(1980000000000 + Math.floor(rand() * 2e10)).slice(0, 13);
      const doc = await CommunityDocument.create({ owner: u._id, community: community._id, mime: 'application/pdf', data: seal(fakeAgreement(u.name, unit)), size: 120 });
      const by = pick(managers)._id;
      const decidedAt = new Date(applied.getTime() + (0.2 + rand() * 2) * DAY);
      const m = {
        user: u._id, community: community._id, status, unit, phone: '+8800000000000', // placeholder that can't be a real number
        address: `Flat ${unit}, ${address}`, ownerName: 'Test Owner', ownerContact: 'owner@community.neighborly.test',
        rentalStart: new Date(applied.getTime() - 30 * DAY), notes: '', nidSealed: sealText(nid), nidLast4: nid.slice(-4), document: doc._id,
        history: [{ status: 'pending', at: applied, by: u._id, note: 'Application submitted' }], createdAt: applied,
      };
      if (status === 'verified' || status === 'expired') {
        Object.assign(m, { residentId: `NB-${c}-${code(6)}`, verifiedAt: decidedAt, decision: { by, at: decidedAt } });
        m.history.push({ status: 'verified', at: decidedAt, by });
        if (status === 'expired') { m.rentalEnd = new Date(NOW - 3 * DAY); m.history.push({ status: 'expired', at: m.rentalEnd, note: 'Rental end date passed' }); }
        members += status === 'verified' ? 1 : 0;
      } else if (status === 'info_requested') {
        m.infoRequest = { message: 'Please upload the page of the agreement with both signatures.', at: decidedAt };
        m.history.push({ status, at: decidedAt, by, note: m.infoRequest.message });
      } else if (status === 'rejected') {
        m.decision = { by, at: decidedAt, reason: 'This unit is rented to another family.' };
        m.history.push({ status, at: decidedAt, by, note: m.decision.reason });
      }
      await Membership.collection.insertOne({ ...m, updatedAt: m.history.at(-1).at });
    }

    // Private content
    const verified = residents.slice(0, 7);
    const docs = [];
    ANNOUNCEMENTS.forEach(([title, text], i) => docs.push({ community: community._id, author: managers[0]._id, kind: 'announcement', title, text, pinned: i === 0, createdAt: new Date(NOW - (i * 4 + 1) * DAY) }));
    POSTS.forEach((text, i) => docs.push({ community: community._id, author: verified[i % verified.length]._id, kind: 'post', text, createdAt: new Date(NOW - (i * 2 + 0.5) * DAY) }));
    EVENTS.forEach(([title, place, inDays], i) => docs.push({ community: community._id, author: i ? managers[0]._id : verified[1]._id, kind: 'event', title, text: '', event: { startsAt: new Date(NOW + inDays * DAY), place }, createdAt: new Date(NOW - 2 * DAY) }));
    await CommunityPost.collection.insertMany(docs.map((d) => ({ ...d, updatedAt: d.createdAt })));
    // Managers have the waiting applications in their bell
    for (const mg of managers) {
      await Notification.collection.insertOne({ user: mg._id, actor: residents[7]._id, type: 'community_application', link: '/communities/manage', message: `${residents[7].name} applied to join ${name}`, read: false, createdAt: new Date(NOW - DAY), updatedAt: new Date(NOW - DAY) });
    }
  }
  return { buildings: made, members };
}

/** For --reset: buildings created for the community, and everything inside them. */
export async function removeBuildings(userIds) {
  const ids = await Community.find({ createdBy: { $in: userIds } }).distinct('_id');
  await Promise.all([
    Membership.deleteMany({ $or: [{ community: { $in: ids } }, { user: { $in: userIds } }] }),
    CommunityDocument.deleteMany({ $or: [{ community: { $in: ids } }, { owner: { $in: userIds } }] }),
    CommunityPost.deleteMany({ community: { $in: ids } }),
  ]);
  await Community.deleteMany({ _id: { $in: ids } });
}
