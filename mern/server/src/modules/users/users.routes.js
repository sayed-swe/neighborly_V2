import { Router } from 'express';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { User, SERVICE_CATEGORIES } from './user.model.js';
import { Session } from '../auth/session.model.js';
import { AuditEvent } from '../audit/audit.model.js';
import { audit } from '../audit/audit.service.js';
import { authenticate, requireVerified, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { name } from '../auth/auth.schemas.js';
import { approximate, COMMUNITY_RADIUS_KM, point } from '../../utils/geo.js';
import { errors } from '../../utils/AppError.js';
import { clearRefreshCookie } from '../auth/token.service.js';
import { clean } from '../../utils/profanity.js';
import { imageExists, isImageUrl } from '../uploads/storage.js';
import { exportLimiter, commentLimiter } from '../../middleware/security.js';
import { Follow } from './follow.model.js';
import { notify } from '../notifications/notify.js';
import { Block, isBlockedBetween } from './block.model.js';
import { Post, Comment, Reaction, Report, Rsvp, HelpOffer } from '../posts/models.js';
import { Service, Review, ServiceRequest } from '../services/models.js';
import { Message } from '../messages/messages.routes.js';
import { Notification } from '../notifications/notification.model.js';

const r = Router();
r.use(authenticate, requireVerified);

const profileSchema = z.strictObject({
  name: name.optional(),
  bio: clean(z.string().trim().max(280)).optional(),
  lang: z.enum(['en', 'bn']).optional(),
  provider: z
    .strictObject({
      businessName: z.string().trim().min(2).max(80),
      category: z.enum(SERVICE_CATEGORIES),
      description: z.string().trim().max(500).optional(),
    })
    .optional(),
});

r.patch('/me', requirePermission('profile:update'), validate({ body: profileSchema }), async (req, res) => {
  const { provider, ...rest } = req.body;
  if (provider && req.user.role !== 'provider') throw errors.forbidden('Only service providers have a business profile');
  Object.assign(req.user, rest);
  if (provider) req.user.provider = provider;
  await req.user.save();
  res.json({ user: req.user.toJSON() });
});

// Profile photo: upload through /api/uploads first (metadata stripped), then point the profile at it
r.put('/me/avatar', requirePermission('profile:update'), validate({ body: z.strictObject({ url: z.string().max(500).refine((u) => isImageUrl(u), 'Invalid image') }) }), async (req, res) => {
  if (!(await imageExists(req.body.url))) throw errors.badRequest('That photo is no longer available. Upload it again.', 'BAD_IMAGE');
  req.user.avatarUrl = req.body.url;
  await req.user.save();
  res.json({ user: req.user.toJSON() });
});

r.delete('/me/avatar', requirePermission('profile:update'), async (req, res) => {
  req.user.avatarUrl = undefined;
  await req.user.save();
  res.json({ user: req.user.toJSON() });
});

const locationSchema = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  areaName: z.string().trim().min(2).max(120),
  radiusKm: z.number().optional(), // ignored: the community radius is fixed
});

r.put('/me/location', validate({ body: locationSchema }), async (req, res) => {
  const { lat, lng, areaName } = req.body;
  // The community address is permanent: set once, then only after an admin allows a move
  if (req.user.location?.approx && !req.user.location.changeAllowed) {
    throw errors.forbidden('Your community address is locked. Ask an admin if you have moved home.', 'HOME_LOCKED');
  }
  req.user.location = {
    home: point([lng, lat]),
    approx: point(approximate([lng, lat])),
    areaName,
    radiusKm: COMMUNITY_RADIUS_KM,
    changeAllowed: false,
  };
  req.user.onboardingComplete = true;
  await req.user.save();
  audit(req, 'location_updated', { user: req.user._id });
  res.json({ user: req.user.toJSON() });
});


/** How many verified neighbours are within the user's radius (counted from exact homes, never exposed). */
r.get('/me/nearby-count', async (req, res) => {
  const me = await User.findById(req.user._id).select('+location.home');
  if (!me.location?.home) return res.json({ count: 0 });
  const count = await User.countDocuments({
    _id: { $ne: me._id },
    emailVerified: true,
    status: 'active',
    'location.home': { $geoWithin: { $centerSphere: [me.location.home.coordinates, COMMUNITY_RADIUS_KM / 6378.1] } },
  });
  res.json({ count, radiusKm: COMMUNITY_RADIUS_KM });
});

/* ---------------- blocking ---------------- */
r.get('/me/blocked', async (req, res) => {
  const rows = await Block.find({ blocker: req.user._id }).sort({ createdAt: -1 }).populate('blocked', 'name avatarUrl role location.areaName').lean();
  res.json({ members: rows.filter((x) => x.blocked).map((x) => ({ id: x.blocked._id, name: x.blocked.name, avatarUrl: x.blocked.avatarUrl, areaName: x.blocked.location?.areaName, blockedAt: x.createdAt })) });
});

const memberParams = validate({ params: z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id') }) });

r.put('/:id/block', memberParams, async (req, res) => {
  const target = await User.findById(req.valid.params.id).select('_id role');
  if (!target) throw errors.notFound('Member not found');
  if (target._id.equals(req.user._id)) throw errors.badRequest('You can’t block yourself.', 'SELF_BLOCK');
  if (['moderator', 'admin'].includes(target.role)) throw errors.badRequest('Moderators and admins can’t be blocked. Report a problem instead.', 'CANT_BLOCK_STAFF');
  await Block.updateOne({ blocker: req.user._id, blocked: target._id }, { $setOnInsert: { blocker: req.user._id, blocked: target._id } }, { upsert: true });
  await Follow.deleteMany({ $or: [{ follower: req.user._id, following: target._id }, { follower: target._id, following: req.user._id }] });
  res.json({ blocked: true });
});

r.delete('/:id/block', memberParams, async (req, res) => {
  await Block.deleteOne({ blocker: req.user._id, blocked: req.valid.params.id });
  res.json({ blocked: false });
});

/** Public profile: what other members may see. Never the email or the exact home. */
r.get('/:id/profile', validate({ params: z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id') }) }), async (req, res) => {
  const u = await User.findOne({ _id: req.valid.params.id, emailVerified: true }).lean();
  if (!u) throw errors.notFound('Member not found');
  const [blockedByMe, blockedMe] = await Promise.all([
    Block.exists({ blocker: req.user._id, blocked: u._id }), Block.exists({ blocker: u._id, blocked: req.user._id }),
  ]);
  if (blockedMe) throw errors.notFound('Member not found'); // to them, you simply aren't there
  const { Post } = await import('../posts/models.js');
  const { Service } = await import('../services/models.js');
  const [posts, services, followers, following, isFollowing] = await Promise.all([
    Post.countDocuments({ author: u._id, status: 'active' }),
    Service.countDocuments({ provider: u._id, active: true }),
    Follow.countDocuments({ following: u._id }),
    Follow.countDocuments({ follower: u._id }),
    Follow.exists({ follower: req.user._id, following: u._id }),
  ]);
  res.json({
    profile: {
      id: u._id, name: u.name, avatarUrl: u.avatarUrl, role: u.role, bio: u.bio, areaName: u.location?.areaName,
      joinedAt: u.createdAt, suspended: u.status === 'suspended',
      provider: u.role === 'provider' ? { businessName: u.provider?.businessName, category: u.provider?.category, description: u.provider?.description } : undefined,
      stats: { posts, services, followers, following }, isMe: String(u._id) === String(req.user._id), isFollowing: Boolean(isFollowing),
      blockedByMe: Boolean(blockedByMe), canBlock: !['moderator', 'admin'].includes(u.role),
    },
  });
});

/* ---------------- following ---------------- */
const memberId = z.strictObject({ id: z.string().regex(/^[a-f0-9]{24}$/, 'Invalid id') });

r.put('/:id/follow', commentLimiter, validate({ params: memberId }), async (req, res) => {
  const target = await User.findOne({ _id: req.valid.params.id, emailVerified: true, status: 'active' }).select('_id');
  if (!target) throw errors.notFound('Member not found');
  if (target._id.equals(req.user._id)) throw errors.badRequest('You can’t follow yourself.', 'SELF_FOLLOW');
  if (await isBlockedBetween(req.user._id, target._id)) throw errors.forbidden('You can’t follow this member.', 'BLOCKED');
  const r0 = await Follow.updateOne({ follower: req.user._id, following: target._id }, { $setOnInsert: { follower: req.user._id, following: target._id } }, { upsert: true });
  if (r0.upsertedCount) {
    notify({ user: target._id, actor: req.user._id, type: 'follow', ref: req.user._id, link: `/u/${req.user._id}`, dedupe: true, message: `${req.user.name} started following you` });
  }
  res.json({ following: true, followers: await Follow.countDocuments({ following: target._id }) });
});

r.delete('/:id/follow', validate({ params: memberId }), async (req, res) => {
  await Follow.deleteOne({ follower: req.user._id, following: req.valid.params.id });
  res.json({ following: false, followers: await Follow.countDocuments({ following: req.valid.params.id }) });
});

const presentMember = (u) => ({ id: u._id, name: u.name, avatarUrl: u.avatarUrl, role: u.role, areaName: u.location?.areaName });

// Followers / following lists, newest first (public, like the counts)
for (const [path, mine, theirs] of [['followers', 'following', 'follower'], ['following', 'follower', 'following']]) {
  r.get(`/:id/${path}`, validate({ params: memberId }), async (req, res) => {
    const rows = await Follow.find({ [mine]: req.valid.params.id }).sort({ createdAt: -1 }).limit(200)
      .populate({ path: theirs, select: 'name avatarUrl role location.areaName status', match: { status: 'active' } }).lean();
    res.json({ members: rows.map((x) => x[theirs]).filter(Boolean).map(presentMember) });
  });
}

r.get('/me/activity', async (req, res) => {
  const events = await AuditEvent.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(20).select('type ip userAgent createdAt').lean();
  res.json({ events: events.map(({ _id, ...e }) => ({ id: _id, ...e })) });
});

/* Download my data: everything this account created, as one JSON file.
   Left out on purpose: secrets (password hash, token hashes), the exact home point (never
   leaves the server; the approximate area is included) and other people's messages. */
const strip = (rows, ...drop) => rows.map(({ _id, __v, ...rest }) => {
  for (const k of drop) delete rest[k];
  return { id: _id, ...rest };
});

r.get('/me/export', exportLimiter, async (req, res) => {
  const me = req.user._id;
  const [user, posts, comments, reactions, rsvps, helpOffers, services, reviews, serviceRequests, reports, messages, notifications, sessions, activity] = await Promise.all([
    User.findById(me),
    Post.find({ author: me }).lean(),
    Comment.find({ author: me }).lean(),
    Reaction.find({ user: me }).lean(),
    Rsvp.find({ user: me }).lean(),
    HelpOffer.find({ user: me }).lean(),
    Service.find({ provider: me }).lean(),
    Review.find({ author: me }).lean(),
    ServiceRequest.find({ requester: me }).lean(),
    Report.find({ reporter: me }).select('targetType target reason details status createdAt').lean(),
    Message.find({ sender: me }).select('conversation body image createdAt').lean(),
    Notification.find({ user: me }).lean(),
    Session.find({ user: me }).select('userAgent ip createdAt lastUsedAt expiresAt revokedAt revokedReason').lean(),
    AuditEvent.find({ user: me }).select('type ip userAgent createdAt').lean(),
  ]);

  audit(req, 'data_exported', { user: me });
  const file = `neighborly-data-${new Date().toISOString().slice(0, 10)}.json`;
  res.set({ 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' });
  res.json({
    exportedAt: new Date().toISOString(),
    profile: user.toJSON(),
    posts: strip(posts, 'moderation'),
    comments: strip(comments),
    reactions: strip(reactions),
    rsvps: strip(rsvps),
    helpOffers: strip(helpOffers),
    services: strip(services),
    reviewsWritten: strip(reviews),
    serviceRequestsSent: strip(serviceRequests),
    reportsFiled: strip(reports),
    messagesSent: strip(messages),
    // NID numbers stay encrypted and are left out; only the last 4 digits are included
    buildingApplications: strip(await (await import('../communities/models.js')).Membership.find({ user: me }).select('-nidSealed -document').populate('community', 'name address').lean()),
    notifications: strip(notifications),
    sessions: strip(sessions),
    securityActivity: strip(activity),
  });
});

r.delete('/me', validate({ body: z.strictObject({ password: z.string().min(1).max(128) }) }), async (req, res) => {
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(req.body.password, user.passwordHash))) {
    throw errors.badRequest('Password is incorrect', 'VALIDATION_ERROR', { fields: { password: 'Password is incorrect' } });
  }
  if (user.role === 'admin' && (await User.countDocuments({ role: 'admin', status: 'active' })) <= 1) {
    throw errors.conflict('You are the last admin. Promote someone else first.', 'LAST_ADMIN');
  }
  await Session.deleteMany({ user: user._id });
  // Building applications, their private documents and management roles go with the account
  const { Membership, CommunityDocument, Community } = await import('../communities/models.js');
  await Promise.all([
    Membership.deleteMany({ user: user._id }), CommunityDocument.deleteMany({ owner: user._id }),
    Community.updateMany({ managers: user._id }, { $pull: { managers: user._id } }),
  ]);
  await User.deleteOne({ _id: user._id });
  audit(req, 'account_deleted', { meta: { userId: user._id.toString() } });
  clearRefreshCookie(res);
  res.status(204).end();
});

export default r;
