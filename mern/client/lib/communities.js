import { api } from './api';

/* Building (community) applications: status display and the multipart submit. */

// status → [badge class, label]
export const STATUS = {
  pending: ['badge-sun', 'Pending verification'],
  info_requested: ['badge-sky', 'More information needed'],
  verified: ['badge-green', 'Verified'],
  rejected: ['badge-danger', 'Not approved'],
  revoked: ['badge-danger', 'Access ended'],
  expired: ['', 'Expired'],
  withdrawn: ['', 'Withdrawn'],
};

export const PENDING_MESSAGE = 'Your registration has been submitted successfully. Your residential information is currently being verified by the apartment owner or authorized service provider. You will receive access to your community once your application is approved.';

/**
 * mode 'join' (signed out): resident registration, plain JSON, no building or files.
 * 'apply' (signed in) or 'update': multipart, the fields as JSON plus the optional proof file.
 */
export function submitApplication({ mode, id, data, file }) {
  if (mode === 'join') return api.post('/communities/join', data);
  const form = new FormData();
  form.append('data', JSON.stringify(data));
  if (file) form.append('proof', file);
  if (mode === 'update') return api.put(`/communities/applications/${id}`, form);
  return api.post('/communities/applications', form);
}

/** Opens a proof document (served only with sign-in) in a new tab. */
export async function openDocument(applicationId) {
  const tab = window.open('', '_blank'); // open first so pop-up blockers allow it
  const { data } = await api.get(`/communities/applications/${applicationId}/document`, { responseType: 'blob' });
  const url = URL.createObjectURL(data);
  if (tab) tab.location.href = url; else window.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
