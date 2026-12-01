/**
 * Builds a large, interconnected test community across Dhaka for local testing: ~440 members
 * (residents, service providers, moderators, an admin) in 27 neighbourhoods, with six weeks of
 * posts of every type, comments, replies, reactions, shares, RSVPs, help offers, services,
 * reviews, bookings, conversations, notifications, emergency alerts, reports and an audit trail.
 *
 * All accounts use emails ending in @community.neighborly.test and the password below.
 * Everything is synthetic. Avatars and photos are generated patterns, not real people.
 *
 * Persistent: if the community already exists this does nothing, so restarting the app or
 * re-running the script never wipes it. Use --reset to delete and rebuild it.
 *
 *   npm run seed:community            # create once (safe to run again)
 *   npm run seed:community -- --reset # rebuild from scratch
 *
 * With `npm run dev` running and no MONGODB_URI, point it at the dev database:
 *   MONGODB_URI=mongodb://127.0.0.1:27027/neighborly npm run seed:community
 */
import bcrypt from 'bcryptjs';
import env from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { User } from '../modules/users/user.model.js';
import { AuditEvent } from '../modules/audit/audit.model.js';
import { Post, Comment, Reaction, Report, Rsvp, HelpOffer } from '../modules/posts/models.js';
import { Service, Review, ServiceRequest } from '../modules/services/models.js';
import { Conversation, Message } from '../modules/messages/messages.routes.js';
import { Notification } from '../modules/notifications/notification.model.js';
import { Alert } from '../modules/alerts/alerts.routes.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { saveImage, UPLOAD_DIR } from '../modules/uploads/storage.js';
import { approximate, distanceKm, point } from '../utils/geo.js';
import { identicon, placeholderPhoto } from './community/syntheticImages.js';
import * as D from './community/data.js';
import { seedBuildings, removeBuildings } from './community/buildings.js';

export const DOMAIN = '@community.neighborly.test';
export const PASSWORD = 'demo-pass-2026';
const DAY = 864e5;
const HOUR = 3600e3;
const NOW = Date.now();

// Deterministic randomness: the same community every time it is rebuilt
let seed = 20261130;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const chance = (p) => rand() < p;
const between = (a, b) => a + rand() * (b - a);
const int = (a, b) => Math.floor(between(a, b + 1));
const at = (ms) => new Date(Math.min(ms, NOW - 60e3)); // never in the future
const clip = (s, n = 60) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s ?? '');
const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const blank = () => ({ like: 0, love: 0, haha: 0, wow: 0, sad: 0 });

const AREA = Object.fromEntries(D.AREAS.map(([key, name, lat, lng, weight]) => [key, { key, name, lat, lng, weight, short: name.split(',')[0] }]));
const fill = (text, area) => text.replaceAll('{L}', pick(D.LANDMARKS[area.key])).replaceAll('{A}', area.short);

/* ---------------------------------------------------------------- helpers */
async function counts() {
  const ids = await User.find({ email: { $regex: `${DOMAIN.replace('.', '\\.')}$` } }).distinct('_id');
  return { ids, n: ids.length };
}

async function reset(ids) {
  // The generated avatars and photos belong to the test community: remove the local files too
  const images = new Set([
    ...(await User.find({ _id: { $in: ids } }).distinct('avatarUrl')),
    ...(await Post.find({ author: { $in: ids } }).distinct('images')),
  ]);
  for (const url of images) {
    const m = /^\/api\/uploads\/([a-f0-9]{32}\.(?:png|jpg))$/.exec(url ?? '');
    if (m) await fs.rm(path.join(UPLOAD_DIR, m[1]), { force: true });
  }
  await removeBuildings(ids);
  const posts = await Post.find({ author: { $in: ids } }).distinct('_id');
  const comments = await Comment.find({ $or: [{ author: { $in: ids } }, { post: { $in: posts } }] }).distinct('_id');
  const services = await Service.find({ provider: { $in: ids } }).distinct('_id');
  const convs = await Conversation.find({ members: { $in: ids } }).distinct('_id');
  await Promise.all([
    Reaction.deleteMany({ $or: [{ user: { $in: ids } }, { target: { $in: [...posts, ...comments] } }] }),
    Comment.deleteMany({ _id: { $in: comments } }),
    Report.deleteMany({ $or: [{ reporter: { $in: ids } }, { post: { $in: posts } }] }),
    Rsvp.deleteMany({ $or: [{ user: { $in: ids } }, { post: { $in: posts } }] }),
    HelpOffer.deleteMany({ $or: [{ user: { $in: ids } }, { post: { $in: posts } }] }),
    Review.deleteMany({ $or: [{ author: { $in: ids } }, { service: { $in: services } }] }),
    ServiceRequest.deleteMany({ $or: [{ requester: { $in: ids } }, { provider: { $in: ids } }] }),
    Message.deleteMany({ conversation: { $in: convs } }),
    Conversation.deleteMany({ _id: { $in: convs } }),
    Notification.deleteMany({ $or: [{ user: { $in: ids } }, { actor: { $in: ids } }] }),
    Alert.deleteMany({ createdBy: { $in: ids } }),
    AuditEvent.deleteMany({ $or: [{ user: { $in: ids } }, { actor: { $in: ids } }] }),
  ]);
  await Post.deleteMany({ _id: { $in: posts } });
  await Service.deleteMany({ _id: { $in: services } });
  await User.deleteMany({ _id: { $in: ids } });
}

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z]+/g, '');

/* ------------------------------------------------------------------ build */
async function build() {
  const passwordHash = await bcrypt.hash(PASSWORD, env.BCRYPT_ROUNDS);
  const used = new Set();
  const weighted = D.AREAS.flatMap(([key, , , , w]) => Array(w).fill(key));

  /* ---- people ---- */
  const plan = [];
  const person = (role, areaKey, extra = {}) => {
    let name; let email;
    do {
      const female = chance(0.5);
      name = `${pick(female ? D.FIRST_F : D.FIRST_M)} ${pick(D.LAST)}`;
      email = `${slug(name.split(' ')[0])}.${slug(name.split(' ')[1])}${DOMAIN}`;
    } while (used.has(email));
    used.add(email);
    plan.push({ name, email, role, areaKey, ...extra });
  };
  // Fixed, easy-to-remember accounts first
  plan.push({ name: 'Community Admin', email: `admin${DOMAIN}`, role: 'admin', areaKey: 'farmgate', fixed: true });
  for (const k of ['dhanmondi27', 'mirpur10', 'uttara7', 'gulshan2', 'motijheel']) person('moderator', k);
  const KINDS = Object.keys(D.SERVICE_KINDS);
  for (let i = 0; i < 70; i++) person('provider', pick(weighted), { category: KINDS[i % KINDS.length] }); // every category covered
  for (let i = 0; i < 365; i++) person('resident', pick(weighted));
  // A few accounts in special states for testing the admin tools
  for (const p of shuffle(plan.filter((x) => x.role === 'resident')).slice(0, 3)) p.status = 'suspended';
  for (const p of shuffle(plan.filter((x) => x.role === 'resident' && !x.status)).slice(0, 4)) p.unverified = true;

  // Generated identicon avatars for about two thirds of members
  const avatars = [];
  for (let i = 0; i < 120; i++) avatars.push(await saveImage({ ext: 'png', data: identicon(rand) }));

  const users = await User.insertMany(plan.map((p) => {
    const area = AREA[p.areaKey];
    const home = [area.lng + between(-0.006, 0.006), area.lat + between(-0.006, 0.006)];
    const joined = NOW - between(50, 160) * DAY;
    const first = p.name.split(' ')[0];
    const isPro = p.role === 'provider';
    const kind = isPro ? D.SERVICE_KINDS[p.category] : null;
    const business = isPro ? pick(kind.names).replace('{N}', first).replace('{A}', area.short) : null;
    const bn = chance(0.25);
    const bio = isPro ? `${business}. ${kind.desc}`
      : bn ? pick(D.BIO_BN)
        : chance(0.85) ? `${pick(D.JOBS)} in ${area.short}. Interests: ${shuffle(D.INTERESTS).slice(0, int(2, 3)).join(', ')}.` : '';
    return {
      name: p.name, email: p.email, passwordHash, hasPassword: true, lang: bn ? 'bn' : 'en',
      role: p.role, status: p.status ?? 'active', bio: clip(bio, 280),
      avatarUrl: chance(0.68) ? pick(avatars) : undefined,
      provider: isPro ? { businessName: clip(business, 80), category: p.category, description: kind.desc } : undefined,
      emailVerified: !p.unverified, emailVerifiedAt: p.unverified ? undefined : new Date(joined + 600e3),
      onboardingComplete: !p.unverified,
      location: p.unverified ? undefined : { home: point(home), approx: point(approximate(home)), areaName: area.name, radiusKm: pick([2, 3, 3, 3, 4, 5, 5, 8]) },
      lastLoginAt: new Date(NOW - between(0, 6) * DAY), createdAt: new Date(joined), updatedAt: new Date(joined),
    };
  }));
  const active = users.filter((u) => u.emailVerified && u.status === 'active' && u.location?.approx);
  const residents = active.filter((u) => u.role === 'resident');
  const providers = active.filter((u) => u.role === 'provider');
  const mods = active.filter((u) => u.role === 'moderator');
  const admin = users.find((u) => u.role === 'admin');
  const byId = new Map(users.map((u) => [String(u._id), u]));
  console.log(`👥 ${users.length} members: ${residents.length} residents, ${providers.length} providers, ${mods.length} moderators, 1 admin (+ suspended / unconfirmed test cases)`);

  // Who sees a point in their feed: anyone whose radius covers it
  const seers = (loc) => active.filter((u) => distanceKm(u.location.approx.coordinates, loc) <= u.location.radiusKm);
  const areaOf = (u) => AREA[D.AREAS.find(([, name]) => name === u.location.areaName)[0]];

  /* ---- posts ---- */
  const photos = [];
  for (let i = 0; i < 60; i++) photos.push(await saveImage({ ext: 'png', data: placeholderPhoto(rand) }));
  const postDocs = [];
  const authors = [...residents, ...residents, ...providers, ...mods]; // residents post most
  for (let i = 0; i < 1250; i++) {
    const u = pick(authors);
    const area = areaOf(u);
    const created = NOW - Math.pow(rand(), 1.6) * 42 * DAY; // more recent activity than old
    const base = { author: u._id, location: u.location.approx, areaName: u.location.areaName, reactions: blank(), createdAt: new Date(created), updatedAt: new Date(created) };
    const r = rand();
    if (u.role === 'provider' && chance(0.5)) {
      postDocs.push({ ...base, category: 'general', text: `${u.provider.businessName}: ${u.provider.description} Message me to book.` });
    } else if (r < 0.18) {
      postDocs.push({ ...base, category: 'general', text: fill(pick(D.GENERAL), area) });
    } else if (r < 0.32) {
      postDocs.push({ ...base, category: 'news', text: fill(pick(D.NEWS), area) });
    } else if (r < 0.47) {
      const [title, text] = pick(D.HELP);
      const old = NOW - created > 3 * DAY;
      postDocs.push({ ...base, category: 'help', title, text: fill(text, area), help: { status: old && chance(0.6) ? 'resolved' : 'open', offers: 0 } });
    } else if (r < 0.7) {
      const [title, text, price, condition, kind] = pick(D.SALE);
      const old = NOW - created > 5 * DAY;
      postDocs.push({
        ...base, category: 'sale', title: fill(title, area), text: fill(text, area), ...(price !== null && { price }),
        listing: { kind, ...(condition && { condition }), status: old && chance(0.45) ? 'sold' : chance(0.12) ? 'reserved' : 'available' },
        images: chance(0.4) ? shuffle(photos).slice(0, int(1, 3)) : [],
        ...(chance(0.45) && { contact: { email: u.email } }), // test-domain email only: no real phone numbers
      });
    } else if (r < 0.82) {
      const [title, kind, text] = pick(D.LOST);
      const old = NOW - created > 4 * DAY;
      postDocs.push({
        ...base, category: 'lost-found', title: fill(title, area), text: fill(text, area), images: chance(0.35) ? [pick(photos)] : [],
        lost: { kind, place: pick(D.LANDMARKS[area.key]), date: new Date(created - between(2, 30) * HOUR), status: old && chance(0.5) ? 'reunited' : 'open' },
        ...(chance(0.45) && { contact: { email: u.email } }),
      });
    } else {
      const [title, text, place, hours] = pick(D.EVENTS);
      // Half the events are coming up (some within 24 h, to exercise reminders), half are past
      const startsAt = chance(0.5) ? NOW + between(0.2, 21) * DAY : created + between(1, 6) * DAY;
      // Daytime in Dhaka (UTC+6): between 8 AM and 7 PM, on the hour or half hour
      const ev = new Date(startsAt); ev.setUTCHours(int(2, 13), pick([0, 30]), 0, 0);
      postDocs.push({ ...base, category: 'event', title, text: fill(text, area), event: { startsAt: ev, endsAt: new Date(ev.getTime() + hours * HOUR), place: fill(place, area), capacity: chance(0.3) ? int(20, 150) : undefined, going: 0, interested: 0 } });
    }
  }
  // Everyone active has posted at least once
  const posted = new Set(postDocs.map((p) => String(p.author)));
  for (const u of active.filter((x) => x.role !== 'admin' && !posted.has(String(x._id)))) {
    const area = areaOf(u);
    const created = NOW - between(1, 40) * DAY;
    postDocs.push({ author: u._id, category: 'general', text: fill(pick(D.GENERAL), area), location: u.location.approx, areaName: u.location.areaName, reactions: blank(), createdAt: new Date(created), updatedAt: new Date(created) });
  }
  // Moderation cases: spam and scams, some already hidden or removed by moderators
  const SPAM = ['EARN 50,000 BDT DAILY FROM HOME!!! No investment needed. Click the link in my bio NOW.', 'Original iPhone 15 Pro for only ৳15,000!!! Advance payment required, limited stock.', 'Cheap Facebook followers and likes. Inbox me.'];
  const spammers = users.filter((u) => u.status === 'suspended' && u.location?.approx);
  for (const s of spammers) {
    for (const text of SPAM) {
      const created = NOW - between(2, 12) * DAY;
      const removed = chance(0.6);
      postDocs.push({
        author: s._id, category: text.includes('iPhone') ? 'sale' : 'general', text, location: s.location.approx, areaName: s.location.areaName,
        ...(text.includes('iPhone') && { title: 'Original iPhone 15 Pro', price: 15000, listing: { kind: 'sell', condition: 'new', status: 'available' } }),
        status: removed ? 'removed' : 'hidden', moderation: { by: pick(mods)._id, reason: 'Scam / spam', at: new Date(created + between(1, 30) * HOUR) },
        reactions: blank(), createdAt: new Date(created), updatedAt: new Date(created),
      });
    }
  }
  const posts = await Post.insertMany(postDocs);
  const live = posts.filter((p) => p.status === 'active');

  // Shares: residents re-share useful posts with a note
  const shareDocs = [];
  for (const orig of shuffle(live.filter((p) => ['news', 'lost-found', 'event', 'help'].includes(p.category))).slice(0, 90)) {
    const who = pick(seers(orig.location.coordinates).filter((u) => !u._id.equals(orig.author)));
    if (!who) continue;
    const created = orig.createdAt.getTime() + between(1, 30) * HOUR;
    if (created > NOW) continue;
    shareDocs.push({ author: who._id, category: 'general', text: pick(['Sharing for visibility.', 'Please share!', 'Important for everyone nearby.', 'সবাই দেখুন।', '']), sharedFrom: orig._id, location: who.location.approx, areaName: who.location.areaName, reactions: blank(), createdAt: new Date(created), updatedAt: new Date(created) });
  }
  const shares = await Post.insertMany(shareDocs);
  const shareCount = new Map();
  for (const s of shares) shareCount.set(String(s.sharedFrom), (shareCount.get(String(s.sharedFrom)) ?? 0) + 1);
  const allLive = [...live, ...shares];
  console.log(`📝 ${posts.length + shares.length} posts (${shares.length} shares, ${posts.length - live.length} hidden or removed spam)`);

  /* ---- comments, replies, reactions ---- */
  const notes = [];
  const notify = (n) => { if (n.user && !(n.actor && String(n.user) === String(n.actor))) notes.push({ read: n.createdAt < NOW - 2 * DAY || chance(0.4), updatedAt: n.createdAt, ...n }); };
  const postLabel = (p) => clip(p.title || p.text || 'photo');

  const commentDocs = [];
  for (const p of allLive) {
    const pool = seers(p.location.coordinates).filter((u) => !u._id.equals(p.author));
    const n = Math.min(pool.length, chance(0.2) ? 0 : int(1, p.category === 'help' || p.category === 'sale' ? 7 : 5));
    for (const u of shuffle(pool).slice(0, n)) {
      const created = p.createdAt.getTime() + between(0.2, 30) * HOUR;
      if (created > NOW) continue;
      commentDocs.push({ post: p._id, author: u._id, text: pick(D.COMMENTS[p.category] ?? D.COMMENTS.general), reactions: blank(), createdAt: new Date(created), updatedAt: new Date(created) });
    }
  }
  const comments = await Comment.insertMany(commentDocs);
  const postById = new Map(allLive.map((p) => [String(p._id), p]));
  const replyDocs = [];
  for (const c of comments) {
    if (!chance(0.3)) continue;
    const p = postById.get(String(c.post));
    const responder = chance(0.7) ? byId.get(String(p.author)) : pick(seers(p.location.coordinates));
    if (!responder || responder._id.equals(c.author)) continue;
    const created = c.createdAt.getTime() + between(0.2, 8) * HOUR;
    if (created > NOW) continue;
    replyDocs.push({ post: c.post, parent: c._id, author: responder._id, text: pick(D.REPLIES), reactions: blank(), createdAt: new Date(created), updatedAt: new Date(created) });
  }
  const replies = await Comment.insertMany(replyDocs);
  const replyCount = new Map();
  for (const r of replies) replyCount.set(String(r.parent), (replyCount.get(String(r.parent)) ?? 0) + 1);
  const commentCount = new Map();
  for (const c of [...comments, ...replies]) commentCount.set(String(c.post), (commentCount.get(String(c.post)) ?? 0) + 1);
  const commentById = new Map(comments.map((c) => [String(c._id), c]));
  for (const c of comments) {
    const p = postById.get(String(c.post)); const actor = byId.get(String(c.author));
    notify({ user: p.author, actor: c.author, type: 'comment', ref: c._id, link: `/post/${p._id}`, message: `${actor.name} commented on your post: “${clip(c.text)}”`, createdAt: c.createdAt });
  }
  for (const r of replies) {
    const parent = commentById.get(String(r.parent)); const actor = byId.get(String(r.author));
    notify({ user: parent.author, actor: r.author, type: 'reply', ref: r._id, link: `/post/${r.post}`, message: `${actor.name} replied to your comment: “${clip(r.text)}”`, createdAt: r.createdAt });
  }

  const reactionDocs = [];
  const tally = new Map();
  const add = (targetType, target, user, type, created) => {
    reactionDocs.push({ user: user._id, targetType, target: target._id, type, createdAt: new Date(created) });
    const t = tally.get(String(target._id)) ?? { counts: blank(), total: 0 };
    t.counts[type]++; t.total++; tally.set(String(target._id), t);
  };
  const reactionFor = (p) => (/LOST|lost|Urgent|blood|হারিয়ে/.test(`${p.title} ${p.text}`) ? pick(['sad', 'sad', 'like', 'love']) : pick(['like', 'like', 'like', 'love', 'love', 'haha', 'wow']));
  for (const p of allLive) {
    const pool = seers(p.location.coordinates).filter((u) => !u._id.equals(p.author));
    const likers = shuffle(pool).slice(0, Math.min(pool.length, int(0, 22)));
    for (const u of likers) {
      const created = Math.min(NOW - 60e3, p.createdAt.getTime() + between(0.1, 40) * HOUR);
      add('post', p, u, reactionFor(p), created);
    }
    if (likers.length) {
      const last = likers.at(-1);
      notify({ user: p.author, actor: last._id, type: 'reaction', ref: p._id, link: `/post/${p._id}`, message: `${last.name} reacted to your post “${postLabel(p)}”`, createdAt: new Date(Math.min(NOW - 60e3, p.createdAt.getTime() + 6 * HOUR)) });
    }
  }
  for (const c of [...comments, ...replies]) {
    const p = postById.get(String(c.post));
    for (const u of shuffle(seers(p.location.coordinates)).slice(0, int(0, 4))) {
      if (!u._id.equals(c.author)) add('comment', c, u, 'like', Math.min(NOW - 60e3, c.createdAt.getTime() + between(0.1, 10) * HOUR));
    }
  }
  await Reaction.insertMany(reactionDocs);
  console.log(`💬 ${comments.length + replies.length} comments (${replies.length} replies) · ❤️  ${reactionDocs.length} reactions`);

  /* ---- RSVPs, help offers ---- */
  const rsvps = []; const offers = [];
  const postSet = new Map();
  for (const p of live.filter((x) => x.category === 'event')) {
    let going = 0; let interested = 0;
    for (const u of shuffle(seers(p.location.coordinates).filter((x) => !x._id.equals(p.author))).slice(0, int(2, 25))) {
      const status = chance(0.6) ? 'going' : 'interested';
      if (status === 'going') going++; else interested++;
      const created = Math.min(NOW - 60e3, p.createdAt.getTime() + between(0.5, 48) * HOUR);
      rsvps.push({ post: p._id, user: u._id, status, createdAt: new Date(created), updatedAt: new Date(created) });
      notify({ user: p.author, actor: u._id, type: 'rsvp', ref: p._id, link: `/post/${p._id}`, message: `${u.name} is ${status === 'going' ? 'going to' : 'interested in'} your event “${clip(p.title)}”`, createdAt: new Date(created) });
    }
    postSet.set(String(p._id), { 'event.going': going, 'event.interested': interested });
  }
  for (const p of live.filter((x) => x.category === 'help')) {
    const helpers = shuffle(seers(p.location.coordinates).filter((x) => !x._id.equals(p.author))).slice(0, int(0, 4));
    for (const u of helpers) {
      const created = Math.min(NOW - 60e3, p.createdAt.getTime() + between(0.3, 20) * HOUR);
      const message = pick(['I can help, sending you a message.', 'I have one you can borrow.', 'Free this evening, let me know.', '']) || undefined;
      offers.push({ post: p._id, user: u._id, message, createdAt: new Date(created), updatedAt: new Date(created) });
      notify({ user: p.author, actor: u._id, type: 'help_offer', ref: p._id, link: `/post/${p._id}`, message: `${u.name} offered to help${message ? `: “${clip(message)}”` : ' with your request'}`, createdAt: new Date(created) });
    }
    postSet.set(String(p._id), { 'help.offers': helpers.length });
  }
  await Rsvp.insertMany(rsvps);
  await HelpOffer.insertMany(offers);
  // Lost & found posts from the last 10 days notified neighbours within 2 km
  for (const p of live.filter((x) => x.category === 'lost-found' && x.createdAt > NOW - 10 * DAY)) {
    const verb = p.lost.kind === 'found' ? 'Found nearby' : 'Lost nearby';
    for (const u of active.filter((x) => !x._id.equals(p.author) && distanceKm(x.location.approx.coordinates, p.location.coordinates) <= Math.min(2, x.location.radiusKm))) {
      notify({ user: u._id, actor: p.author, type: 'lost_found', ref: p._id, link: `/post/${p._id}`, message: `${verb}: ${clip(p.title, 80)}${p.lost.place ? ` · ${clip(p.lost.place)}` : ''}`, createdAt: p.createdAt });
    }
  }
  for (const s of shares) {
    const orig = postById.get(String(s.sharedFrom)); const actor = byId.get(String(s.author));
    notify({ user: orig.author, actor: s.author, type: 'share', ref: s._id, link: `/post/${orig._id}`, message: `${actor.name} shared your post “${postLabel(orig)}”`, createdAt: s.createdAt });
  }
  // Write counters back onto posts and comments in one go
  const postOps = allLive.map((p) => {
    const t = tally.get(String(p._id));
    return { updateOne: { filter: { _id: p._id }, update: { $set: { reactions: t?.counts ?? blank(), reactionTotal: t?.total ?? 0, commentCount: commentCount.get(String(p._id)) ?? 0, shareCount: shareCount.get(String(p._id)) ?? 0, ...(postSet.get(String(p._id)) ?? {}) } } } };
  });
  await Post.bulkWrite(postOps);
  await Comment.bulkWrite([...comments, ...replies].map((c) => {
    const t = tally.get(String(c._id));
    return { updateOne: { filter: { _id: c._id }, update: { $set: { reactions: t?.counts ?? blank(), reactionTotal: t?.total ?? 0, replyCount: replyCount.get(String(c._id)) ?? 0 } } } };
  }));
  console.log(`📅 ${rsvps.length} RSVPs · 🤝 ${offers.length} help offers`);

  /* ---- services, reviews, bookings ---- */
  const serviceDocs = [];
  for (const u of providers) {
    const kind = D.SERVICE_KINDS[u.provider.category];
    const n = chance(0.3) ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const created = u.createdAt.getTime() + between(1, 10) * DAY;
      serviceDocs.push({
        provider: u._id, name: i === 0 ? u.provider.businessName : `${u.provider.businessName}: home visits`, category: u.provider.category,
        description: `${kind.desc} Based in ${u.location.areaName.split(',')[0]}. Book through Neighborly messages.`,
        priceInfo: pick(kind.price), hours: pick(kind.hours), location: u.location.approx, areaName: u.location.areaName,
        verified: chance(0.55), active: !(i === 1 && chance(0.2)), createdAt: new Date(created), updatedAt: new Date(created),
      });
    }
  }
  const services = await Service.insertMany(serviceDocs);
  const reach = (u) => Math.max(5, u.location.radiusKm * 2); // same rule the API uses for reviews
  const reviewDocs = [];
  for (const s of services) {
    const near = residents.filter((u) => distanceKm(u.location.approx.coordinates, s.location.coordinates) <= reach(u));
    for (const u of shuffle(near).slice(0, int(0, 12))) {
      const rating = pick([5, 5, 5, 5, 4, 4, 4, 3, 2, 1]);
      const created = Math.min(NOW - 60e3, s.createdAt.getTime() + between(1, 40) * DAY);
      reviewDocs.push({ service: s._id, author: u._id, rating, text: pick(D.REVIEW_TEXT[rating]), createdAt: new Date(created), updatedAt: new Date(created) });
      notify({ user: s.provider, actor: u._id, type: 'review', ref: s._id, link: `/services/${s._id}`, message: `${u.name} rated “${clip(s.name)}” ${'★'.repeat(rating)}`, createdAt: new Date(created) });
    }
  }
  await Review.insertMany(reviewDocs);
  await Service.bulkWrite(services.map((s) => {
    const mine = reviewDocs.filter((v) => v.service.equals(s._id));
    return { updateOne: { filter: { _id: s._id }, update: { $set: { ratingCount: mine.length, ratingAvg: mine.length ? mine.reduce((a, v) => a + v.rating, 0) / mine.length : 0 } } } };
  }));
  const requestDocs = [];
  const WORDS = { accepted: 'accepted', declined: 'declined', done: 'marked as done' };
  for (const s of shuffle(services.filter((x) => x.active))) {
    const near = residents.filter((u) => distanceKm(u.location.approx.coordinates, s.location.coordinates) <= reach(u));
    for (const u of shuffle(near).slice(0, int(0, 4))) {
      const created = NOW - Math.pow(rand(), 1.4) * 30 * DAY;
      const status = created > NOW - 2 * DAY ? pick(['pending', 'pending', 'accepted']) : pick(['done', 'done', 'accepted', 'declined', 'cancelled']);
      const pro = byId.get(String(s.provider));
      requestDocs.push({
        service: s._id, requester: u._id, provider: s.provider, details: pick(D.REQUEST_DETAILS[s.category]),
        preferredTime: pick(['Tomorrow evening', 'This Saturday', 'Any weekday after 5 PM', 'As soon as possible', undefined]), status,
        providerNote: status === 'accepted' ? pick(['Coming at 4 PM with tools.', 'See you Saturday morning.']) : status === 'declined' ? 'Fully booked this week, sorry!' : undefined,
        createdAt: new Date(created), updatedAt: new Date(created + 3 * HOUR),
      });
      notify({ user: s.provider, actor: u._id, type: 'service_request', ref: s._id, link: '/services?tab=requests', message: `${u.name} requested “${clip(s.name)}”: “${clip(requestDocs.at(-1).details)}”`, createdAt: new Date(created) });
      if (WORDS[status]) notify({ user: u._id, actor: pro._id, type: 'request_update', ref: s._id, link: '/services?tab=requests', message: `${pro.name} ${WORDS[status]} the request for “${clip(s.name)}”`, createdAt: new Date(Math.min(NOW - 60e3, created + 3 * HOUR)) });
    }
  }
  await ServiceRequest.insertMany(requestDocs);
  console.log(`🛠  ${services.length} services · ⭐ ${reviewDocs.length} reviews · 📋 ${requestDocs.length} bookings`);

  /* ---- conversations ---- */
  const convKeys = new Set();
  let msgCount = 0;
  async function chat(a, b, lines, startMs) {
    const key = [String(a._id), String(b._id)].sort().join(':');
    if (convKeys.has(key) || a._id.equals(b._id)) return;
    convKeys.add(key);
    const conv = await Conversation.create({ key, members: [a._id, b._id] });
    let t = startMs;
    const msgs = lines.map(([who, body, image], i) => { if (i) t += between(2, 40) * 60e3; return { conversation: conv._id, sender: who._id, body, ...(image && { image }), createdAt: new Date(t) }; });
    if (t > NOW) { const shift = t - NOW + 60e3; for (const m of msgs) m.createdAt = new Date(m.createdAt.getTime() - shift); } // keep order, end in the past
    const saved = await Message.insertMany(msgs);
    msgCount += saved.length;
    const last = saved.at(-1);
    const other = last.sender.equals(a._id) ? b : a;
    const unseen = chance(0.35); // the other person hasn't opened it yet
    await Conversation.updateOne({ _id: conv._id }, {
      lastMessage: { text: last.body ? clip(last.body, 140) : '📷 Photo', sender: last.sender, at: last.createdAt },
      unread: unseen ? { [String(other._id)]: 1 } : {},
      readAt: unseen ? { [String(last.sender)]: last.createdAt } : { [String(other._id)]: new Date(last.createdAt.getTime() + 5 * 60e3), [String(last.sender)]: last.createdAt },
    });
  }
  for (const p of shuffle(live.filter((x) => x.category === 'sale' && x.listing?.kind !== 'wanted')).slice(0, 110)) {
    const buyer = pick(seers(p.location.coordinates).filter((u) => !u._id.equals(p.author)));
    if (!buyer) continue;
    const seller = byId.get(String(p.author));
    const lines = D.CHAT_SALE(p.title).map(([w, t]) => [w === 'buyer' ? buyer : seller, t]);
    if (chance(0.4)) lines.splice(2, 0, [buyer, 'Could you send another photo?'], [seller, '', pick(photos)]); // photo message
    await chat(buyer, seller, lines, p.createdAt.getTime() + between(1, 20) * HOUR);
  }
  for (const r of shuffle(requestDocs).slice(0, 90)) {
    const client = byId.get(String(r.requester)); const pro = byId.get(String(r.provider));
    const s = services.find((x) => x._id.equals(r.service));
    await chat(client, pro, D.CHAT_SERVICE(s.name).map(([w, t]) => [w === 'client' ? client : pro, t]), r.createdAt.getTime() - between(1, 12) * HOUR);
  }
  for (let i = 0; i < 70; i++) {
    const a = pick(residents);
    const b = pick(seers(a.location.approx.coordinates).filter((u) => !u._id.equals(a._id)));
    if (!b) continue;
    await chat(a, b, pick(D.CHAT_GENERAL).map(([w, t]) => [w === 'a' ? a : b, t]), NOW - Math.pow(rand(), 1.5) * 20 * DAY);
  }
  // Everyone active has at least one conversation, with a neighbour nearby
  const talked = new Set([...convKeys].flatMap((k) => k.split(':')));
  for (const a of active.filter((x) => x.role !== 'admin' && !talked.has(String(x._id)))) {
    const near = seers(a.location.approx.coordinates).filter((u) => !u._id.equals(a._id) && u.role !== 'admin');
    const b = pick(near.length ? near : residents.filter((u) => !u._id.equals(a._id)));
    await chat(a, b, pick(D.CHAT_GENERAL).map(([w, t]) => [w === 'a' ? a : b, t]), NOW - Math.pow(rand(), 1.5) * 20 * DAY);
    talked.add(String(a._id)); talked.add(String(b._id));
  }
  console.log(`✉️  ${convKeys.size} conversations · ${msgCount} messages`);

  /* ---- emergency alerts ---- */
  const alertDocs = [];
  D.ALERTS.forEach(([title, message, severity], i) => {
    const mod = mods[i % mods.length];
    const area = areaOf(mod);
    const isActive = i < 3;
    const created = isActive ? NOW - between(0.5, 5) * HOUR : NOW - between(2, 25) * DAY;
    alertDocs.push({
      createdBy: mod._id, title: fill(title, area), message, severity, place: pick(D.LANDMARKS[area.key]), location: mod.location.approx, areaName: mod.location.areaName,
      radiusKm: pick([3, 4, 5]), status: isActive ? 'active' : 'resolved', resolvedAt: isActive ? undefined : new Date(created + between(2, 10) * HOUR),
      expiresAt: new Date(isActive ? NOW + between(6, 24) * HOUR : created + 12 * HOUR), createdAt: new Date(created), updatedAt: new Date(created),
    });
  });
  const alerts = await Alert.insertMany(alertDocs);
  for (const a of alerts) {
    const inRange = active.filter((u) => !u._id.equals(a.createdBy) && distanceKm(u.location.home?.coordinates ?? u.location.approx.coordinates, a.location.coordinates) <= a.radiusKm);
    await Alert.updateOne({ _id: a._id }, { notified: inRange.length });
    for (const u of inRange) notify({ user: u._id, actor: a.createdBy, type: 'alert', ref: a._id, link: '/alerts', message: `⚠ ${a.title}`, createdAt: a.createdAt });
  }
  console.log(`🚨 ${alerts.length} emergency alerts (3 active, in different areas)`);

  /* ---- reports & moderation ---- */
  const reportDocs = [];
  const spamPosts = posts.filter((p) => p.status !== 'active');
  for (const p of spamPosts) {
    for (const u of shuffle(seers(p.location.coordinates).filter((x) => !x._id.equals(p.author))).slice(0, int(1, 3))) {
      const created = p.createdAt.getTime() + between(0.2, 3) * HOUR;
      const handledAt = new Date(Math.min(NOW - 60e3, p.moderation.at.getTime() + between(0, 2) * HOUR));
      reportDocs.push({ reporter: u._id, targetType: 'post', target: p._id, post: p._id, reason: pick(['spam', 'scam']), details: pick(['Looks like a scam.', 'Asks for advance payment.', undefined]), status: 'actioned', handledBy: p.moderation.by, handledAt, note: 'Removed: scam / spam', createdAt: new Date(created), updatedAt: handledAt });
    }
  }
  // Some ordinary posts reported: a few still open, a few dismissed (some slowly, for the 24 h metric)
  for (const p of shuffle(live.filter((x) => x.category === 'general' || x.category === 'sale')).slice(0, 26)) {
    const reporter = pick(seers(p.location.coordinates).filter((x) => !x._id.equals(p.author)));
    if (!reporter) continue;
    const created = Math.max(p.createdAt.getTime(), NOW - between(0.2, 20) * DAY) + 60e3;
    const open = created > NOW - 2 * DAY && chance(0.7);
    const handledAt = open ? undefined : new Date(Math.min(NOW - 60e3, created + (chance(0.75) ? between(0.5, 20) : between(26, 60)) * HOUR));
    reportDocs.push({ reporter: reporter._id, targetType: 'post', target: p._id, post: p._id, reason: pick(['spam', 'inappropriate', 'false-info', 'other']), details: pick(['Is this an advertisement?', 'Seems misleading.', undefined]), status: open ? 'open' : 'dismissed', ...(handledAt && { handledBy: pick(mods)._id, handledAt, note: 'No rule broken' }), createdAt: new Date(created), updatedAt: handledAt ?? new Date(created) });
  }
  if (spammers[0]) {
    const target = pick(live.filter((x) => x.category === 'news'));
    const c = await Comment.create({ post: target._id, author: spammers[0]._id, text: 'You people complain about everything. Nobody cares.', reactions: blank(), createdAt: new Date(NOW - 20 * HOUR), updatedAt: new Date(NOW - 20 * HOUR) });
    await Post.updateOne({ _id: target._id }, { $inc: { commentCount: 1 } });
    const reporter = pick(seers(target.location.coordinates));
    reportDocs.push({ reporter: reporter._id, targetType: 'comment', target: c._id, post: target._id, reason: 'harassment', details: 'Rude and insulting.', status: 'open', createdAt: new Date(NOW - 18 * HOUR), updatedAt: new Date(NOW - 18 * HOUR) });
  }
  // One report per person per item
  const seen = new Set();
  const uniqueReports = reportDocs.filter((r) => { const k = `${r.reporter}:${r.targetType}:${r.target}`; if (seen.has(k)) return false; seen.add(k); return true; });
  await Report.collection.insertMany(uniqueReports.map((r) => ({ ...r }))); // keeps the backdated timestamps
  console.log(`🚩 ${uniqueReports.length} reports (${uniqueReports.filter((r) => r.status === 'open').length} open)`);

  /* ---- notifications ---- */
  const recentNotes = notes.filter((n) => n.createdAt > NOW - 21 * DAY);
  await Notification.collection.insertMany(recentNotes.map((n) => ({ ...n, createdAt: n.createdAt, updatedAt: n.updatedAt ?? n.createdAt })));
  console.log(`🔔 ${recentNotes.length} notifications`);

  /* ---- audit trail ---- */
  const events = [];
  const UA = ['Chrome on Android', 'Safari on iOS', 'Chrome on Windows', 'Chrome on macOS', 'Firefox on Windows'];
  const ev = (type, user, when, extra = {}) => events.push({ type, user: user._id, createdAt: new Date(when), ip: `103.${int(1, 220)}.${int(0, 250)}.${int(1, 250)}`, userAgent: pick(UA), ...extra });
  for (const u of users) {
    ev('register', u, u.createdAt.getTime());
    if (u.emailVerified) { ev('email_verified', u, u.createdAt.getTime() + 600e3); ev('location_updated', u, u.createdAt.getTime() + 900e3); }
    for (let i = 0; i < int(1, 5); i++) ev('login', u, NOW - between(0, 30) * DAY);
  }
  for (const m of mods) ev('role_changed', m, m.createdAt.getTime() + 2 * DAY, { actor: admin._id, meta: { from: 'resident', to: 'moderator' } });
  for (const s of spammers) ev('suspended', s, NOW - between(1, 10) * DAY, { actor: admin._id, meta: { reason: 'Repeated scam posts' } });
  for (const p of spamPosts) ev(p.status === 'removed' ? 'post_removed' : 'post_hidden', byId.get(String(p.author)), p.moderation.at.getTime(), { actor: p.moderation.by, meta: { reason: 'Scam / spam' } });
  const locked = pick(residents);
  ev('login_failed', locked, NOW - 30 * HOUR); ev('login_failed', locked, NOW - 29.9 * HOUR); ev('account_locked', locked, NOW - 29.8 * HOUR);
  await AuditEvent.collection.insertMany(events);
  console.log(`🧾 ${events.length} audit events`);

  /* ---- private buildings: managers, verified residents, applications, posts ---- */
  const b = await seedBuildings({ rand, pick, active, admin, NOW });
  console.log(`🏢 ${b.buildings} private buildings · ${b.members} verified residents (plus waiting, info-requested, rejected and expired applications)`);

  return { users, residents, providers, mods, admin };
}

/* ------------------------------------------------------------------- main */
try {
  await connectDB();
  const existing = await counts();
  const wantReset = process.argv.includes('--reset');
  if (existing.n && !wantReset) {
    console.log(`✅ The test community already exists (${existing.n} accounts ending in ${DOMAIN}). Nothing changed.`);
    console.log('   Run with --reset to delete and rebuild it.');
  } else {
    if (existing.n) { await reset(existing.ids); console.log(`♻️  Removed the previous test community (${existing.n} accounts)`); }
    const { residents, providers, mods } = await build();
    const sample = (list, n) => list.slice(0, n).map((u) => `   ${u.email.padEnd(46)} ${u.role.padEnd(10)} ${u.location.areaName}`).join('\n');
    const spread = (list) => D.AREAS.map(([, name]) => list.find((u) => u.location.areaName === name)).filter(Boolean);
    console.log(`\n✅ Test community ready. Every account's password: ${PASSWORD}`);
    console.log(`   admin${DOMAIN.padEnd(41)} admin`);
    console.log(sample(mods, 5));
    console.log(sample(spread(providers), 6));
    console.log(sample(spread(residents), 12));
  }
} catch (err) {
  console.error('❌ Seeding failed:', err);
  process.exitCode = 1;
} finally {
  await disconnectDB();
}
