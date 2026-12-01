import { Router } from 'express';
import multer from 'multer';
import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { User } from '../users/user.model.js';
import { authenticate, requireVerified, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { authLimiter, postLimiter, commentLimiter } from '../../middleware/security.js';
import { errors } from '../../utils/AppError.js';
import { clean } from '../../utils/profanity.js';
import { seal, open, sealText } from '../../utils/secretBox.js';
import { assertNotPwned } from '../../utils/pwned.js';
import { audit } from '../audit/audit.service.js';
import { notify } from '../notifications/notify.js';
import { name as personName, email as emailField, password as passwordField } from '../auth/auth.schemas.js';
import { issueVerification, hashPassword, GENERIC_REGISTER } from '../auth/auth.controller.js';
import { emails } from '../../utils/mailer.js';
import env from '../../config/env.js';
import { sanitizeImage } from '../uploads/uploads.routes.js';
import { Community, Membership, CommunityDocument, CommunityPost, OPEN_STATUSES, COMMUNITY_POST_KINDS, APPROVED } from './models.js';
import { activeMembershipFilter, communityAccess, isManagerOf, isStaffOf, managedCommunityIds, notifyManagers } from './access.js';

const r = Router();
const oid = z.string().refine(mongoose.isValidObjectId, 'Invalid id');
const idParams = z.strictObject({ id: oid });
const DOC_RETENTION_DAYS = 30;
const clientUrl = (path) => new URL(path, env.CLIENT_URL).toString();

/* ------------------------------------------------------------- validation */
const phone = z.string().trim().max(24).transform((v) => v.replace(/[\s-]/g, '')).refine((v) => /^\+?\d{7,15}$/.test(v), 'Enter a valid phone number, e.g. 01712-345678');
const day = z.coerce.date({ error: 'Enter a valid date' });
const nid = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{6,30}$/, 'Enter your NID, birth registration or passport number');
const residence = z.object({
  communityId: oid,
  phone,
  nid: nid.optional(), // may be omitted when it was already given at registration
  unit: clean(z.string().trim().min(1, 'Enter your apartment or unit number').max(30)),
  address: clean(z.string().trim().min(5, 'Enter your full address').max(300)),
  ownerName: clean(z.string().trim().min(2, 'Enter the owner’s name').max(80)),
  ownerContact: z.string().trim().min(5, 'Enter the owner’s phone or email').max(120),
  rentalStart: day,
  // Empty means "no end date": turn ''/null into undefined *before* date coercion (new Date(null) is 1970)
  rentalEnd: z.preprocess((v) => (v === '' || v === null ? undefined : v), day.optional()),
  notes: clean(z.string().trim().max(1000)).default(''),
});
const checkDates = (v, ctx) => {
  if (v.rentalStart > new Date(Date.now() + 365 * 864e5)) ctx.addIssue({ code: 'custom', path: ['rentalStart'], message: 'The start date is too far in the future' });
  if (v.rentalEnd && v.rentalEnd <= v.rentalStart) ctx.addIssue({ code: 'custom', path: ['rentalEnd'], message: 'The end date must be after the start date' });
  if (v.rentalEnd && v.rentalEnd < new Date()) ctx.addIssue({ code: 'custom', path: ['rentalEnd'], message: 'The end date has already passed' });
};
const applicationSchema = residence.strict().superRefine(checkDates);

/* Resident registration (signed out): the account plus home details, but no building, proof of
   residence or rental end date: those belong to the building application made after signing in.
   Strict, so a request that sends them anyway is refused rather than silently stored. */
const registrationSchema = z.strictObject({
  name: personName, email: emailField, password: passwordField, lang: z.enum(['en', 'bn']).default('en'),
  phone, nid,
  unit: residence.shape.unit, address: residence.shape.address, ownerName: residence.shape.ownerName, ownerContact: residence.shape.ownerContact,
  rentalStart: day.refine((d) => d <= new Date(Date.now() + 365 * 864e5), 'The start date is too far in the future'),
});

/* -------------------------------------------------------- multipart input
   Applications arrive as multipart: a JSON "data" field plus an optional "proof" file. */
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2, fieldSize: 20_000 } });
const multipart = (req, res, next) => upload.single('proof')(req, res, (err) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return next(errors.badRequest('The proof file is over 5 MB.', 'VALIDATION_ERROR', { fields: { proof: 'Keep the file under 5 MB' } }));
  if (err) return next(errors.badRequest('Upload failed. Send one file.', 'BAD_UPLOAD'));
  try { req.body = JSON.parse(req.body?.data ?? '{}'); } catch { return next(errors.badRequest('Invalid form data', 'BAD_REQUEST')); }
  next();
});

/** PDF or JPEG/PNG only, detected from the bytes; photos lose their metadata (GPS etc). */
function readProof(file) {
  if (!file) return null;
  const b = file.buffer;
  if (b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', data: b };
  try {
    const img = sanitizeImage(b);
    return { mime: img.ext === 'jpg' ? 'image/jpeg' : 'image/png', data: img.data };
  } catch {
    throw errors.badRequest('Upload a PDF, JPEG or PNG.', 'VALIDATION_ERROR', { fields: { proof: 'Upload a PDF, JPEG or PNG' } });
  }
}

async function storeDocument(owner, community, file) {
  const proof = readProof(file);
  if (!proof) return null;
  const doc = await CommunityDocument.create({ owner, community, mime: proof.mime, size: proof.data.length, data: seal(proof.data) });
  return doc._id;
}

async function loadCommunityForApplication(communityId) {
  const c = await Community.findOne({ _id: communityId, active: true, approval: APPROVED });
  if (!c) throw errors.badRequest('Choose a building from the list.', 'VALIDATION_ERROR', { fields: { communityId: 'Choose a building from the list' } });
  return c;
}

const applicationFields = (b) => ({
  phone: b.phone, unit: b.unit, address: b.address, ownerName: b.ownerName, ownerContact: b.ownerContact,
  rentalStart: b.rentalStart, rentalEnd: b.rentalEnd, notes: b.notes,
  ...(b.nid ? { nidSealed: sealText(b.nid), nidLast4: b.nid.replace(/[^A-Z0-9]/g, '').slice(-4) } : { nidSealed: b.nidSealed, nidLast4: b.nidLast4 }),
});

async function createApplication(user, body, file) {
  const community = await loadCommunityForApplication(body.communityId);
  if (!body.nid) {
    // Reuse the ID number given at registration (it never leaves the server unencrypted)
    const saved = await User.findById(user._id).select('+residence.nidSealed residence.nidLast4').lean();
    if (!saved?.residence?.nidSealed) throw errors.badRequest('Enter your ID number.', 'VALIDATION_ERROR', { fields: { nid: 'Enter your NID, birth registration or passport number' } });
    body = { ...body, nidSealed: saved.residence.nidSealed, nidLast4: saved.residence.nidLast4 };
  }
  if (await Membership.exists({ user: user._id, community: community._id, status: { $in: OPEN_STATUSES } })) {
    throw errors.conflict('You already have an application or membership for this building.', 'ALREADY_APPLIED');
  }
  if (community.requireProof && !file) throw errors.badRequest('This building asks for proof of residence.', 'VALIDATION_ERROR', { fields: { proof: 'Upload your rental agreement or another proof of residence' } });
  const document = await storeDocument(user._id, community._id, file);
  const m = await Membership.create({
    user: user._id, community: community._id, status: 'pending', document, ...applicationFields(body),
    history: [{ status: 'pending', at: new Date(), by: user._id, note: 'Application submitted' }],
  });
  return { m, community };
}

/* ---------------------------------------------------------- presentation */
const STATUS_LABEL = { pending: 'Pending verification', info_requested: 'More information needed', verified: 'Verified', rejected: 'Not approved', revoked: 'Access ended', expired: 'Expired', withdrawn: 'Withdrawn' };
const presentCommunity = (c) => ({ id: c._id, name: c.name, areaName: c.areaName, address: c.address, description: c.description, requireProof: c.requireProof });

function presentApplication(m, { forManager = false } = {}) {
  const expired = m.status === 'verified' && m.rentalEnd && m.rentalEnd <= new Date();
  const status = expired ? 'expired' : m.status;
  return {
    id: m._id, status, statusLabel: STATUS_LABEL[status],
    community: m.community?._id ? presentCommunity(m.community) : { id: m.community },
    unit: m.unit, address: m.address, phone: m.phone, ownerName: m.ownerName, ownerContact: m.ownerContact,
    rentalStart: m.rentalStart, rentalEnd: m.rentalEnd, notes: m.notes,
    nid: m.nidLast4 ? `•••• ${m.nidLast4}` : null, // never the full number, to anyone
    hasDocument: Boolean(m.document), residentId: status === 'verified' ? m.residentId : undefined,
    infoRequest: m.status === 'info_requested' ? m.infoRequest : undefined,
    decisionReason: ['rejected', 'revoked'].includes(m.status) ? m.decision?.reason : undefined,
    verifiedAt: m.verifiedAt, createdAt: m.createdAt, updatedAt: m.updatedAt,
    ...(forManager && {
      applicant: m.user?._id ? { id: m.user._id, name: m.user.name, email: m.user.email, avatarUrl: m.user.avatarUrl, emailVerified: m.user.emailVerified, joinedAt: m.user.createdAt } : null,
      history: m.history,
    }),
  };
}

/* ------------------------------------------------------- public endpoints */

// Buildings people can apply to (names and areas only: nothing private)
r.get('/directory', validate({ query: z.object({ q: z.string().trim().max(80).optional() }) }), async (req, res) => {
  const { q } = req.valid.query;
  const filter = { active: true, approval: APPROVED, ...(q && q.length >= 2 && { $text: { $search: q } }) };
  const rows = await Community.find(filter).sort({ name: 1 }).limit(100).select('name areaName address requireProof').lean();
  res.json({ communities: rows.map((c) => ({ id: c._id, name: c.name, areaName: c.areaName, address: c.address, requireProof: c.requireProof })) });
});

// Resident registration (signed out): creates the account and keeps the home details for the
// building application they make after signing in. Always the resident role.
// Same response whether or not the email is already registered (no account enumeration).
r.post('/join', authLimiter, validate({ body: registrationSchema }), async (req, res) => {
  const b = req.body;
  await assertNotPwned(b.password);
  const existing = await User.findOne({ email: b.email });
  if (existing) {
    if (existing.emailVerified) await emails.alreadyRegistered(existing, clientUrl('/login?next=/communities'), clientUrl('/forgot-password'));
    else await issueVerification(existing);
    return res.status(201).json(GENERIC_REGISTER);
  }
  const user = new User({
    name: b.name, email: b.email, lang: b.lang, role: 'resident', passwordHash: await hashPassword(b.password),
    residence: {
      phone: b.phone, unit: b.unit, address: b.address, ownerName: b.ownerName, ownerContact: b.ownerContact, rentalStart: b.rentalStart,
      nidSealed: sealText(b.nid), nidLast4: b.nid.replace(/[^A-Z0-9]/g, '').slice(-4),
    },
  });
  await issueVerification(user); // saves the user
  audit(req, 'register', { user: user._id, meta: { role: 'resident', via: 'resident registration' } });
  res.status(201).json(GENERIC_REGISTER);
});

/* ------------------------------------------------------------ signed in */
r.use(authenticate);

r.post('/applications', requireVerified, postLimiter, multipart, validate({ body: applicationSchema }), async (req, res) => {
  const { m } = await createApplication(req.user, req.body, req.file);
  await notifyManagers(m, req.user.name);
  audit(req, 'community_applied', { user: req.user._id, meta: { community: String(m.community) } });
  res.status(201).json({ application: presentApplication(await m.populate('community')) });
});

// My applications and memberships, plus the buildings I manage
r.get('/mine', async (req, res) => {
  const [apps, managing, me] = await Promise.all([
    Membership.find({ user: req.user._id }).sort({ updatedAt: -1 }).populate('community').lean(),
    Community.find(req.user.role === 'admin' ? { active: true, approval: APPROVED } : { active: true, $or: [{ managers: req.user._id }, { caretakers: req.user._id }] }).sort({ name: 1 }).lean(),
    User.findById(req.user._id).select('residence').lean(),
  ]);
  const pendingCounts = await Membership.aggregate([
    { $match: { community: { $in: managing.map((c) => c._id) }, status: 'pending' } },
    { $group: { _id: '$community', n: { $sum: 1 } } },
  ]);
  res.json({
    applications: apps.map((m) => presentApplication(m)),
    managing: managing.map((c) => ({
      ...presentCommunity(c), approval: c.approval ?? 'approved', approvalNote: c.approval === 'rejected' ? c.approvalNote : undefined,
      myRole: isManagerOf(c, req.user) ? 'owner' : 'caretaker',
      pending: pendingCounts.find((x) => x._id.equals(c._id))?.n ?? 0,
    })),
    // Home details from registration, to pre-fill an application (the ID number only as "on file")
    residence: me?.residence?.unit ? { ...me.residence, nidOnFile: Boolean(me.residence.nidLast4), nidLast4: undefined } : null,
  });
});

// Applicant updates an application that needs more information (or is still pending)
r.put('/applications/:id', postLimiter, multipart, validate({ params: idParams, body: applicationSchema }), async (req, res) => {
  const m = await Membership.findOne({ _id: req.valid.params.id, user: req.user._id });
  if (!m) throw errors.notFound('Application not found');
  if (!['pending', 'info_requested'].includes(m.status)) throw errors.conflict('Only pending applications can be changed. Apply again instead.', 'NOT_EDITABLE');
  if (String(m.community) !== req.body.communityId) throw errors.badRequest('To apply to a different building, start a new application.', 'VALIDATION_ERROR', { fields: { communityId: 'Start a new application for another building' } });
  if (req.file) {
    if (m.document) await CommunityDocument.deleteOne({ _id: m.document });
    m.document = await storeDocument(req.user._id, m.community, req.file);
  }
  const wasInfo = m.status === 'info_requested';
  Object.assign(m, applicationFields(req.body), { status: 'pending' });
  m.history.push({ status: 'pending', at: new Date(), by: req.user._id, note: wasInfo ? 'Updated with more information' : 'Application edited' });
  await m.save();
  if (wasInfo) await notifyManagers(m, req.user.name);
  res.json({ application: presentApplication(await m.populate('community')) });
});

// Withdraw an application, or leave a building you're a member of
r.delete('/applications/:id', validate({ params: idParams }), async (req, res) => {
  const m = await Membership.findOne({ _id: req.valid.params.id, user: req.user._id, status: { $in: OPEN_STATUSES } });
  if (!m) throw errors.notFound('Application not found');
  m.status = 'withdrawn';
  m.history.push({ status: 'withdrawn', at: new Date(), by: req.user._id });
  if (m.document) await CommunityDocument.updateOne({ _id: m.document }, { purgeAfter: new Date() }); // deleted on the next clean-up
  await m.save();
  res.status(204).end();
});

// The proof document: only its owner, the building's managers and admins
r.get('/applications/:id/document', validate({ params: idParams }), async (req, res) => {
  const m = await Membership.findById(req.valid.params.id).populate('community', 'managers caretakers');
  const allowed = m && (m.user.equals(req.user._id) || isStaffOf(m.community, req.user));
  if (!allowed) throw errors.notFound('Document not found');
  const doc = m.document && await CommunityDocument.findById(m.document).select('+data');
  if (!doc) throw errors.notFound('This document was removed after the application was decided.');
  res.set({
    'Content-Type': doc.mime, 'Content-Disposition': `inline; filename="proof-of-residence.${doc.mime === 'application/pdf' ? 'pdf' : doc.mime === 'image/png' ? 'png' : 'jpg'}"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  });
  res.send(open(doc.data));
});

/* ----------------------------------------------- managers: review queue */
const manageQuery = z.object({
  status: z.enum(['pending', 'info_requested', 'verified', 'rejected', 'revoked', 'expired', 'withdrawn', 'all']).default('pending'),
  community: oid.optional(),
});

r.get('/manage/applications', validate({ query: manageQuery }), async (req, res) => {
  const ids = await managedCommunityIds(req.user);
  if (!ids.length) return res.json({ applications: [] });
  const { status, community } = req.valid.query;
  if (community && !ids.some((id) => id.equals(community))) throw errors.notFound('Building not found');
  const verifiedUsers = await User.find({ emailVerified: true }).distinct('_id'); // unconfirmed sign-ups wait
  const rows = await Membership.find({
    community: community ?? { $in: ids }, user: { $in: verifiedUsers },
    ...(status !== 'all' && { status }),
  }).sort({ updatedAt: status === 'pending' ? 1 : -1 }).limit(200)
    .populate('community').populate('user', 'name email avatarUrl emailVerified createdAt').lean();
  res.json({ applications: rows.map((m) => presentApplication(m, { forManager: true })) });
});

async function loadManaged(req) {
  const m = await Membership.findById(req.valid.params.id).populate('community').populate('user', 'name email avatarUrl emailVerified createdAt');
  if (!m || m.community.approval !== 'approved' || !isStaffOf(m.community, req.user)) throw errors.notFound('Application not found'); // other buildings' applicants stay invisible
  return m;
}

r.get('/manage/applications/:id', validate({ params: idParams }), async (req, res) => {
  res.json({ application: presentApplication((await loadManaged(req)).toObject(), { forManager: true }) });
});

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I lookalikes
const randomCode = (n) => Array.from(randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');

r.post('/manage/applications/:id/decision', commentLimiter, validate({
  params: idParams,
  body: z.strictObject({
    action: z.enum(['approve', 'reject', 'request_info', 'revoke']),
    message: clean(z.string().trim().max(500)).default(''),
  }).refine((v) => v.action === 'approve' || v.message.length >= 5, { path: ['message'], message: 'Tell the applicant why (at least a few words)' }),
}), async (req, res) => {
  const m = await loadManaged(req);
  const { action, message } = req.body;
  const allowed = { approve: ['pending', 'info_requested'], reject: ['pending', 'info_requested'], request_info: ['pending'], revoke: ['verified'] };
  if (!allowed[action].includes(m.status)) throw errors.conflict(`This application is ${STATUS_LABEL[m.status].toLowerCase()} and can’t be changed that way.`, 'WRONG_STATE');
  if (!m.user?.emailVerified) throw errors.conflict('The applicant hasn’t confirmed their email yet.', 'EMAIL_NOT_VERIFIED');

  const now = new Date();
  const c = m.community;
  const purge = () => m.document && CommunityDocument.updateOne({ _id: m.document }, { purgeAfter: new Date(now.getTime() + DOC_RETENTION_DAYS * 864e5) });
  let note;
  if (action === 'approve') {
    for (let i = 0; i < 5 && !m.residentId; i++) {
      const id = `NB-${c.code}-${randomCode(6)}`;
      if (!(await Membership.exists({ residentId: id }))) m.residentId = id;
    }
    Object.assign(m, { status: 'verified', verifiedAt: now, decision: { by: req.user._id, at: now, reason: message || undefined } });
    note = `Your application to ${c.name} was approved. Your resident ID is ${m.residentId}.`;
    await purge();
  } else if (action === 'reject') {
    Object.assign(m, { status: 'rejected', decision: { by: req.user._id, at: now, reason: message } });
    note = `Your application to ${c.name} wasn’t approved: “${message}”. You can correct your details and apply again.`;
    await purge();
  } else if (action === 'request_info') {
    Object.assign(m, { status: 'info_requested', infoRequest: { message, at: now } });
    note = `${c.name} needs more information: “${message}”`;
  } else {
    Object.assign(m, { status: 'revoked', decision: { by: req.user._id, at: now, reason: message } });
    note = `Your access to ${c.name} has ended: “${message}”`;
    await purge();
  }
  m.history.push({ status: m.status, at: now, by: req.user._id, note: message || undefined });
  await m.save();
  notify({ user: m.user._id, actor: req.user._id, type: 'community_update', ref: m._id, link: m.status === 'verified' ? `/communities/${c._id}` : '/communities', message: note });
  audit(req, 'community_decided', { user: m.user._id, actor: req.user._id, meta: { community: String(c._id), action } });
  res.json({ application: presentApplication(m.toObject(), { forManager: true }) });
});

/* --------------------------------------------------- admins: buildings */
const communityBody = z.strictObject({
  name: clean(z.string().trim().min(2, 'Enter the building name').max(100)),
  address: z.string().trim().min(5, 'Enter the full address').max(300),
  areaName: z.string().trim().max(120).default(''),
  description: clean(z.string().trim().max(500)).default(''),
  requireProof: z.boolean().default(true),
  managerEmails: z.array(emailField).max(10).default([]),
});

async function managersFrom(emailsList) {
  const users = await User.find({ email: { $in: emailsList }, emailVerified: true, status: 'active' }).select('_id email');
  const missing = emailsList.filter((e) => !users.some((u) => u.email === e));
  if (missing.length) throw errors.badRequest(`No active member with ${missing.join(', ')}`, 'VALIDATION_ERROR', { fields: { managerEmails: `No active member with ${missing.join(', ')}` } });
  return users.map((u) => u._id);
}

const presentAdmin = async (c) => ({
  ...presentCommunity(c), active: c.active, code: c.code, approval: c.approval ?? 'approved', approvalNote: c.approvalNote, createdAt: c.createdAt,
  caretakers: (await User.find({ _id: { $in: c.caretakers ?? [] } }).select('name email').lean()).map((u) => ({ id: u._id, name: u.name, email: u.email })),
  managers: (await User.find({ _id: { $in: c.managers } }).select('name email role emailVerified').lean()).map((u) => ({ id: u._id, name: u.name, email: u.email, role: u.role, emailVerified: u.emailVerified })),
  counts: Object.fromEntries((await Membership.aggregate([{ $match: { community: c._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }])).map((x) => [x._id, x.n])),
});

r.get('/admin', requirePermission('communities:admin'), async (_req, res) => {
  const rows = await Community.find({}).sort({ approval: -1, name: 1 }).lean(); // 'pending' sorts before 'approved'
  res.json({ communities: await Promise.all(rows.map(presentAdmin)) });
});

r.post('/admin', requirePermission('communities:admin'), validate({ body: communityBody }), async (req, res) => {
  const { managerEmails, ...fields } = req.body;
  let code;
  do code = randomCode(4); while (await Community.exists({ code }));
  const c = await Community.create({ ...fields, code, managers: await managersFrom(managerEmails), createdBy: req.user._id });
  audit(req, 'community_created', { actor: req.user._id, meta: { community: String(c._id), name: c.name } });
  res.status(201).json({ community: await presentAdmin(c.toObject()) });
});

r.patch('/admin/:id', requirePermission('communities:admin'), validate({
  params: idParams,
  // Every field optional with *no* defaults: a partial update must not reset what it doesn't mention
  body: z.strictObject({
    name: communityBody.shape.name.optional(),
    address: z.string().trim().min(5, 'Enter the full address').max(300).optional(),
    areaName: z.string().trim().max(120).optional(),
    description: clean(z.string().trim().max(500)).optional(),
    requireProof: z.boolean().optional(),
    managerEmails: z.array(emailField).max(10).optional(),
    active: z.boolean().optional(),
    approval: z.enum(['approved', 'rejected']).optional(), // decide an owner's request
    approvalNote: clean(z.string().trim().max(500)).optional(),
  }).refine((v) => v.approval !== 'rejected' || (v.approvalNote ?? '').length >= 5, { path: ['approvalNote'], message: 'Tell the owner why (at least a few words)' }),
}), async (req, res) => {
  const c = await Community.findById(req.valid.params.id);
  if (!c) throw errors.notFound('Building not found');
  const { managerEmails, approval, ...fields } = req.body;
  Object.assign(c, fields);
  if (managerEmails) c.managers = await managersFrom(managerEmails);
  const decided = approval && approval !== c.approval;
  if (approval === 'approved' && decided && !(await User.exists({ _id: { $in: c.managers }, emailVerified: true }))) {
    throw errors.conflict('The owner hasn’t confirmed their email yet.', 'EMAIL_NOT_VERIFIED');
  }
  if (approval) c.approval = approval;
  await c.save();
  if (decided) {
    const message = approval === 'approved'
      ? `${c.name} is approved. You can now verify its residents and add caretakers.`
      : `${c.name} wasn’t approved: “${c.approvalNote}”`;
    for (const owner of c.managers) notify({ user: owner, actor: req.user._id, type: 'community_update', ref: c._id, link: '/communities', message });
    audit(req, 'community_decided', { actor: req.user._id, meta: { community: String(c._id), action: `building_${approval}` } });
  }
  res.json({ community: await presentAdmin(c.toObject()) });
});

/* -------------------------------------- the private space (members only) */
async function gate(req) {
  const access = await communityAccess(req.user, req.valid.params.id);
  if (!access) throw errors.notFound('Building not found'); // same answer for "doesn't exist" and "not yours"
  return access;
}

r.get('/:id', validate({ params: idParams }), async (req, res) => {
  const { community, role, membership } = await gate(req);
  const residents = await Membership.countDocuments({ community: community._id, ...activeMembershipFilter() });
  res.json({
    community: { ...presentCommunity(community), residents },
    me: { role, residentId: membership?.residentId, unit: membership?.unit, verifiedAt: membership?.verifiedAt, rentalEnd: membership?.rentalEnd },
  });
});

r.get('/:id/posts', validate({ params: idParams, query: z.object({ kind: z.enum(COMMUNITY_POST_KINDS).optional() }) }), async (req, res) => {
  const { community, role } = await gate(req);
  const rows = await CommunityPost.find({ community: community._id, ...(req.valid.query.kind && { kind: req.valid.query.kind }) })
    .sort({ pinned: -1, createdAt: -1 }).limit(100).populate('author', 'name avatarUrl role').lean();
  res.json({
    posts: rows.map((p) => ({
      id: p._id, kind: p.kind, title: p.title, text: p.text, event: p.event?.startsAt ? p.event : undefined, pinned: p.pinned, createdAt: p.createdAt,
      author: p.author ? { id: p.author._id, name: p.author.name, avatarUrl: p.author.avatarUrl } : { name: 'Former resident' },
      canDelete: role !== 'member' || String(p.author?._id) === String(req.user._id),
    })),
  });
});

r.post('/:id/posts', postLimiter, validate({
  params: idParams,
  body: z.strictObject({
    kind: z.enum(COMMUNITY_POST_KINDS),
    title: clean(z.string().trim().max(150)).optional(),
    text: clean(z.string().trim().max(3000)).default(''),
    event: z.strictObject({ startsAt: z.coerce.date(), place: clean(z.string().trim().max(200)).default('') }).optional(),
    pinned: z.boolean().optional(),
  }).superRefine((v, ctx) => {
    if (!v.text && !v.title) ctx.addIssue({ code: 'custom', path: ['text'], message: 'Write something' });
    if (v.kind === 'event' && !v.event) ctx.addIssue({ code: 'custom', path: ['event'], message: 'Add when the event is' });
    if (v.kind === 'event' && !v.title) ctx.addIssue({ code: 'custom', path: ['title'], message: 'Give the event a name' });
  }),
}), async (req, res) => {
  const { community, role } = await gate(req);
  const staff = role !== 'member'; // owner or caretaker
  if (req.body.kind === 'announcement' && !staff) throw errors.forbidden('Only the building’s owner or caretakers can post announcements.', 'MANAGERS_ONLY');
  const p = await CommunityPost.create({ ...req.body, pinned: staff ? Boolean(req.body.pinned) : false, community: community._id, author: req.user._id });
  if (p.kind === 'announcement') {
    const members = await Membership.find({ community: community._id, ...activeMembershipFilter() }).distinct('user');
    for (const u of members) notify({ user: u, actor: req.user._id, type: 'community_update', ref: p._id, link: `/communities/${community._id}`, message: `${community.name}: ${p.title || p.text.slice(0, 80)}` });
  }
  res.status(201).json({ post: { id: p._id } });
});

r.delete('/:id/posts/:postId', validate({ params: z.strictObject({ id: oid, postId: oid }) }), async (req, res) => {
  const { community, role } = await gate(req);
  const p = await CommunityPost.findOne({ _id: req.valid.params.postId, community: community._id });
  if (!p) throw errors.notFound('Post not found');
  if (role === 'member' && !p.author.equals(req.user._id)) throw errors.forbidden();
  await p.deleteOne();
  res.status(204).end();
});

// Residents directory: names for everyone, units only for the owner and caretakers
r.get('/:id/residents', validate({ params: idParams }), async (req, res) => {
  const { community, role } = await gate(req);
  const staffView = role !== 'member';
  const rows = await Membership.find({ community: community._id, ...activeMembershipFilter() }).sort({ verifiedAt: -1 }).limit(500).populate('user', 'name avatarUrl').lean();
  res.json({
    residents: rows.filter((m) => m.user).map((m) => ({
      id: m.user._id, name: m.user.name, avatarUrl: m.user.avatarUrl, since: m.verifiedAt,
      ...(staffView && { unit: m.unit, residentId: m.residentId, membershipId: m._id, rentalEnd: m.rentalEnd }),
    })),
    managers: (await User.find({ _id: { $in: community.managers } }).select('name avatarUrl').lean()).map((u) => ({ id: u._id, name: u.name, avatarUrl: u.avatarUrl })),
    caretakers: (await User.find({ _id: { $in: community.caretakers ?? [] } }).select('name avatarUrl email').lean())
      .map((u) => ({ id: u._id, name: u.name, avatarUrl: u.avatarUrl, ...(role === 'manager' && { email: u.email }) })),
    canManageTeam: role === 'manager',
  });
});

/* ------------------------------------------- owners only: team & settings */
async function ownerGate(req) {
  const access = await gate(req);
  if (access.role !== 'manager') throw errors.forbidden('Only the building’s owner can do that.', 'OWNER_ONLY'); // caretakers can't add staff or change settings
  return access;
}

// Add a caretaker by the email of their caretaker account
r.post('/:id/caretakers', commentLimiter, validate({ params: idParams, body: z.strictObject({ email: emailField }) }), async (req, res) => {
  const { community } = await ownerGate(req);
  const u = await User.findOne({ email: req.body.email, emailVerified: true, status: 'active' }).select('name role');
  if (!u || u.role !== 'caretaker') throw errors.badRequest('No confirmed caretaker account uses that email. Ask them to sign up as a Caretaker first.', 'VALIDATION_ERROR', { fields: { email: 'No confirmed caretaker account with this email' } });
  if (community.caretakers.some((x) => x.equals(u._id))) throw errors.conflict('They are already a caretaker here.', 'ALREADY_CARETAKER');
  community.caretakers.push(u._id);
  await community.save();
  notify({ user: u._id, actor: req.user._id, type: 'community_update', ref: community._id, link: `/communities/${community._id}`, message: `You were added as a caretaker of ${community.name}` });
  audit(req, 'community_decided', { user: u._id, actor: req.user._id, meta: { community: String(community._id), action: 'caretaker_added' } });
  res.status(201).json({ caretaker: { id: u._id, name: u.name, email: req.body.email } });
});

r.delete('/:id/caretakers/:userId', validate({ params: z.strictObject({ id: oid, userId: oid }) }), async (req, res) => {
  const { community } = await ownerGate(req);
  community.caretakers = community.caretakers.filter((x) => String(x) !== req.valid.params.userId);
  await community.save();
  res.status(204).end();
});

r.patch('/:id/settings', validate({ params: idParams, body: z.strictObject({ requireProof: z.boolean().optional(), description: clean(z.string().trim().max(500)).optional() }) }), async (req, res) => {
  const { community } = await ownerGate(req);
  Object.assign(community, req.body);
  await community.save();
  res.json({ community: presentCommunity(community) });
});

export default r;
