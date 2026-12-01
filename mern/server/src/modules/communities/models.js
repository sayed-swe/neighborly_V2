import mongoose from 'mongoose';

const { Schema } = mongoose;
const pointSchema = new Schema({ type: { type: String, enum: ['Point'], required: true }, coordinates: { type: [Number], required: true } }, { _id: false });

/* --------------------------------------------------------------- Community
   A private building or community. Created by an admin, who also assigns its managers
   (owner, caretaker or an authorised service provider). Managers can only act on the
   communities listed here. */
const communitySchema = new Schema(
  {
    name: { type: String, trim: true, required: true, minlength: 2, maxlength: 100 },
    code: { type: String, required: true, unique: true, uppercase: true, match: /^[A-Z0-9]{4}$/ }, // used in resident IDs
    address: { type: String, trim: true, required: true, maxlength: 300 },
    areaName: { type: String, trim: true, maxlength: 120 },
    location: { type: pointSchema }, // approximate, optional
    description: { type: String, trim: true, maxlength: 500, default: '' },
    managers: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [], index: true }, // owners: full control of this building
    caretakers: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [], index: true }, // added by an owner; review + announce only
    requireProof: { type: Boolean, default: true }, // must applicants upload a rental agreement?
    // Buildings registered by an owner wait for a Neighborly admin before they can be used
    approval: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved', index: true },
    approvalNote: { type: String, trim: true, maxlength: 500 },
    active: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
communitySchema.index({ name: 'text', address: 'text', areaName: 'text' });
export const Community = mongoose.model('Community', communitySchema);

/* -------------------------------------------------------------- Membership
   One application per person per community. It becomes the membership once verified.
   Status flow: pending → (info_requested → pending)* → verified | rejected;
   verified → revoked (moved out) | expired (rental end passed). Only "verified" and
   not past rentalEnd grants access. */
export const MEMBERSHIP_STATUS = ['pending', 'info_requested', 'verified', 'rejected', 'revoked', 'expired', 'withdrawn'];
export const OPEN_STATUSES = ['pending', 'info_requested', 'verified']; // at most one of these per person per community

const membershipSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    community: { type: Schema.Types.ObjectId, ref: 'Community', required: true, index: true },
    status: { type: String, enum: MEMBERSHIP_STATUS, default: 'pending', index: true },
    // What the applicant told us
    phone: { type: String, trim: true, maxlength: 20, required: true },
    unit: { type: String, trim: true, maxlength: 30, required: true },
    address: { type: String, trim: true, maxlength: 300, required: true },
    ownerName: { type: String, trim: true, maxlength: 80, required: true },
    ownerContact: { type: String, trim: true, maxlength: 120, required: true },
    rentalStart: { type: Date, required: true },
    rentalEnd: Date,
    notes: { type: String, trim: true, maxlength: 1000, default: '' },
    // National ID: encrypted; reviewers only ever see the last 4 digits
    nidSealed: { type: Buffer, select: false },
    nidLast4: { type: String, maxlength: 4 },
    document: { type: Schema.Types.ObjectId, ref: 'CommunityDocument' },
    // Decisions
    residentId: { type: String, unique: true, sparse: true }, // e.g. NB-DH27-7K3QX9, given on approval
    infoRequest: { message: String, at: Date },
    decision: { by: { type: Schema.Types.ObjectId, ref: 'User' }, at: Date, reason: { type: String, maxlength: 500 } },
    verifiedAt: Date,
    history: [{ _id: false, status: String, at: Date, by: { type: Schema.Types.ObjectId, ref: 'User' }, note: { type: String, maxlength: 500 } }],
  },
  { timestamps: true },
);
membershipSchema.index({ community: 1, status: 1, createdAt: -1 });
membershipSchema.index({ user: 1, community: 1, status: 1 });
export const Membership = mongoose.model('Membership', membershipSchema);

/* ------------------------------------------------------- CommunityDocument
   Proof of residence, encrypted and kept in the database (never in the public uploads
   folder). Served only through an authenticated route that checks who is asking. */
const documentSchema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    community: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    mime: { type: String, enum: ['application/pdf', 'image/jpeg', 'image/png'], required: true },
    size: { type: Number, required: true },
    data: { type: Buffer, required: true, select: false }, // sealed bytes
    purgeAfter: { type: Date, index: true }, // set when the application is decided
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
export const CommunityDocument = mongoose.model('CommunityDocument', documentSchema);

/* ----------------------------------------------------------- CommunityPost
   Private content inside a community: announcements (managers only), posts and events. */
export const COMMUNITY_POST_KINDS = ['announcement', 'post', 'event'];
const communityPostSchema = new Schema(
  {
    community: { type: Schema.Types.ObjectId, ref: 'Community', required: true },
    author: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: { type: String, enum: COMMUNITY_POST_KINDS, required: true },
    title: { type: String, trim: true, maxlength: 150 },
    text: { type: String, trim: true, maxlength: 3000, default: '' },
    event: { startsAt: Date, place: { type: String, trim: true, maxlength: 200 } },
    pinned: { type: Boolean, default: false },
  },
  { timestamps: true },
);
communityPostSchema.index({ community: 1, kind: 1, createdAt: -1 });
export const CommunityPost = mongoose.model('CommunityPost', communityPostSchema);

/* Short building code used in resident IDs: no 0/O or 1/I lookalikes. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export async function newCommunityCode() {
  const { randomBytes } = await import('node:crypto');
  let code;
  do code = Array.from(randomBytes(4), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  while (await Community.exists({ code }));
  return code;
}

/** Buildings created before owner approval existed have no `approval` field; they count as approved. */
export const APPROVED = { $nin: ['pending', 'rejected'] };
