import { Router } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { User } from '../users/user.model.js';
import { authenticate, requireVerified } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { commentLimiter } from '../../middleware/security.js';
import { errors } from '../../utils/AppError.js';
import { clean } from '../../utils/profanity.js';
import { COMMUNITY_RADIUS_KM, distanceKm } from '../../utils/geo.js';
import { imageExists, isImageUrl } from '../uploads/storage.js';
import { Block, hiddenIds, isBlockedBetween } from '../users/block.model.js';

const { Schema } = mongoose;

/* 1-to-1 DMs (key = sorted ids) and area group chats (isGroup = true, key = "group:<id>").
   `unread` counts per member keep the badge query cheap; `readAt` per member drives "Seen". */
const conversationSchema = new Schema(
  {
    isGroup: { type: Boolean, default: false, index: true },
    name: { type: String, trim: true, maxlength: 80 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    members: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User' }],
      validate: (v) => v.length >= 2 && v.length <= 50,
    },
    key: { type: String, required: true, unique: true },
    lastMessage: { text: String, sender: Schema.Types.ObjectId, at: Date },
    unread: { type: Map, of: Number, default: {} },
    readAt: { type: Map, of: Date, default: {} },
    typingAt: { type: Map, of: Date, default: {} }, // last keystroke ping per member
  },
  { timestamps: true },
);
conversationSchema.index({ members: 1, 'lastMessage.at': -1 });
export const Conversation = mongoose.model('Conversation', conversationSchema);

const messageSchema = new Schema(
  {
    conversation: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    sender: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, trim: true, maxlength: 2000, default: '' },
    image: { type: String, maxlength: 300 }, // an uploaded photo (/api/uploads/… or our Cloudinary folder)
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
messageSchema.index({ conversation: 1, createdAt: -1, _id: -1 });
export const Message = mongoose.model('Message', messageSchema);

const TYPING_MS = 6000; // a ping counts as "typing" for this long

const r = Router();
r.use(authenticate, requireVerified);
const oid = z.string().refine(mongoose.isValidObjectId, 'Invalid id');

const presentPerson = (u) => (
  u
    ? { id: u._id, name: u.name, avatarUrl: u.avatarUrl, role: u.role, areaName: u.location?.areaName }
    : { id: null, name: 'Deleted user' }
);

async function loadConversation(req) {
  const c = await Conversation.findOne({ _id: req.valid.params.id, members: req.user._id }); // members only
  if (!c) throw errors.notFound('Conversation not found');
  return c;
}

function userCoords(u) {
  return u?.location?.home?.coordinates ?? u?.location?.approx?.coordinates ?? null;
}

async function validateAreaMembers(creatorId, candidateIds) {
  const uniqueIds = [...new Set(candidateIds.map(String))].filter((id) => id !== String(creatorId));
  if (uniqueIds.length === 0) throw errors.badRequest('Select at least one neighbour from your area.');

  const me = await User.findById(creatorId).select('+location.home name avatarUrl role location.areaName location.approx').lean();
  const myCoords = userCoords(me);
  if (!myCoords) throw errors.badRequest('Set your home area first.', 'NO_LOCATION');

  const candidates = await User.find({
    _id: { $in: uniqueIds },
    emailVerified: true,
    status: 'active',
  })
    .select('+location.home name avatarUrl role location.areaName location.approx')
    .lean();

  if (candidates.length !== uniqueIds.length) {
    throw errors.badRequest('One or more selected members are unavailable.');
  }

  const blocked = await Block.exists({
    $or: [
      { blocker: creatorId, blocked: { $in: uniqueIds } },
      { blocked: creatorId, blocker: { $in: uniqueIds } },
    ],
  });
  if (blocked) throw errors.forbidden('You can’t add a blocked member.', 'BLOCKED');

  for (const m of candidates) {
    const theirCoords = userCoords(m);
    if (!theirCoords || distanceKm(myCoords, theirCoords) > COMMUNITY_RADIUS_KM + 0.5) {
      throw errors.forbidden(`${m.name} is outside your ${COMMUNITY_RADIUS_KM} km area.`, 'OUT_OF_AREA');
    }
  }

  return { me, candidates };
}

r.get('/', async (req, res) => {
  const hidden = await hiddenIds(req.user._id);
  const rows = await Conversation.find({
    $or: [
      { isGroup: true, members: req.user._id },
      { isGroup: { $ne: true }, members: { $eq: req.user._id, $nin: hidden }, 'lastMessage.at': { $exists: true } },
    ],
  })
    .sort({ 'lastMessage.at': -1, updatedAt: -1 })
    .limit(100)
    .populate('members', 'name avatarUrl role location.areaName')
    .lean();

  const me = String(req.user._id);
  res.json({
    conversations: rows.map((c) => {
      const isGroup = Boolean(c.isGroup);
      const senderObj = c.lastMessage?.sender
        ? c.members.find((m) => String(m._id) === String(c.lastMessage.sender))
        : null;
      return {
        id: c._id,
        isGroup,
        name: isGroup ? c.name : null,
        memberCount: c.members.length,
        members: isGroup ? c.members.map(presentPerson) : undefined,
        with: isGroup ? null : presentPerson(c.members.find((m) => String(m._id) !== me)),
        lastMessage: c.lastMessage
          ? {
              text: c.lastMessage.text,
              mine: String(c.lastMessage.sender) === me,
              senderName: senderObj?.name?.split(' ')[0] ?? null,
              at: c.lastMessage.at,
            }
          : null,
        unread: c.unread?.[me] ?? 0,
        updatedAt: c.updatedAt,
      };
    }),
  });
});

r.get('/unread-count', async (req, res) => {
  const me = String(req.user._id);
  const hidden = await hiddenIds(req.user._id);
  const [agg] = await Conversation.aggregate([
    {
      $match: {
        $or: [
          { isGroup: true, members: req.user._id },
          { isGroup: { $ne: true }, members: { $eq: req.user._id, $nin: hidden } },
        ],
      },
    },
    { $group: { _id: null, n: { $sum: { $ifNull: [`$unread.${me}`, 0] } } } },
  ]);
  res.json({ count: agg?.n ?? 0 });
});

// Verified neighbours within the user's community radius (for creating / adding to group chats)
r.get('/neighbors', validate({ query: z.object({ q: z.string().trim().max(60).optional() }) }), async (req, res) => {
  const me = await User.findById(req.user._id).select('+location.home location.approx location.areaName').lean();
  const myCoords = userCoords(me);
  if (!myCoords) return res.json({ neighbors: [], hasLocation: false, areaName: null, radiusKm: COMMUNITY_RADIUS_KM });

  const hidden = await hiddenIds(req.user._id);
  const filter = {
    _id: { $ne: req.user._id, $nin: hidden },
    emailVerified: true,
    status: 'active',
  };
  if (me.location?.home?.coordinates) {
    filter['location.home'] = { $geoWithin: { $centerSphere: [me.location.home.coordinates, COMMUNITY_RADIUS_KM / 6378.1] } };
  } else {
    filter['location.approx'] = { $geoWithin: { $centerSphere: [myCoords, COMMUNITY_RADIUS_KM / 6378.1] } };
  }
  const q = req.valid.query.q?.trim();
  if (q) {
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { 'location.areaName': rx }];
  }

  const rows = await User.find(filter)
    .select('name avatarUrl role location.areaName location.approx')
    .limit(60)
    .lean();

  const myApprox = me.location?.approx?.coordinates ?? myCoords;
  const neighbors = rows
    .map((u) => {
      const approx = u.location?.approx?.coordinates;
      const dist = approx ? Math.round(distanceKm(myApprox, approx) * 10) / 10 : null;
      return {
        id: u._id,
        name: u.name,
        avatarUrl: u.avatarUrl,
        role: u.role,
        areaName: u.location?.areaName ?? null,
        distanceKm: dist,
      };
    })
    .sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999) || a.name.localeCompare(b.name));

  res.json({ neighbors, hasLocation: true, areaName: me.location?.areaName ?? null, radiusKm: COMMUNITY_RADIUS_KM });
});

// Find or start a 1-to-1 conversation with someone
r.post('/', validate({ body: z.strictObject({ userId: oid }) }), async (req, res) => {
  const other = await User.findById(req.body.userId).select('name avatarUrl role status emailVerified location.areaName');
  if (!other || !other.emailVerified) throw errors.notFound('That member can’t be found.');
  if (other._id.equals(req.user._id)) throw errors.badRequest('You can’t message yourself.', 'SELF_MESSAGE');
  if (other.status === 'suspended') throw errors.badRequest('This member is not available.', 'UNAVAILABLE');
  if (await isBlockedBetween(req.user._id, other._id)) throw errors.forbidden('You can’t message this member.', 'BLOCKED');
  const key = [String(req.user._id), String(other._id)].sort().join(':');
  const c = await Conversation.findOneAndUpdate(
    { key },
    { $setOnInsert: { key, isGroup: false, members: [req.user._id, other._id] } },
    { upsert: true, returnDocument: 'after' },
  );
  res.status(201).json({ id: c._id, with: presentPerson(other) });
});

// Create an area group chat
r.post(
  '/groups',
  commentLimiter,
  validate({
    body: z.strictObject({
      name: clean(z.string().trim().min(2, 'Add a group name').max(80)),
      memberIds: z.array(oid).min(1, 'Add at least one neighbour').max(49),
    }),
  }),
  async (req, res) => {
    const { me, candidates } = await validateAreaMembers(req.user._id, req.body.memberIds);
    const members = [me._id, ...candidates.map((m) => m._id)];
    const c = await Conversation.create({
      isGroup: true,
      name: req.body.name,
      createdBy: req.user._id,
      members,
      key: `group:${new mongoose.Types.ObjectId()}`,
    });
    res.status(201).json({
      id: c._id,
      isGroup: true,
      name: c.name,
      memberCount: members.length,
      members: [presentPerson(me), ...candidates.map(presentPerson)],
    });
  },
);

const cursor = z.string().regex(/^\d{10,14}_[a-f0-9]{24}$/);
r.get('/:id/messages', validate({ params: z.strictObject({ id: oid }), query: z.object({ before: cursor.optional(), after: cursor.optional() }) }), async (req, res) => {
  const c = await loadConversation(req);
  const { before, after } = req.valid.query;
  const filter = { conversation: c._id };
  const cut = (v, op) => {
    const [ms, id] = v.split('_');
    const t = new Date(Number(ms));
    return { $or: [{ createdAt: { [op]: t } }, { createdAt: t, _id: { [op]: new mongoose.Types.ObjectId(id) } }] };
  };
  if (before) Object.assign(filter, cut(before, '$lt'));
  if (after) Object.assign(filter, cut(after, '$gt'));
  const rows = await Message.find(filter).sort({ createdAt: after ? 1 : -1, _id: after ? 1 : -1 }).limit(after ? 100 : 31).lean();
  const hasMore = !after && rows.length > 30;
  const page = after ? rows : rows.slice(0, 30).reverse();

  if (!c.isGroup) {
    const other = c.members.find((m) => !m.equals(req.user._id));
    const otherUser = await User.findById(other).select('name avatarUrl role location.areaName').lean();
    return res.json({
      isGroup: false,
      with: presentPerson(otherUser),
      seenAt: c.readAt?.get(String(other)) ?? null, // when the other member last read the thread
      typing: Date.now() - (c.typingAt?.get(String(other))?.getTime() ?? 0) < TYPING_MS,
      messages: page.map((m) => ({ id: m._id, body: m.body, image: m.image, mine: m.sender.equals(req.user._id), createdAt: m.createdAt, cursor: `${m.createdAt.getTime()}_${m._id}` })),
      hasMore,
    });
  }

  const memberDocs = await User.find({ _id: { $in: c.members } }).select('name avatarUrl role location.areaName').lean();
  const memberMap = new Map(memberDocs.map((u) => [String(u._id), u]));
  const meStr = String(req.user._id);
  const otherMembers = memberDocs.filter((u) => String(u._id) !== meStr);

  const otherReadTimes = otherMembers
    .map((u) => c.readAt?.get(String(u._id))?.getTime() ?? 0)
    .filter((t) => t > 0);
  const seenAt = otherReadTimes.length ? new Date(Math.max(...otherReadTimes)) : null;

  const typingUsers = otherMembers
    .filter((u) => Date.now() - (c.typingAt?.get(String(u._id))?.getTime() ?? 0) < TYPING_MS)
    .map((u) => u.name.split(' ')[0]);

  res.json({
    isGroup: true,
    name: c.name,
    createdBy: c.createdBy,
    members: memberDocs.map(presentPerson),
    seenAt,
    typing: typingUsers.length > 0,
    typingUsers,
    messages: page.map((m) => ({
      id: m._id,
      body: m.body,
      image: m.image,
      mine: m.sender.equals(req.user._id),
      sender: presentPerson(memberMap.get(String(m.sender))),
      createdAt: m.createdAt,
      cursor: `${m.createdAt.getTime()}_${m._id}`,
    })),
    hasMore,
  });
});

const messageBody = z.strictObject({
  body: clean(z.string().trim().max(2000)).default(''),
  image: z.string().max(300).refine((u) => isImageUrl(u), 'Invalid image').optional(),
}).refine((v) => v.body || v.image, { path: ['body'], message: 'Write a message or add a photo' });

r.post('/:id/messages', commentLimiter, validate({ params: z.strictObject({ id: oid }), body: messageBody }), async (req, res) => {
  const c = await loadConversation(req);
  if (!c.isGroup) {
    const other = c.members.find((m) => !m.equals(req.user._id));
    const otherUser = await User.findById(other).select('status');
    if (!otherUser || otherUser.status === 'suspended') throw errors.badRequest('This member is not available.', 'UNAVAILABLE');
    if (await isBlockedBetween(req.user._id, other)) throw errors.forbidden('You can’t message this member.', 'BLOCKED');
  }
  if (req.body.image && !(await imageExists(req.body.image))) throw errors.badRequest('That photo is no longer available. Send it again.', 'BAD_IMAGE');

  const m = await Message.create({ conversation: c._id, sender: req.user._id, body: req.body.body, image: req.body.image });
  const unreadInc = {};
  for (const memberId of c.members) {
    if (!memberId.equals(req.user._id)) unreadInc[`unread.${memberId}`] = 1;
  }

  await Conversation.updateOne(
    { _id: c._id },
    {
      lastMessage: { text: m.body ? m.body.slice(0, 140) : '📷 Photo', sender: req.user._id, at: m.createdAt },
      ...(Object.keys(unreadInc).length ? { $inc: unreadInc } : {}),
      $unset: { [`typingAt.${req.user._id}`]: 1 }, // sending ends "typing"
    },
  );

  res.status(201).json({
    message: {
      id: m._id,
      body: m.body,
      image: m.image,
      mine: true,
      ...(c.isGroup ? { sender: presentPerson(req.user) } : {}),
      createdAt: m.createdAt,
      cursor: `${m.createdAt.getTime()}_${m._id}`,
    },
  });
});

r.patch('/:id', validate({ params: z.strictObject({ id: oid }), body: z.strictObject({ name: clean(z.string().trim().min(2).max(80)) }) }), async (req, res) => {
  const c = await loadConversation(req);
  if (!c.isGroup) throw errors.badRequest('Only group chats can be renamed.');
  c.name = req.body.name;
  await c.save();
  res.json({ id: c._id, name: c.name });
});

r.post('/:id/members', commentLimiter, validate({ params: z.strictObject({ id: oid }), body: z.strictObject({ memberIds: z.array(oid).min(1).max(49) }) }), async (req, res) => {
  const c = await loadConversation(req);
  if (!c.isGroup) throw errors.badRequest('Only group chats support adding members.');
  const existing = new Set(c.members.map(String));
  const incoming = req.body.memberIds.map(String).filter((id) => !existing.has(id));
  if (incoming.length === 0) return res.json({ added: 0, memberCount: c.members.length });
  if (c.members.length + incoming.length > 50) throw errors.badRequest('Group chats can have up to 50 members.');
  const { candidates } = await validateAreaMembers(req.user._id, incoming);
  const newIds = candidates.map((u) => u._id);
  await Conversation.updateOne({ _id: c._id }, { $addToSet: { members: { $each: newIds } } });
  const updated = await Conversation.findById(c._id).populate('members', 'name avatarUrl role location.areaName').lean();
  res.json({ added: newIds.length, members: updated.members.map(presentPerson) });
});

r.post('/:id/leave', validate({ params: z.strictObject({ id: oid }) }), async (req, res) => {
  const c = await loadConversation(req);
  if (!c.isGroup) throw errors.badRequest('You can only leave group chats.');
  const remaining = c.members.filter((m) => !m.equals(req.user._id));
  if (remaining.length === 0) {
    await Promise.all([Message.deleteMany({ conversation: c._id }), Conversation.deleteOne({ _id: c._id })]);
  } else {
    await Conversation.updateOne(
      { _id: c._id },
      {
        $pull: { members: req.user._id },
        $unset: { [`unread.${req.user._id}`]: 1, [`readAt.${req.user._id}`]: 1, [`typingAt.${req.user._id}`]: 1 },
      },
    );
  }
  res.json({ left: true });
});

r.post('/:id/typing', validate({ params: z.strictObject({ id: oid }) }), async (req, res) => {
  const c = await loadConversation(req);
  await Conversation.updateOne({ _id: c._id }, { $set: { [`typingAt.${req.user._id}`]: new Date() } });
  res.status(204).end();
});

r.post('/:id/read', validate({ params: z.strictObject({ id: oid }) }), async (req, res) => {
  const c = await loadConversation(req);
  await Conversation.updateOne({ _id: c._id }, { $set: { [`unread.${req.user._id}`]: 0, [`readAt.${req.user._id}`]: new Date() } });
  res.status(204).end();
});

export default r;
