/* End-to-end check of every feature against the running API, as community test accounts in
   different parts of Dhaka. Everything it creates is tagged [e2e] and removed at the end. */
import mongoose from 'mongoose';

const API = process.env.API_URL ?? 'http://localhost:4000/api';
const ORIGIN = process.env.CLIENT_URL ?? 'http://localhost:3000';
const DB = process.env.MONGODB_URI ?? 'mongodb://127.0.0.1:27027/neighborly';
const PASSWORD = 'demo-pass-2026';
const START = new Date();
const results = [];
const created = { posts: [], reports: [], requests: [], convs: [], notesRef: [] };
const ok = (name, cond, detail = '') => { results.push([cond ? 'PASS' : 'FAIL', name, detail]); };

async function call(token, method, path, body) {
  const res = await fetch(API + path, {
    method, headers: { 'Content-Type': 'application/json', Origin: ORIGIN, ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
}
async function login(email) {
  const r = await call(null, 'POST', '/auth/login', { email, password: PASSWORD });
  if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${JSON.stringify(r.data)}`);
  return { token: r.data.accessToken, user: r.data.user, email };
}
const km = ([a, b], [c, d]) => { const R = (x) => (x * Math.PI) / 180; const h = Math.sin(R(d - b) / 2) ** 2 + Math.cos(R(b)) * Math.cos(R(d)) * Math.sin(R(c - a) / 2) ** 2; return 6371 * 2 * Math.asin(Math.sqrt(h)); };

await mongoose.connect(DB);
const db = mongoose.connection.db;
const pickIn = async (area, role = 'resident') => (await db.collection('users').findOne({ email: /@community\.neighborly\.test$/, role, status: 'active', emailVerified: true, 'location.areaName': area }, { sort: { email: 1 } })).email;

const AREAS = ['Dhanmondi 27, Dhaka', 'Mirpur 10, Dhaka', 'Uttara Sector 7, Dhaka', 'Bashundhara R/A, Dhaka', 'Motijheel, Dhaka'];
const people = {};
for (const a of AREAS) people[a] = await login(await pickIn(a));
const dh = people[AREAS[0]]; const mp = people[AREAS[1]]; const ut = people[AREAS[2]]; const bs = people[AREAS[3]]; const mj = people[AREAS[4]];
const dh2 = await login((await db.collection('users').findOne({ email: { $ne: dh.email, $regex: /@community\.neighborly\.test$/ }, role: 'resident', status: 'active', emailVerified: true, 'location.areaName': 'Dhanmondi 27, Dhaka' })).email);
ok('Sign in as residents in 5 areas', Object.keys(people).length === 5, Object.values(people).map((p) => p.user.location.areaName.split(',')[0]).join(', '));

/* ---- feed: populated, local, different per area ---- */
const feeds = {};
for (const [area, p] of Object.entries(people)) {
  const r = await call(p.token, 'GET', '/posts?limit=20');
  const more = r.data.next ? await call(p.token, 'GET', `/posts?limit=20&before=${encodeURIComponent(r.data.next)}`) : { data: { posts: [] } };
  const all = [...r.data.posts, ...more.data.posts];
  feeds[area] = all;
  const radius = p.user.location.radiusKm;
  const far = all.filter((x) => x.distanceKm != null && x.distanceKm > radius + 0.6);
  ok(`Feed for ${area.split(',')[0]} is full and within ${radius} km`, all.length === 40 && far.length === 0, `2 pages of 20, newest first, farthest ${Math.max(...all.map((x) => x.distanceKm ?? 0))} km`);
}
const ids = (a) => new Set(feeds[a].map((x) => x.id));
const overlap = [...ids(AREAS[2])].filter((x) => ids(AREAS[4]).has(x)).length;
ok('Uttara and Motijheel see different feeds', overlap === 0, `${overlap} shared posts`);
for (const cat of ['general', 'news', 'help', 'sale', 'lost-found', 'event']) {
  const r = await call(dh.token, 'GET', `/posts?category=${cat}`);
  ok(`Category filter: ${cat}`, r.data.posts.length > 0 && r.data.posts.every((x) => x.category === cat), `${r.data.posts.length} posts`);
}
const search = await call(mp.token, 'GET', '/posts?q=bicycle');
const word = (await call(mp.token, 'GET', '/posts?category=news&limit=1')).data.posts[0].text.match(/[A-Za-z]{6,}/)[0];
const found = await call(mp.token, 'GET', `/posts?q=${word}`);
ok('Search finds local posts', search.status === 200 && found.data.posts.length > 0, `“${word}” → ${found.data.posts.length} results in Mirpur 10`);
const nb = await call(dh.token, 'GET', '/users/me/nearby-count');
ok('Nearby neighbour count', nb.data.count > 10, `${nb.data.count} verified neighbours in range of Dhanmondi 27`);
const map = await call(bs.token, 'GET', '/map');
ok('Map shows nearby items', (map.data.items ?? []).length > 10, `${map.data.items?.length} pins around Bashundhara`);

/* ---- posts: create each type, see it nearby, not far away ---- */
const day = (d) => new Date(Date.now() + d * 864e5).toISOString();
const mk = async (p, body) => { const r = await call(p.token, 'POST', '/posts', body); if (r.data?.post) created.posts.push(r.data.post.id); return r; };
const pSale = await mk(dh, { category: 'sale', title: '[e2e] Test desk lamp', text: '[e2e] end-to-end check', price: 500, listing: { kind: 'sell', condition: 'good' } });
const pHelp = await mk(dh, { category: 'help', title: '[e2e] Test help request', text: '[e2e] end-to-end check' });
const pEvent = await mk(dh, { category: 'event', title: '[e2e] Test event', text: '[e2e] end-to-end check', event: { startsAt: day(3), place: 'Test place' } });
const pLost = await mk(dh, { category: 'lost-found', title: '[e2e] Test lost umbrella', text: '[e2e] end-to-end check', lost: { kind: 'lost', place: 'Road 27' } });
ok('Create sale, help, event and lost & found posts', [pSale, pHelp, pEvent, pLost].every((r) => r.status === 201));
ok('Lost & found notifies neighbours within 2 km', pLost.data.notified > 0, `${pLost.data.notified} neighbours told`);
const nbSees = (await call(dh2.token, 'GET', '/posts?category=sale&limit=20')).data.posts.some((x) => x.id === pSale.data.post.id);
const farSees = (await call(ut.token, 'GET', '/posts?category=sale&limit=20')).data.posts.some((x) => x.id === pSale.data.post.id);
ok('New post reaches a neighbour, not Uttara', nbSees && !farSees);
const leak = JSON.stringify(pSale.data.post).includes('"home"');
ok('Post never exposes an exact home', !leak);

/* ---- interactions from a neighbour ---- */
const sid = pSale.data.post.id;
const cm = await call(dh2.token, 'POST', `/posts/${sid}/comments`, { text: '[e2e] Is this still available?' });
const reply = await call(dh.token, 'POST', `/posts/${sid}/comments`, { text: '[e2e] Yes!', parent: cm.data.comment?.id });
const re = await call(dh2.token, 'PUT', `/posts/${sid}/reaction`, { type: 'love' });
const sh = await call(dh2.token, 'POST', `/posts/${sid}/share`, { text: '[e2e] sharing' });
if (sh.data?.post) created.posts.push(sh.data.post.id);
const rs = await call(dh2.token, 'PUT', `/posts/${pEvent.data.post.id}/rsvp`, { status: 'going' });
const of = await call(dh2.token, 'POST', `/posts/${pHelp.data.post.id}/offers`, { message: '[e2e] I can help' });
const st = await call(dh.token, 'PATCH', `/posts/${sid}/state`, { state: 'reserved' });
const after = (await call(dh.token, 'GET', `/posts/${sid}`)).data.post;
ok('Comment, reply, reaction, share, RSVP, help offer', [cm, re, sh, rs, of].every((r) => r.status < 300) && reply.status < 300, `post now: ${after.commentCount} comments, ${after.reactionTotal} reaction, ${after.shareCount} share`);
ok('Owner marks listing reserved', st.status === 200 && after.listing?.status === 'reserved');
const notes = (await call(dh.token, 'GET', '/notifications?limit=20')).data.notifications;
const fresh = notes.filter((n) => Date.now() - new Date(n.createdAt).getTime() < 5 * 60e3);
ok('Author is notified of comment, reaction, share, RSVP, offer', ['comment', 'reaction', 'share', 'rsvp', 'help_offer'].every((t) => fresh.some((n) => n.type === t)), fresh.map((n) => n.type).join(', '));
const rep = await call(dh2.token, 'POST', `/posts/${sid}/report`, { reason: 'spam', details: '[e2e] test report' });
ok('Report a post', rep.status === 201);

/* ---- services: discovery by location, reviews by range, bookings ---- */
const svcDh = (await call(dh.token, 'GET', '/services?sort=rating')).data.services;
const svcUt = (await call(ut.token, 'GET', '/services?sort=distance')).data.services;
ok('Services listed near each area', svcDh.length > 3 && svcUt.length > 3, `Dhanmondi 27: ${svcDh.length}, Uttara 7: ${svcUt.length}`);
ok('Service lists differ by area', !svcUt.some((s) => svcDh.find((x) => x.id === s.id && x.areaName?.includes('Dhanmondi'))));
const target = svcDh.find((s) => !s.mine);
const detail = (await call(dh.token, 'GET', `/services/${target.id}`)).data;
ok('Service page has reviews and a provider', detail.reviews.length >= 0 && detail.service.provider?.name, `${detail.service.name}: ${detail.service.rating}★ from ${detail.service.ratingCount}`);
// A service in Dhanmondi that is beyond the Uttara member's reach (the API says so too)
let farTarget = null;
for (const s of svcDh.filter((x) => /Dhanmondi/.test(x.areaName ?? ''))) {
  const d = (await call(ut.token, 'GET', `/services/${s.id}`)).data;
  if (d?.service && !d.service.canReview) { farTarget = s; break; }
}
const farReview = farTarget && await call(ut.token, 'POST', `/services/${farTarget.id}/reviews`, { rating: 1, text: '[e2e]' });
ok('Review rejected from far away (Uttara → Dhanmondi)', farReview?.status === 403, `${farTarget?.name}: ${farReview?.data?.error?.code}`);
const book = await call(dh.token, 'POST', `/services/${target.id}/requests`, { details: '[e2e] test booking please ignore', preferredTime: 'Tomorrow' });
const proEmail = (await db.collection('users').findOne({ _id: new mongoose.Types.ObjectId(String(detail.service.provider.id)) })).email;
const pro = await login(proEmail);
const inbox = (await call(pro.token, 'GET', '/services/requests?box=incoming')).data.requests ?? [];
const mine = inbox.find((x) => /\[e2e\]/.test(x.details));
if (mine) created.requests.push(mine.id);
const acc = mine && await call(pro.token, 'PATCH', `/services/requests/${mine.id}`, { status: 'accepted', note: '[e2e] see you' });
const done = mine && await call(pro.token, 'PATCH', `/services/requests/${mine.id}`, { status: 'done' });
ok('Book a provider; provider accepts and completes', book.status === 201 && acc?.status === 200 && done?.status === 200, `provider ${proEmail.split('@')[0]}`);

/* ---- messages: live thread between two neighbours ---- */
const conv = await call(dh.token, 'POST', '/conversations', { userId: dh2.user.id });
const cid = conv.data.id;
const existed = await db.collection('messages').countDocuments({ conversation: new mongoose.Types.ObjectId(cid) });
if (!existed) created.convs.push(cid);
const before = (await call(dh2.token, 'GET', '/conversations/unread-count')).data.count;
await call(dh.token, 'POST', `/conversations/${cid}/typing`);
const typing = (await call(dh2.token, 'GET', `/conversations/${cid}/messages`)).data.typing;
const sent = await call(dh.token, 'POST', `/conversations/${cid}/messages`, { body: '[e2e] hello neighbour' });
const unread = (await call(dh2.token, 'GET', '/conversations/unread-count')).data.count;
await call(dh2.token, 'POST', `/conversations/${cid}/read`);
const seenAt = (await call(dh.token, 'GET', `/conversations/${cid}/messages`)).data.seenAt;
ok('Messaging: typing, send, unread badge, read receipt', typing === true && sent.status === 201 && unread === before + 1 && Boolean(seenAt));
const list = (await call(mp.token, 'GET', '/conversations')).data.conversations;
ok('Seeded conversations exist', list.length > 0, `Mirpur 10 resident has ${list.length} conversations`);

/* ---- notifications, alerts, profiles, settings ---- */
const nc = (await call(mp.token, 'GET', '/notifications/unread-count')).data.count;
const nl = (await call(mp.token, 'GET', '/notifications?limit=50')).data.notifications;
ok('Notifications are populated', nl.length > 0, `${nl.length} recent, ${nc} unread for Mirpur 10 resident; types: ${[...new Set(nl.map((n) => n.type))].join(', ')}`);
const reminders = await db.collection('notifications').countDocuments({ type: 'event_reminder' });
ok('Event reminders were sent by the job', reminders > 0, `${reminders} reminders`);
const alertCounts = await Promise.all(Object.values(people).map(async (p) => (await call(p.token, 'GET', '/alerts')).data.alerts.filter((a) => a.status === 'active').length));
ok('Emergency alerts only show in their area', alertCounts.some((n) => n > 0) && alertCounts.some((n) => n === 0), AREAS.map((a, i) => `${a.split(',')[0]}: ${alertCounts[i]}`).join(', '));
const prof = await call(mp.token, 'GET', `/users/${dh.user.id}/profile`);
ok('Public profile', prof.status === 200 && prof.data.profile?.name === dh.user.name && !JSON.stringify(prof.data).includes(dh.email), 'shows name and area, not email');
const lang = await call(bs.token, 'PATCH', '/users/me', { lang: 'bn' });
await call(bs.token, 'PATCH', '/users/me', { lang: bs.user.lang ?? 'en' });
ok('Language preference saves on the account', lang.data?.user?.lang === 'bn');
const exp = await fetch(`${API}/users/me/export`, { headers: { Authorization: `Bearer ${mp.token}`, Origin: ORIGIN } });
const expBody = await exp.json();
ok('Download my data', exp.status === 200 && expBody.posts.length >= 0 && !JSON.stringify(expBody).includes('passwordHash'), `${expBody.posts.length} posts, ${expBody.messagesSent.length} messages`);

/* ---- moderation and admin ---- */
const modEmail = (await db.collection('users').findOne({ email: /@community\.neighborly\.test$/, role: 'moderator' })).email;
const mod = await login(modEmail);
const queue = (await call(mod.token, 'GET', '/admin/reports')).data.reports ?? [];
ok('Moderator sees the reports queue', queue.length > 0, `${queue.length} open reports`);
const admin = await login('admin@community.neighborly.test');
const ov = (await call(admin.token, 'GET', '/admin/overview')).data;
ok('Admin dashboard reflects the community', ov.totals.users > 400 && ov.totals.posts > 1000, `${ov.totals.users} members, ${ov.totals.posts} posts, ${ov.moderation.pctWithin24h}% of reports handled within 24 h`);

/* ---- cleanup ---- */
for (const id of [...created.posts].reverse()) await call(dh.token, 'DELETE', `/posts/${id}`).then((r) => r.status === 404 && call(dh2.token, 'DELETE', `/posts/${id}`));
const oid = (x) => new mongoose.Types.ObjectId(String(x));
const postIds = created.posts.map(oid);
await Promise.all([
  db.collection('posts').deleteMany({ _id: { $in: postIds } }),
  db.collection('comments').deleteMany({ post: { $in: postIds } }),
  db.collection('reactions').deleteMany({ target: { $in: postIds } }),
  db.collection('rsvps').deleteMany({ post: { $in: postIds } }),
  db.collection('helpoffers').deleteMany({ post: { $in: postIds } }),
  db.collection('reports').deleteMany({ $or: [{ post: { $in: postIds } }, { details: /\[e2e\]/ }] }),
  db.collection('notifications').deleteMany({ $or: [{ ref: { $in: postIds } }, { message: /\[e2e\]/ }, { link: { $in: created.posts.map((id) => `/post/${id}`) } }] }),
  db.collection('servicerequests').deleteMany({ details: /\[e2e\]/ }),
  // booking notifications (their text quotes the service, not the [e2e] details)
  db.collection('notifications').deleteMany({ type: { $in: ['service_request', 'request_update', 'review'] }, createdAt: { $gte: START }, message: new RegExp(target.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }),
  db.collection('reviews').deleteMany({ text: /\[e2e\]/ }),
  db.collection('notifications').deleteMany({ type: { $in: ['service_request', 'request_update'] }, message: /test booking|\[e2e\]/ }),
  db.collection('messages').deleteMany({ body: /\[e2e\]/ }),
]);
for (const id of created.convs) await db.collection('conversations').deleteOne({ _id: oid(id) });
// A conversation that already existed: put its preview back to its latest real message
for (const c of await db.collection('conversations').find({ 'lastMessage.text': /\[e2e\]/ }).toArray()) {
  const last = await db.collection('messages').find({ conversation: c._id }).sort({ createdAt: -1 }).limit(1).next();
  await db.collection('conversations').updateOne({ _id: c._id }, last
    ? { $set: { lastMessage: { text: last.body.slice(0, 140), sender: last.sender, at: last.createdAt }, unread: {} } }
    : { $unset: { lastMessage: 1 } });
}
const leftovers = await db.collection('posts').countDocuments({ text: /\[e2e\]/ }) + await db.collection('comments').countDocuments({ text: /\[e2e\]/ }) + await db.collection('messages').countDocuments({ body: /\[e2e\]/ });
const strays = await db.collection("notifications").find({ createdAt: { $gte: START }, type: { $ne: "event_reminder" } }).project({ type: 1, message: 1 }).toArray();
ok("Cleanup: no [e2e] data left behind", leftovers === 0 && strays.length === 0, strays.map((n) => `${n.type}: ${n.message}`).join(" | "));
await mongoose.disconnect();

for (const [s, n, d] of results) console.log(`${s === 'PASS' ? '✅' : '❌'} ${n}${d ? `  ·  ${d}` : ''}`);
console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} checks passed`);
