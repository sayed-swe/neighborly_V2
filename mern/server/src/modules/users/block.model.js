import mongoose from 'mongoose';

/* "blocker" has blocked "blocked". Blocking works both ways: neither sees the other's posts or
   comments, neither can message the other, and the blocker gets no notifications from them. */
const blockSchema = new mongoose.Schema(
  {
    blocker: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    blocked: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
blockSchema.index({ blocker: 1, blocked: 1 }, { unique: true });
export const Block = mongoose.model('Block', blockSchema);

/** Everyone hidden from this member: people they blocked and people who blocked them. */
export async function hiddenIds(userId) {
  const rows = await Block.find({ $or: [{ blocker: userId }, { blocked: userId }] }).select('blocker blocked').lean();
  return rows.map((r) => (r.blocker.equals(userId) ? r.blocked : r.blocker));
}

/** True when either member has blocked the other. */
export const isBlockedBetween = (a, b) => Block.exists({ $or: [{ blocker: a, blocked: b }, { blocker: b, blocked: a }] }).then(Boolean);
