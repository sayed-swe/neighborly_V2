'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ChevronDown, Home, LogOut, PenLine, UserCheck, MapPin, MessageCircle, Settings, ShieldCheck, Siren, User } from 'lucide-react';
import { useActivity } from '@/lib/ActivityProvider';
import { CATEGORIES, SEVERITY } from '@/lib/categories';
import NotificationBell from './NotificationBell';
import { useAuth } from '@/lib/AuthProvider';
import { can, ROLE_LABELS } from '@/lib/permissions';
import { COMMUNITY_RADIUS_KM, NAV } from '@/lib/features';
import Logo from './Logo';
import { Avatar } from './ui';
import { useT } from '@/lib/i18n';

function NavLink({ href, label, icon: Icon, soon, active, count, alert }) {
  const t = useT();
  return (
    <Link href={href} className={`side-link ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined}>
      <Icon size={19} />
      <span>{t(label)}</span>
      {soon && <span className="side-soon">{t('Soon')}</span>}
      {count > 0 && <span className={`side-count ${alert ? 'is-alert' : ''}`}>{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}

// Feed filters live under "Feed" in the sidebar. Buy & sell, Lost & found and
// Events are left out: they have their own pages above, which list the same posts.
const FEED_VIEWS = [
  { query: '', label: 'Everything nearby', icon: Home },
  ...['general', 'news', 'help'].map((k) => ({ query: `category=${k}`, label: CATEGORIES[k].label, icon: CATEGORIES[k].icon })),
  { query: 'mine=1', label: 'Your posts', icon: PenLine },
  { query: 'following=1', label: 'Following', icon: UserCheck },
];

function FeedSubnav() {
  const params = useSearchParams();
  const t = useT();
  const following = params.get('following') === '1';
  const mine = !following && params.get('mine') === '1';
  const category = params.get('category') ?? '';
  const current = following ? 'following=1' : mine ? 'mine=1' : category ? `category=${category}` : '';
  return (
    <div className="side-sub" role="group" aria-label={t('Feed')}>
      {FEED_VIEWS.map(({ query, label, icon: Icon }) => {
        const active = current === query;
        return (
          <Link key={label} href={`/feed${query ? `?${query}` : ''}`} scroll={false} className={`side-sublink ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined}>
            <Icon size={16} /><span>{t(label)}</span>
          </Link>
        );
      })}
    </div>
  );
}

const ALERT_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

function AlertBanner() {
  const { alerts } = useActivity();
  const pathname = usePathname();
  const t = useT();
  if (!alerts.length || pathname === '/alerts' || pathname === '/messages') return null; // messages needs the full height
  const a = [...alerts].sort((x, y) => (ALERT_RANK[y.severity] || 0) - (ALERT_RANK[x.severity] || 0))[0] || alerts[0];
  const isUrgent = a.severity === 'critical' || a.severity === 'high';
  return (
    <Link href="/alerts" className={`alert-banner sev-${a.severity}`}>
      <Siren size={20} className={isUrgent ? 'al-banner-icon' : ''} />
      <span>
        <strong>{t('{level} alert: {title}', { level: t(SEVERITY[a.severity]?.[1] ?? ''), title: a.title })}</strong>
        <span className="small">
          {' · '}
          {a.place || a.areaName}
          {a.distanceKm != null ? ` (${a.distanceKm} km)` : ''}
          {alerts.length > 1 ? ` · ${t('+{n} more', { n: alerts.length - 1 })}` : ''}
        </span>
      </span>
      <span className="alert-banner-cta">{t('Details')}</span>
    </Link>
  );
}

function UserMenu() {
  const { user, logout } = useAuth();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, []);
  return (
    <div className="user-menu" ref={ref}>
      <button className="user-menu-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Avatar user={user} size={34} />
        <span className="user-menu-name">{user.name.split(' ')[0]}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div className="user-menu-pop card" role="menu">
          <div className="user-menu-head">
            <strong>{user.name}</strong>
            <span className="tiny muted">{user.email}</span>
            <span className="badge badge-green" style={{ marginTop: 6 }}>{t(ROLE_LABELS[user.role])}</span>
          </div>
          <Link role="menuitem" href={`/u/${user.id}`} onClick={() => setOpen(false)}><User size={17} /> {t('Your profile')}</Link>
          <Link role="menuitem" href="/settings" onClick={() => setOpen(false)}><Settings size={17} /> {t('Settings')}</Link>
          {can(user, 'users:read') && <Link role="menuitem" href="/admin" onClick={() => setOpen(false)}><ShieldCheck size={17} /> {t('Admin')}</Link>}
          <button role="menuitem" onClick={logout}><LogOut size={17} /> {t('Sign out')}</button>
        </div>
      )}
    </div>
  );
}

export default function AppShell({ children }) {
  const { user } = useAuth();
  const { messages, alerts, feedPosts } = useActivity();
  const pathname = usePathname();
  const t = useT();
  const counts = { '/feed': feedPosts, '/messages': messages, '/alerts': alerts.length };
  const isActive = (href) => pathname === href || pathname.startsWith(`${href}/`);
  const mobileNav = [NAV[0], NAV[1], NAV[2], NAV[3], NAV[7]];

  return (
    <div className="shell">
      <aside className="side" aria-label={t('Main navigation')}>
        <div className="side-logo"><Logo href="/home" /></div>
        <nav className="side-nav">
          {NAV.map((item) => (
            <div key={item.href} className="side-item">
              <NavLink {...item} active={isActive(item.href)} count={counts[item.href]} alert={item.href === '/alerts'} />
              {item.href === '/feed' && isActive('/feed') && <Suspense><FeedSubnav /></Suspense>}
            </div>
          ))}
        </nav>
        <div className="side-bottom">
          {can(user, 'users:read') && <NavLink href="/admin" label="Admin" icon={ShieldCheck} active={isActive('/admin')} />}
          <NavLink href="/settings" label="Settings" icon={Settings} active={isActive('/settings')} />
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-mobile-logo"><Logo href="/home" /></div>
          <Link href="/settings?tab=location" className="area-pill" title={t('Change your home area')}>
            <MapPin size={16} />
            <span className="area-pill-name">{user.location?.areaName ?? t('Set your area')}</span>
            <span className="area-pill-r">{t('{n} km', { n: COMMUNITY_RADIUS_KM })}</span>
          </Link>
          <div className="top-actions">
            <Link href="/messages" className="top-icon" aria-label={messages ? t('Messages, {n} unread', { n: messages }) : t('Messages')}>
              <MessageCircle size={20} />{messages > 0 && <span className="dot-count">{messages}</span>}
            </Link>
            <NotificationBell />
            <UserMenu />
          </div>
        </header>
        <main id="main" className="content"><AlertBanner />{children}</main>
      </div>

      <nav className="tabbar" aria-label={t('Main navigation')}>
        {mobileNav.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className={isActive(href) ? 'is-active' : ''} aria-current={isActive(href) ? 'page' : undefined}>
            <span className="tab-ico"><Icon size={21} />{counts[href] > 0 && <span className="dot-count">{counts[href]}</span>}</span><span>{t(label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
