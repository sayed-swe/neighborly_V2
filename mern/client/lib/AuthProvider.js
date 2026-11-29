'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, refreshSession, setAccessToken, setSessionEndHandler } from './api';
import { clearCachedPages } from '@/components/ServiceWorker';
import { dropPushSubscription } from './push';
import { clearOffline, isNetworkError, offlineUser, saveOfflineUser } from './offline';
import { LANG_KEY } from './i18n';

const AuthContext = createContext(null);
const hasHint = () => typeof document !== 'undefined' && document.cookie.split('; ').includes('nb_session=1');

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | authenticated | offline | anonymous
  const router = useRouter();
  const statusRef = useRef(status);
  statusRef.current = status;

  const endSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setStatus('anonymous');
    clearCachedPages();
    dropPushSubscription();
    clearOffline();
  }, []);

  useEffect(() => {
    setSessionEndHandler(endSession);
    if (!hasHint()) { setStatus('anonymous'); return; }
    const connect = () => refreshSession()
      .then((data) => { setUser(data.user); setStatus('authenticated'); })
      .catch((err) => {
        // No connection: open read-only from the saved snapshot instead of signing out
        const saved = isNetworkError(err) && offlineUser();
        if (saved) { setUser(saved); setStatus('offline'); } else endSession();
      });
    connect();
    const onOnline = () => { if (statusRef.current === 'offline') connect(); };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [endSession]);

  useEffect(() => { if (status === 'authenticated' && user) saveOfflineUser(user); }, [status, user]);

  // Language picked on the sign-in pages (stored on this device) → the account, so emails match
  useEffect(() => {
    if (status !== 'authenticated' || !user) return;
    let chosen = 'en';
    try { chosen = localStorage.getItem(LANG_KEY) === 'bn' ? 'bn' : 'en'; } catch { /* ignore */ }
    if (chosen !== (user.lang ?? 'en')) api.patch('/users/me', { lang: chosen }).then(({ data }) => setUser(data.user)).catch(() => {});
  }, [status, user]);

  /** Called with an auth response ({ user, accessToken }) from login / verify. */
  const startSession = useCallback(({ user: u, accessToken }) => {
    setAccessToken(accessToken);
    setUser(u);
    setStatus('authenticated');
  }, []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* cookie cleared server-side anyway */ }
    endSession();
    router.replace('/login');
  }, [endSession, router]);

  const value = useMemo(() => ({ user, status, setUser, startSession, logout, endSession }), [user, status, startSession, logout, endSession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
