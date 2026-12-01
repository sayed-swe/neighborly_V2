import { Community, Membership, CommunityDocument, APPROVED } from './models.js';
import { notify } from '../notifications/notify.js';

/** A verified membership that hasn't run past its rental end date. */
export const activeMembershipFilter = (now = new Date()) => ({
  status: 'verified',
  $or: [{ rentalEnd: null }, { rentalEnd: { $exists: false } }, { rentalEnd: { $gt: now } }],
});

const listed = (list, user) => (list ?? []).some((m) => String(m._id ?? m) === String(user._id));

/** Owner-level control (settings, caretakers): the building's owners/managers, or a platform admin. */
export const isManagerOf = (community, user) => user.role === 'admin' || listed(community.managers, user);

/** Staff: owners plus caretakers. They review residents and post announcements; caretakers do nothing more. */
export const isStaffOf = (community, user) => isManagerOf(community, user) || listed(community.caretakers, user);

/**
 * The server-side gate for every private community route. Returns how this user may
 * access the community ('manager' or 'member') or null. Callers answer null with 404,
 * so a guessed or edited community ID reveals nothing, not even that it exists.
 */
export async function communityAccess(user, communityId) {
  const community = await Community.findOne({ _id: communityId, active: true, approval: APPROVED }); // unapproved buildings have no private space yet
  if (!community) return null;
  if (isManagerOf(community, user)) return { community, role: 'manager', membership: null };
  if (isStaffOf(community, user)) return { community, role: 'caretaker', membership: null };
  const membership = await Membership.findOne({ user: user._id, community: community._id, ...activeMembershipFilter() });
  return membership ? { community, role: 'member', membership } : null;
}

/** Approved communities whose residents this user may review: as owner or caretaker (all, for an admin). */
export const managedCommunityIds = async (user) =>
  (user.role === 'admin' ? Community.find({ approval: APPROVED }) : Community.find({ approval: APPROVED, $or: [{ managers: user._id }, { caretakers: user._id }] })).distinct('_id');

/** Tell a community's managers about an application they can now review. */
export async function notifyManagers(membership, applicantName) {
  const community = await Community.findById(membership.community).select('name managers caretakers').lean();
  for (const m of [...(community?.managers ?? []), ...(community?.caretakers ?? [])]) {
    notify({
      user: m, actor: membership.user, type: 'community_application', ref: membership._id, link: `/communities/manage?app=${membership._id}`,
      message: `${applicantName} applied to join ${community.name} (unit ${membership.unit})`,
    });
  }
}

/** When someone who applied while signed out confirms their email, their application becomes reviewable. */
export async function onEmailVerified(user) {
  const pending = await Membership.find({ user: user._id, status: 'pending' });
  for (const m of pending) await notifyManagers(m, user.name);
}

/**
 * Daily/hourly housekeeping: memberships whose rental end has passed expire (the access
 * check already ignores them; this makes the status visible), and proof documents are
 * deleted 30 days after a decision.
 */
export async function communityHousekeeping(now = new Date()) {
  const ending = await Membership.find({ status: 'verified', rentalEnd: { $lte: now } }).populate('community', 'name');
  for (const m of ending) {
    m.status = 'expired';
    m.history.push({ status: 'expired', at: now, note: 'Rental end date passed' });
    await m.save();
    notify({ user: m.user, type: 'community_update', ref: m._id, link: '/communities', message: `Your access to ${m.community?.name ?? 'your building'} ended with your rental period. Apply again if you still live there.` });
  }
  const old = await CommunityDocument.find({ purgeAfter: { $lte: now } }).distinct('_id');
  if (old.length) {
    await CommunityDocument.deleteMany({ _id: { $in: old } });
    await Membership.updateMany({ document: { $in: old } }, { $unset: { document: 1 } });
  }
  return { expired: ending.length, documentsPurged: old.length };
}
