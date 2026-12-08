'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Flame,
  LayoutGrid,
  List,
  MapPin,
  MessageCircle,
  Phone,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Siren,
  Users,
  X,
} from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { useAuth } from '@/lib/AuthProvider';
import { useActivity } from '@/lib/ActivityProvider';
import { can, ROLE_LABELS } from '@/lib/permissions';
import { SEVERITY } from '@/lib/categories';
import { timeAgo } from '@/lib/format';
import { bnDigits, useLang } from '@/lib/i18n';
import { Alert, Avatar, Button, Field, useToast } from '@/components/ui';
import Modal from '@/components/Modal';
import PageHeader from '@/components/PageHeader';

const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

const SEVERITY_GUIDE = {
  critical: 'Life-safety hazard or urgent evacuation (fire, major flood, gas leak)',
  high: 'Immediate local danger or active disruption requiring quick caution',
  medium: 'Important neighbourhood notice (outage, road block, stray hazard)',
  low: 'Preventive advisory or minor safety update for nearby residents',
};

const ALERT_TEMPLATES = [
  {
    id: 'fire',
    label: 'Fire / Smoke',
    severity: 'critical',
    radiusKm: 3,
    hours: 6,
    title: 'Fire hazard reported nearby',
    message: 'Smoke or fire spotted in the area. Keep roads clear for Fire Service vehicles and avoid the immediate block until declared safe.',
  },
  {
    id: 'gas',
    label: 'Gas Leak',
    severity: 'critical',
    radiusKm: 2,
    hours: 6,
    title: 'Gas leak warning — avoid open flames',
    message: 'Strong gas smell reported. Do not light matches, stoves, or electrical switches nearby. Keep windows open and stay clear of the affected lane.',
  },
  {
    id: 'flood',
    label: 'Waterlogging',
    severity: 'high',
    radiusKm: 5,
    hours: 12,
    title: 'Heavy waterlogging on main road',
    message: 'Deep water accumulation reported. Avoid low-lying lanes, watch out for open drains and downed wires, and use alternative routes.',
  },
  {
    id: 'outage',
    label: 'Power / Water',
    severity: 'medium',
    radiusKm: 5,
    hours: 12,
    title: 'Utility service disruption',
    message: 'Temporary electricity or water supply disruption affecting nearby blocks. Please conserve water/backup power and check on elderly neighbours.',
  },
  {
    id: 'missing',
    label: 'Missing Person',
    severity: 'high',
    radiusKm: 10,
    hours: 24,
    title: 'Urgent: Help locate missing neighbour',
    message: 'Please keep an eye out and contact local coordinators or call 999 immediately if seen. Share description details responsibly.',
  },
  {
    id: 'road',
    label: 'Road Hazard',
    severity: 'low',
    radiusKm: 3,
    hours: 12,
    title: 'Road blockage or traffic hazard',
    message: 'Lane temporarily blocked due to repair work or fallen debris. Drivers and pedestrians are advised to take a detour.',
  },
];

const EMERGENCY_HELPLINES = [
  { label: 'National Emergency', number: '999', tone: 'danger' },
  { label: 'Fire Service', number: '16163', tone: 'brick' },
  { label: 'Health Helpline', number: '16263', tone: 'green' },
  { label: 'Women & Children', number: '109', tone: 'sky' },
];

/* ------------------------------ pure helpers ------------------------------ */
function getRemainingText(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return '';
  const diff = new Date(expiresAt).getTime() - nowMs;
  if (diff <= 0) return 'Expired';
  const mins = Math.max(1, Math.round(diff / 60000));
  if (mins < 60) return `${mins}m left`;
  const hrs = Math.floor(mins / 60);
  const remM = mins % 60;
  if (hrs < 24) return remM ? `${hrs}h ${remM}m left` : `${hrs}h left`;
  const days = Math.round(hrs / 24);
  return `${days}d left`;
}

function getAlertTiming(a, nowMs = Date.now()) {
  const isResolved = a.status !== 'active';
  const expiresMs = a.expiresAt ? new Date(a.expiresAt).getTime() : Infinity;
  const isExpired = !isResolved && expiresMs <= nowMs;
  const isLive = !isResolved && !isExpired;
  const isUrgent = isLive && (a.severity === 'critical' || a.severity === 'high');
  const remaining = isLive ? getRemainingText(a.expiresAt, nowMs) : isResolved ? 'Resolved' : 'Expired';
  return { isResolved, isExpired, isLive, isUrgent, remaining };
}

function formatAlertSummary(a) {
  const sev = SEVERITY[a.severity]?.[1] ?? a.severity;
  const where = a.place || a.areaName || 'Nearby area';
  return `[${sev.toUpperCase()} ALERT] ${a.title}\nLocation: ${where}${a.radiusKm ? ` (${a.radiusKm} km radius)` : ''}\n${a.message}`;
}

function mapsSearchUrl(place) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
}

function getNotificationCategory(n) {
  const type = String(n.type || '').toLowerCase();
  if (type === 'alert' || type === 'emergency') return 'alerts';
  if (type.includes('service') || type.includes('booking') || type.includes('request') || type.includes('rsvp') || type.includes('event')) {
    return 'services';
  }
  return 'social';
}

function getNotificationEmoji(n) {
  const type = String(n.type || '').toLowerCase();
  if (type === 'alert' || type === 'emergency') return '🚨';
  if (type === 'comment' || type === 'reply') return '💬';
  if (type === 'reaction') return '👍';
  if (type === 'share') return '🔁';
  if (type === 'rsvp' || type === 'event') return '📅';
  if (type.includes('service') || type.includes('request')) return '🛠️';
  if (type === 'message') return '✉️';
  return '🔔';
}

function groupNotifications(items) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86400000;
  const groups = [
    { key: 'today', label: 'Today', items: [] },
    { key: 'yesterday', label: 'Yesterday', items: [] },
    { key: 'earlier', label: 'Earlier', items: [] },
  ];
  for (const n of items) {
    const ts = new Date(n.createdAt).getTime();
    if (ts >= todayStart) groups[0].items.push(n);
    else if (ts >= yesterdayStart) groups[1].items.push(n);
    else groups[2].items.push(n);
  }
  return groups.filter((g) => g.items.length > 0);
}

/* ------------------------------ subcomponents ------------------------------ */
function AlertsSkeleton() {
  return (
    <div className="al-skel-list" aria-busy="true" aria-label="Loading alerts">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card al-skel-card">
          <div className="al-skel-bar sk" />
          <div className="al-skel-body">
            <div className="sk" style={{ width: '32%', height: 18, borderRadius: 999 }} />
            <div className="sk" style={{ width: '65%', height: 20, borderRadius: 6 }} />
            <div className="sk" style={{ width: '90%', height: 14, borderRadius: 6 }} />
            <div className="sk" style={{ width: '50%', height: 13, borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function SendAlertModal({ onClose, onSent }) {
  const toast = useToast();
  const { t } = useLang();
  const [v, setV] = useState({ title: '', message: '', severity: 'high', place: '', radiusKm: 5, hours: 12 });
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const set = (k, num) => (e) => {
    setActiveTemplate(null);
    setV((cur) => ({ ...cur, [k]: num ? Number(e.target.value) : e.target.value }));
  };

  const applyTemplate = (tpl) => {
    setActiveTemplate(tpl.id);
    setErrors({});
    setV((cur) => ({
      ...cur,
      title: tpl.title,
      message: tpl.message,
      severity: tpl.severity,
      radiusKm: tpl.radiusKm,
      hours: tpl.hours,
    }));
  };

  async function send() {
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.post('/alerts', {
        ...v,
        title: v.title.trim(),
        message: v.message.trim(),
        ...(v.place.trim() ? { place: v.place.trim() } : { place: undefined }),
      });
      toast(`Alert sent to ${data.alert.notified} neighbour${data.alert.notified === 1 ? '' : 's'}`);
      onSent();
      onClose();
    } catch (e) {
      const p = parseError(e);
      setErrors(p.fields);
      if (!Object.keys(p.fields).length) toast(p.message, 'error');
      setBusy(false);
    }
  }

  const canSubmit = v.title.trim().length >= 2 && v.message.trim().length >= 5;

  return (
    <Modal
      title={t('Send an emergency alert')}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('Cancel')}
          </button>
          <Button className="btn btn-accent" loading={busy} disabled={!canSubmit} onClick={send}>
            <Siren size={16} /> {t('Send to everyone in range')}
          </Button>
        </>
      }
    >
      <div className="al-modal-form">
        <Alert kind="warn">
          Everyone whose home is within the radius gets notified right away. Use this only for real emergencies. For life-threatening cases, call <strong>999</strong> first.
        </Alert>

        <div className="al-tpl-section">
          <span className="label">{t('Quick templates')}</span>
          <div className="al-tpl-grid">
            {ALERT_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={`al-tpl-btn ${activeTemplate === tpl.id ? 'is-active' : ''}`}
                onClick={() => applyTemplate(tpl)}
              >
                {tpl.label}
              </button>
            ))}
          </div>
        </div>

        <Field
          label={t('Headline')}
          aside={<span className="tiny muted">{v.title.length}/150</span>}
          value={v.title}
          onChange={set('title')}
          maxLength={150}
          placeholder="e.g. Fire at Road 4 market"
          error={errors.title}
          data-autofocus
        />

        <Field
          as="textarea"
          label={t('What’s happening and what should people do?')}
          aside={<span className="tiny muted">{v.message.length}/2000</span>}
          value={v.message}
          onChange={set('message')}
          maxLength={2000}
          placeholder="Include clear instructions, safe exits, or precautions for neighbours…"
          error={errors.message}
        />

        <Field
          label={t('Where')}
          value={v.place}
          onChange={set('place')}
          maxLength={200}
          placeholder="e.g. Road 4, near the market"
          error={errors.place}
        />

        <div className="al-sev-picker">
          <span className="label">{t('Severity')}</span>
          <div className="al-sev-options" role="radiogroup" aria-label={t('Severity')}>
            {Object.entries(SEVERITY).map(([k, [badgeCls, label]]) => {
              const selected = v.severity === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`al-sev-opt sev-${k} ${selected ? 'is-selected' : ''}`}
                  onClick={() => setV((cur) => ({ ...cur, severity: k }))}
                >
                  <span className={`badge ${badgeCls}`}>{t(label)}</span>
                  <span className="tiny muted">{SEVERITY_GUIDE[k]}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field-row">
          <Field as="select" label={t('Reach')} value={v.radiusKm} onChange={set('radiusKm', true)}>
            {[1, 2, 3, 5, 10, 20].map((k) => (
              <option key={k} value={k}>
                {k} km around you
              </option>
            ))}
          </Field>
          <Field as="select" label={t('Show for')} value={v.hours} onChange={set('hours', true)}>
            {[1, 3, 6, 12, 24, 48, 72].map((h) => (
              <option key={h} value={h}>
                {h} hour{h > 1 ? 's' : ''}
              </option>
            ))}
          </Field>
        </div>

        {v.title.trim() && (
          <div className={`alert-banner sev-${v.severity} al-preview-banner`} aria-label="Banner preview">
            <Siren size={18} />
            <span>
              <strong>
                {t('{level} alert: {title}', { level: t(SEVERITY[v.severity]?.[1] ?? ''), title: v.title.trim() })}
              </strong>
              <span className="small"> · {v.place.trim() || 'Your area'} · {v.radiusKm} km</span>
            </span>
          </div>
        )}
      </div>
    </Modal>
  );
}

function AlertDetailModal({ alert: a, nowMs, busyId, onClose, onCopy, onResolve }) {
  const { t, lang } = useLang();
  if (!a) return null;
  const timing = getAlertTiming(a, nowMs);
  const where = a.place || a.areaName;

  return (
    <Modal
      title={a.title}
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => onCopy(a)}>
            <Copy size={16} /> {t('Copy alert')}
          </button>
          {a.canResolve && timing.isLive && (
            <Button className="btn btn-primary" loading={busyId === a.id} onClick={() => onResolve(a)}>
              <CheckCircle2 size={16} /> {t('Mark resolved')}
            </Button>
          )}
        </>
      }
    >
      <div className="al-detail">
        <div className="al-detail-badges">
          <span className={`badge ${SEVERITY[a.severity]?.[0]}`}>{t(SEVERITY[a.severity]?.[1] ?? a.severity)}</span>
          {timing.isLive ? (
            <span className="al-pill al-pill-live">
              <span className="al-live-dot" aria-hidden="true" /> {t('Active')} · {timing.remaining}
            </span>
          ) : (
            <span className="badge">{timing.isResolved ? t('Resolved') : t('Expired')}</span>
          )}
          {a.distanceKm != null && (
            <span className="badge">{a.distanceKm < 0.1 ? t('Nearby') : `${a.distanceKm} km away`}</span>
          )}
        </div>

        <p className="al-detail-msg">{a.message}</p>

        <div className="card al-detail-meta">
          {where && (
            <div className="al-detail-row">
              <MapPin size={17} />
              <div>
                <strong>{where}</strong>
                {a.areaName && a.place && a.place !== a.areaName && (
                  <span className="tiny muted" style={{ display: 'block' }}>{a.areaName}</span>
                )}
                <a href={mapsSearchUrl(where)} target="_blank" rel="noopener noreferrer" className="link tiny">
                  {t('Open in Maps')} <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-2px' }} />
                </a>
              </div>
            </div>
          )}
          <div className="al-detail-row">
            <Radio size={17} />
            <div>
              <strong>{a.radiusKm} km broadcast radius</strong>
              <span className="tiny muted" style={{ display: 'block' }}>
                {a.notified ?? 0} verified neighbour{a.notified === 1 ? '' : 's'} notified
              </span>
            </div>
          </div>
          <div className="al-detail-row">
            <Clock size={17} />
            <div>
              <strong>Issued {timeAgo(a.createdAt, lang)}</strong>
              <span className="tiny muted" style={{ display: 'block' }}>
                {a.resolvedAt
                  ? `Resolved ${timeAgo(a.resolvedAt, lang)}`
                  : a.expiresAt
                    ? `Active window: ${new Date(a.expiresAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
                    : ''}
              </span>
            </div>
          </div>
          {a.createdBy && (
            <div className="al-detail-row">
              <Users size={17} />
              <div>
                <strong>{a.createdBy.name}</strong>
                <span className="tiny muted" style={{ display: 'block' }}>
                  {t(ROLE_LABELS[a.createdBy.role] || a.createdBy.role)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

function ConfirmResolveModal({ alert: a, busy, onCancel, onConfirm }) {
  const { t } = useLang();
  if (!a) return null;
  return (
    <Modal
      title={t('Mark this alert as resolved?')}
      size="sm"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            {t('Cancel')}
          </button>
          <Button className="btn btn-primary" loading={busy} onClick={onConfirm}>
            <CheckCircle2 size={16} /> {t('Confirm resolved')}
          </Button>
        </>
      }
    >
      <p className="small muted" style={{ marginBottom: 12 }}>
        The emergency banner will be cleared for neighbours once resolved. Make sure the area is safe.
      </p>
      <div className="card" style={{ padding: '10px 12px' }}>
        <strong style={{ display: 'block', marginBottom: 4 }}>{a.title}</strong>
        <span className="tiny muted">{a.place || a.areaName || 'Your neighbourhood'}</span>
      </div>
    </Modal>
  );
}

/* ------------------------------ main page ------------------------------ */
export default function AlertsPage() {
  const { user } = useAuth();
  const { refresh } = useActivity();
  const router = useRouter();
  const toast = useToast();
  const { lang, t } = useLang();

  const [alerts, setAlerts] = useState(null);
  const [historyAlerts, setHistoryAlerts] = useState(null);
  const [scope, setScope] = useState('active'); // 'active' | 'history'
  const [severityFilter, setSeverityFilter] = useState('all'); // 'all' | 'critical' | 'high' | 'medium' | 'low'
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('severity'); // 'severity' | 'newest' | 'nearest'
  const [viewMode, setViewMode] = useState('cards'); // 'cards' | 'compact'
  const [expandedIds, setExpandedIds] = useState({});

  const [notes, setNotes] = useState(null);
  const [next, setNext] = useState(null);
  const [noteFilter, setNoteFilter] = useState('all'); // 'all' | 'unread' | 'alerts' | 'social' | 'services'
  const [noteSearch, setNoteSearch] = useState('');

  const [sending, setSending] = useState(false);
  const [detailAlert, setDetailAlert] = useState(null);
  const [confirmResolveAlert, setConfirmResolveAlert] = useState(null);
  const [resolvingId, setResolvingId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') setNowMs(Date.now());
    }, 60000);
    return () => clearInterval(id);
  }, []);

  const loadAlerts = useCallback(async (includeHistory = false) => {
    try {
      const [activeRes, histRes] = await Promise.all([
        api.get('/alerts'),
        includeHistory || scope === 'history' ? api.get('/alerts', { params: { history: '1' } }) : Promise.resolve(null),
      ]);
      setAlerts(activeRes.data.alerts || []);
      if (histRes) setHistoryAlerts(histRes.data.alerts || []);
    } catch {
      setAlerts((cur) => cur ?? []);
      if (includeHistory) setHistoryAlerts((cur) => cur ?? []);
    }
  }, [scope]);

  const loadNotifications = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications', { params: { limit: 20 } });
      setNotes(data.notifications || []);
      setNext(data.next ?? null);
    } catch {
      setNotes((cur) => cur ?? []);
    }
  }, []);

  useEffect(() => {
    loadAlerts(true);
    loadNotifications();
  }, [loadAlerts, loadNotifications]);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    await Promise.all([loadAlerts(true), loadNotifications()]);
    refresh();
    setNowMs(Date.now());
    setRefreshing(false);
    toast(t('Alerts refreshed'));
  };

  async function more() {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    try {
      const { data } = await api.get('/notifications', { params: { limit: 20, before: next } });
      setNotes((c) => [...(c || []), ...(data.notifications || [])]);
      setNext(data.next ?? null);
    } catch (e) {
      toast(parseError(e).message, 'error');
    } finally {
      setLoadingMore(false);
    }
  }

  async function readAll() {
    try {
      await api.post('/notifications/read-all');
      setNotes((c) => (c || []).map((n) => ({ ...n, read: true })));
      refresh();
      toast(t('All notifications marked as read'));
    } catch (e) {
      toast(parseError(e).message, 'error');
    }
  }

  async function executeResolve(a) {
    setResolvingId(a.id);
    try {
      await api.patch(`/alerts/${a.id}/resolve`);
      toast(t('Alert marked resolved'));
      setConfirmResolveAlert(null);
      if (detailAlert?.id === a.id) setDetailAlert(null);
      await loadAlerts(true);
      refresh();
    } catch (e) {
      toast(parseError(e).message, 'error');
    } finally {
      setResolvingId(null);
    }
  }

  function openNotification(n) {
    if (!n.read) api.post(`/notifications/${n.id}/read`).then(refresh).catch(() => {});
    setNotes((c) => (c || []).map((x) => (x.id === n.id ? { ...x, read: true } : x)));
    if (n.link && n.link !== '/alerts') router.push(n.link);
    else if (n.link === '/alerts') {
      document.getElementById('em-h')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  async function copyAlert(a) {
    try {
      await navigator.clipboard.writeText(formatAlertSummary(a));
      toast(t('Alert details copied'));
    } catch {
      toast('Could not copy to clipboard', 'error');
    }
  }

  async function copyHelpline(number, label) {
    try {
      await navigator.clipboard.writeText(number);
      toast(`${label}: ${number} copied`);
    } catch {
      toast(`${label}: ${number}`);
    }
  }

  const toggleExpanded = (id) => setExpandedIds((cur) => ({ ...cur, [id]: !cur[id] }));

  /* ------------------------------ derived data ------------------------------ */
  const activeList = useMemo(() => alerts ?? [], [alerts]);
  const historyList = useMemo(() => historyAlerts ?? activeList, [historyAlerts, activeList]);

  const stats = useMemo(() => {
    const urgent = activeList.filter((a) => a.severity === 'critical' || a.severity === 'high').length;
    const resolvedCount = historyList.filter((a) => a.status !== 'active').length;
    const unreadNotes = (notes ?? []).filter((n) => !n.read).length;

    const spotlight = [...activeList].sort((a, b) => {
      const rankDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
      if (rankDiff !== 0) return rankDiff;
      return new Date(b.createdAt) - new Date(a.createdAt);
    })[0] || null;

    return {
      activeCount: activeList.length,
      urgentCount: urgent,
      resolvedCount,
      historyCount: historyList.length,
      unreadNotes,
      spotlight,
    };
  }, [activeList, historyList, notes]);

  const baseAlerts = scope === 'active' ? alerts : historyAlerts;

  const severityCounts = useMemo(() => {
    const list = baseAlerts ?? [];
    const counts = { all: list.length, critical: 0, high: 0, medium: 0, low: 0 };
    for (const a of list) {
      if (a.severity in counts) counts[a.severity] += 1;
    }
    return counts;
  }, [baseAlerts]);

  const filteredAlerts = useMemo(() => {
    if (!baseAlerts) return null;
    const q = search.trim().toLowerCase();
    const list = baseAlerts.filter((a) => {
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
      if (!q) return true;
      const hay = `${a.title} ${a.message} ${a.place || ''} ${a.areaName || ''} ${a.createdBy?.name || ''}`.toLowerCase();
      return hay.includes(q);
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'severity') {
        const activeDiff = Number(b.status === 'active') - Number(a.status === 'active');
        if (activeDiff !== 0) return activeDiff;
        const rankDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
        if (rankDiff !== 0) return rankDiff;
        return new Date(b.createdAt) - new Date(a.createdAt);
      }
      if (sortBy === 'nearest') {
        const da = a.distanceKm ?? 9999;
        const db = b.distanceKm ?? 9999;
        if (da !== db) return da - db;
        return new Date(b.createdAt) - new Date(a.createdAt);
      }
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
  }, [baseAlerts, severityFilter, search, sortBy]);

  const filteredNotes = useMemo(() => {
    if (!notes) return null;
    const q = noteSearch.trim().toLowerCase();
    return notes.filter((n) => {
      if (noteFilter === 'unread' && n.read) return false;
      if (noteFilter === 'alerts' && getNotificationCategory(n) !== 'alerts') return false;
      if (noteFilter === 'social' && getNotificationCategory(n) !== 'social') return false;
      if (noteFilter === 'services' && getNotificationCategory(n) !== 'services') return false;
      if (!q) return true;
      return `${n.message || ''} ${n.actor?.name || ''}`.toLowerCase().includes(q);
    });
  }, [notes, noteFilter, noteSearch]);

  const groupedNotes = useMemo(() => (filteredNotes ? groupNotifications(filteredNotes) : []), [filteredNotes]);

  const noteCounts = useMemo(() => {
    const list = notes ?? [];
    return {
      all: list.length,
      unread: list.filter((n) => !n.read).length,
      alerts: list.filter((n) => getNotificationCategory(n) === 'alerts').length,
      social: list.filter((n) => getNotificationCategory(n) === 'social').length,
      services: list.filter((n) => getNotificationCategory(n) === 'services').length,
    };
  }, [notes]);

  const hasActiveFilters = severityFilter !== 'all' || search.trim() !== '';

  const formatNum = (n) => (lang === 'bn' ? bnDigits(n) : n);

  return (
    <div className="fpage al-page">
      <PageHeader
        icon={Siren}
        title={t('Alerts')}
        subtitle={t('Emergency alerts near you and your notifications.')}
        action={
          <div className="al-header-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleRefreshAll}
              disabled={refreshing}
              title={t('Refresh alerts')}
            >
              <RefreshCw size={15} className={refreshing ? 'spin' : ''} /> {t('Refresh')}
            </button>
            {can(user, 'alert:broadcast') && (
              <button type="button" className="btn btn-accent" onClick={() => setSending(true)}>
                <Siren size={17} /> {t('Send emergency alert')}
              </button>
            )}
          </div>
        }
      />

      {/* Summary KPI strip */}
      <section className="al-stats" aria-label={t('Alert overview')}>
        <button
          type="button"
          className={`card al-stat ${scope === 'active' && severityFilter === 'all' ? 'is-selected' : ''}`}
          onClick={() => {
            setScope('active');
            setSeverityFilter('all');
          }}
        >
          <span className="tiny muted">{t('Active alerts')}</span>
          <strong>{formatNum(stats.activeCount)}</strong>
        </button>
        <button
          type="button"
          className={`card al-stat is-urgent ${severityFilter === 'critical' ? 'is-selected' : ''}`}
          onClick={() => {
            setScope('active');
            setSeverityFilter((s) => (s === 'critical' ? 'all' : 'critical'));
          }}
        >
          <span className="tiny muted">{t('Critical & High')}</span>
          <strong>{formatNum(stats.urgentCount)}</strong>
        </button>
        <button
          type="button"
          className={`card al-stat ${scope === 'history' ? 'is-selected' : ''}`}
          onClick={() => {
            setScope('history');
            setSeverityFilter('all');
          }}
        >
          <span className="tiny muted">{t('Resolved (30d)')}</span>
          <strong>{formatNum(stats.resolvedCount)}</strong>
        </button>
        <button
          type="button"
          className="card al-stat"
          onClick={() => {
            setNoteFilter('unread');
            document.getElementById('notifications')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        >
          <span className="tiny muted">{t('Unread notifications')}</span>
          <strong>{formatNum(stats.unreadNotes)}</strong>
        </button>
      </section>

      {/* Urgent Spotlight */}
      {stats.spotlight && (
        <section className={`card al-spotlight sev-${stats.spotlight.severity}`} aria-label={t('Priority alert')}>
          <div className="al-spotlight-top">
            <span className="al-spotlight-kicker">
              <span className="al-live-dot" aria-hidden="true" />
              <ShieldAlert size={15} />
              <span>{t('Priority active alert')}</span>
              <span className={`badge ${SEVERITY[stats.spotlight.severity]?.[0]}`}>
                {t(SEVERITY[stats.spotlight.severity]?.[1] ?? stats.spotlight.severity)}
              </span>
            </span>
            <span className="tiny muted">{getAlertTiming(stats.spotlight, nowMs).remaining}</span>
          </div>
          <div className="al-spotlight-main">
            <div className="al-spotlight-copy">
              <h3>{stats.spotlight.title}</h3>
              <p className="small">{stats.spotlight.message}</p>
              <div className="al-meta-inline tiny muted">
                <span>
                  <MapPin size={13} /> {stats.spotlight.place || stats.spotlight.areaName}
                </span>
                {stats.spotlight.distanceKm != null && <span>{stats.spotlight.distanceKm} km away</span>}
                <span>
                  {formatNum(stats.spotlight.notified ?? 0)} neighbours notified
                </span>
              </div>
            </div>
            <div className="al-spotlight-btns">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => setDetailAlert(stats.spotlight)}>
                {t('View details')}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => copyAlert(stats.spotlight)}>
                <Copy size={14} /> {t('Copy')}
              </button>
              {stats.spotlight.canResolve && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmResolveAlert(stats.spotlight)}
                >
                  <CheckCircle2 size={14} /> {t('Resolve')}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Emergency Helplines Quick-Access */}
      <section className="card al-helplines" aria-label={t('Emergency helplines')}>
        <div className="al-helplines-head">
          <Phone size={15} />
          <strong className="small">{t('Emergency helplines')}</strong>
          <span className="tiny muted">{t('Tap to call or copy')}</span>
        </div>
        <div className="al-helplines-list">
          {EMERGENCY_HELPLINES.map((h) => (
            <div key={h.number} className="al-helpline-chip">
              <a href={`tel:${h.number}`} className="al-helpline-call">
                <strong>{h.number}</strong>
                <span className="tiny muted">{h.label}</span>
              </a>
              <button
                type="button"
                className="icon-btn al-helpline-copy"
                aria-label={`Copy ${h.label} ${h.number}`}
                title={`Copy ${h.number}`}
                onClick={() => copyHelpline(h.number, h.label)}
              >
                <Copy size={13} />
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* Emergency Alerts Section */}
      <section aria-labelledby="em-h" className="al-section">
        <div className="al-section-head">
          <div>
            <h2 id="em-h" className="card-title">
              {scope === 'history' ? t('Alerts in the last 30 days') : t('Active emergency alerts')}
            </h2>
            <p className="tiny muted">
              {scope === 'history'
                ? 'Active and resolved alerts within 20 km over the last 30 days.'
                : 'Live alerts whose broadcast radius covers your home area.'}
            </p>
          </div>
          <div className="seg seg-sm" role="tablist" aria-label="Alert scope">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'active'}
              className={scope === 'active' ? 'is-active' : ''}
              onClick={() => setScope('active')}
            >
              {t('Active')} ({formatNum(stats.activeCount)})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'history'}
              className={scope === 'history' ? 'is-active' : ''}
              onClick={() => setScope('history')}
            >
              {t('30d history')} ({formatNum(stats.historyCount)})
            </button>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="card al-controls">
          <div className="toolbar">
            <div className="table-search al-search">
              <Search size={16} className="al-search-ico" aria-hidden="true" />
              <input
                type="search"
                className="input"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Search alerts by title, area, or message…')}
                aria-label={t('Search alerts')}
              />
              {search && (
                <button
                  type="button"
                  className="icon-btn al-search-clear"
                  aria-label={t('Clear search')}
                  onClick={() => setSearch('')}
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <select
              className="select"
              aria-label={t('Sort alerts')}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="severity">{t('Sort: Most severe')}</option>
              <option value="newest">{t('Sort: Newest first')}</option>
              <option value="nearest">{t('Sort: Nearest first')}</option>
            </select>

            <div className="seg seg-sm" role="group" aria-label={t('View density')}>
              <button
                type="button"
                className={viewMode === 'cards' ? 'is-active' : ''}
                onClick={() => setViewMode('cards')}
                title="Detailed view"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                className={viewMode === 'compact' ? 'is-active' : ''}
                onClick={() => setViewMode('compact')}
                title="Compact view"
              >
                <List size={15} />
              </button>
            </div>
          </div>

          <div className="al-chips" role="group" aria-label={t('Filter by severity')}>
            {['all', 'critical', 'high', 'medium', 'low'].map((lvl) => {
              const active = severityFilter === lvl;
              const label = lvl === 'all' ? t('All severities') : t(SEVERITY[lvl][1]);
              return (
                <button
                  key={lvl}
                  type="button"
                  className={`al-chip ${lvl !== 'all' ? `sev-${lvl}` : ''} ${active ? 'is-active' : ''}`}
                  onClick={() => setSeverityFilter(lvl)}
                >
                  <span>{label}</span>
                  <span className="al-chip-count">{formatNum(severityCounts[lvl] ?? 0)}</span>
                </button>
              );
            })}
            {hasActiveFilters && (
              <button
                type="button"
                className="link small al-clear-filters"
                onClick={() => {
                  setSeverityFilter('all');
                  setSearch('');
                }}
              >
                {t('Reset filters')}
              </button>
            )}
          </div>
        </div>

        {/* Alert list */}
        {!filteredAlerts ? (
          <AlertsSkeleton />
        ) : filteredAlerts.length === 0 ? (
          hasActiveFilters ? (
            <div className="card al-empty">
              <AlertTriangle size={24} />
              <div>
                <strong>{t('No matching alerts')}</strong>
                <p className="small muted">{t('Try clearing your search or choosing another severity filter.')}</p>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setSeverityFilter('all');
                  setSearch('');
                }}
              >
                {t('Reset filters')}
              </button>
            </div>
          ) : (
            <div className="card all-clear">
              <CheckCircle2 size={22} />
              <span>
                <strong>{t('All clear.')}</strong>{' '}
                {scope === 'history'
                  ? t('No emergency alerts recorded in your area over the last 30 days.')
                  : t('No emergency alerts in your area right now.')}
              </span>
            </div>
          )
        ) : (
          <div className={`em-list al-list is-${viewMode}`}>
            {filteredAlerts.map((a) => {
              const timing = getAlertTiming(a, nowMs);
              const isExpanded = Boolean(expandedIds[a.id]);
              const isLong = (a.message?.length ?? 0) > 190;
              const where = a.place || a.areaName;

              return (
                <article
                  key={a.id}
                  className={`em al-card card sev-${a.severity} ${timing.isResolved ? 'is-done' : ''} ${viewMode === 'compact' ? 'is-compact' : ''}`}
                >
                  <header className="al-card-head">
                    <span className={`badge ${SEVERITY[a.severity][0]}`}>{t(SEVERITY[a.severity][1])}</span>
                    {timing.isLive ? (
                      <span className="al-pill al-pill-live">
                        {timing.isUrgent && <span className="al-live-dot" aria-hidden="true" />}
                        {timing.remaining}
                      </span>
                    ) : (
                      <span className="badge">{timing.isResolved ? t('Resolved') : t('Expired')}</span>
                    )}
                    {a.distanceKm != null && (
                      <span className="badge">
                        {a.distanceKm < 0.1 ? t('Nearby') : `${a.distanceKm} km`}
                      </span>
                    )}
                    <span className="tiny muted al-time">{timeAgo(a.createdAt, lang)}</span>
                  </header>

                  <h3 className="al-card-title">
                    <button type="button" className="al-title-btn" onClick={() => setDetailAlert(a)}>
                      {a.title}
                    </button>
                  </h3>

                  {viewMode !== 'compact' && (
                    <div className="al-msg-wrap">
                      <p className={`al-card-msg ${isLong && !isExpanded ? 'is-clamped' : ''}`}>{a.message}</p>
                      {isLong && (
                        <button type="button" className="link tiny" onClick={() => toggleExpanded(a.id)}>
                          {isExpanded ? t('See less') : t('See more')}
                        </button>
                      )}
                    </div>
                  )}

                  <div className="al-card-meta small muted">
                    {where && (
                      <span>
                        <MapPin size={13} /> {where}
                      </span>
                    )}
                    <span>
                      <Radio size={13} /> {a.radiusKm} km · {formatNum(a.notified ?? 0)} notified
                    </span>
                    {a.createdBy?.name && (
                      <span>
                        by {a.createdBy.name} ({t(ROLE_LABELS[a.createdBy.role] || a.createdBy.role)})
                      </span>
                    )}
                  </div>

                  <footer className="al-card-foot">
                    <div className="al-card-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setDetailAlert(a)}>
                        {t('Details')}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyAlert(a)}>
                        <Copy size={14} /> {t('Copy')}
                      </button>
                      {where && (
                        <a
                          href={mapsSearchUrl(where)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-ghost btn-sm"
                        >
                          <ExternalLink size={14} /> {t('Map')}
                        </a>
                      )}
                    </div>
                    {a.canResolve && timing.isLive && (
                      <button
                        type="button"
                        className="btn btn-sm al-resolve-btn"
                        disabled={resolvingId === a.id}
                        onClick={() => setConfirmResolveAlert(a)}
                      >
                        <CheckCircle2 size={15} /> {t('Mark resolved')}
                      </button>
                    )}
                  </footer>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Notifications Section */}
      <section aria-labelledby="nt-h" id="notifications" className="card al-notes-card">
        <div className="al-notes-head">
          <div className="al-notes-title-row">
            <h2 id="nt-h" className="card-title">
              <Bell size={18} /> {t('Notifications')}
              {stats.unreadNotes > 0 && <span className="badge badge-green">{formatNum(stats.unreadNotes)} unread</span>}
            </h2>
            {notes?.some((n) => !n.read) && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={readAll}>
                <CheckCheck size={15} /> {t('Mark all read')}
              </button>
            )}
          </div>

          <div className="al-notes-controls">
            <div className="al-chips" role="group" aria-label={t('Filter notifications')}>
              {[
                ['all', 'All'],
                ['unread', 'Unread'],
                ['alerts', 'Alerts'],
                ['social', 'Activity'],
                ['services', 'Events & Services'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`al-chip ${noteFilter === key ? 'is-active' : ''}`}
                  onClick={() => setNoteFilter(key)}
                >
                  <span>{t(label)}</span>
                  <span className="al-chip-count">{formatNum(noteCounts[key] ?? 0)}</span>
                </button>
              ))}
            </div>

            <div className="al-note-search">
              <Search size={14} className="al-search-ico" aria-hidden="true" />
              <input
                type="search"
                className="input"
                value={noteSearch}
                onChange={(e) => setNoteSearch(e.target.value)}
                placeholder={t('Filter notifications…')}
                aria-label={t('Filter notifications')}
              />
            </div>
          </div>
        </div>

        {!filteredNotes ? (
          <div style={{ padding: 18 }}>
            <AlertsSkeleton />
          </div>
        ) : filteredNotes.length === 0 ? (
          <div className="al-notes-empty">
            <Bell size={22} className="muted" />
            <p className="small muted">
              {noteFilter === 'unread'
                ? t('You’re all caught up. No unread notifications.')
                : noteSearch.trim()
                  ? t('No notifications match your search.')
                  : t('Nothing yet. Reactions, comments, RSVPs, offers and requests will show up here.')}
            </p>
          </div>
        ) : (
          <div className="al-note-groups">
            {groupedNotes.map((group) => (
              <div key={group.key} className="al-note-group">
                <div className="al-note-group-head tiny muted">{t(group.label)}</div>
                <ul className="note-list">
                  {group.items.map((n) => (
                    <li key={n.id}>
                      <button type="button" className={n.read ? '' : 'is-unread'} onClick={() => openNotification(n)}>
                        <span className="al-note-avatar-wrap">
                          {n.actor ? (
                            <Avatar user={n.actor} size={40} />
                          ) : (
                            <span className="bell-sys">
                              <Flame size={17} />
                            </span>
                          )}
                          <span className="al-note-emoji" aria-hidden="true">
                            {getNotificationEmoji(n)}
                          </span>
                        </span>
                        <span className="al-note-body">
                          <span className="bell-msg">{n.message}</span>
                          <span className="tiny muted">{timeAgo(n.createdAt, lang)}</span>
                        </span>
                        {!n.read && <span className="al-unread-dot" aria-label="Unread" />}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {next && (
          <div className="fb-more">
            <Button className="btn btn-sm" loading={loadingMore} onClick={more}>
              {t('Load more')}
            </Button>
          </div>
        )}
      </section>

      {sending && (
        <SendAlertModal
          onClose={() => setSending(false)}
          onSent={() => {
            loadAlerts(true);
            loadNotifications();
            refresh();
          }}
        />
      )}

      <AlertDetailModal
        alert={detailAlert}
        nowMs={nowMs}
        busyId={resolvingId}
        onClose={() => setDetailAlert(null)}
        onCopy={copyAlert}
        onResolve={(a) => {
          setDetailAlert(null);
          setConfirmResolveAlert(a);
        }}
      />

      <ConfirmResolveModal
        alert={confirmResolveAlert}
        busy={Boolean(confirmResolveAlert && resolvingId === confirmResolveAlert.id)}
        onCancel={() => setConfirmResolveAlert(null)}
        onConfirm={() => executeResolve(confirmResolveAlert)}
      />
    </div>
  );
}
