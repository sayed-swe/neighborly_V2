import mongoose from 'mongoose';

/* One row per "A follows B". Following is public and one-way: no approval needed. */
const followSchema = new mongoose.Schema(
  {
    follower: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    following: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
followSchema.index({ follower: 1, following: 1 }, { unique: true });
export const Follow = mongoose.model('Follow', followSchema);
