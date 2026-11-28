/* Offline snapshot: the signed-in user and the last "Everything nearby" feed, kept in
   localStorage on this device so the installed app still opens without a connection.
   Wiped on sign-out (see AuthProvider.endSession). */

const USER_KEY = 'nb_offline_user';
const FEED_KEY = 'nb_offline_feed';

const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };

/** True when a request failed because there was no connection (not because the server said no). */
export const isNetworkError = (err) => Boolean(err) && !err.response && err.code !== 'ERR_CANCELED';

export const saveOfflineUser = (user) => write(USER_KEY, user);
export const offlineUser = () => read(USER_KEY);

export const saveOfflineFeed = (posts) => write(FEED_KEY, { posts: posts.slice(0, 30), savedAt: new Date().toISOString() });
export const offlineFeed = () => read(FEED_KEY);

export function clearOffline() {
  try { localStorage.removeItem(USER_KEY); localStorage.removeItem(FEED_KEY); } catch { /* ignore */ }
}
