import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Bell,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  LayoutGrid,
  List,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Siren,
  X,
} from 'lucide-react'
import { createAlert, getAlerts, getNotifications, markAllNotificationsRead, markNotificationRead, updateAlert } from '../lib/api'
import { SEVERITIES, SEVERITY_PILL } from '../lib/constants'
import { formatDateTime, labelize, timeAgo } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { Avatar, Empty, ErrorText, Field, Modal } from '../components/ui'
import { LocationField } from '../components/FormBits'
import { t } from '../lib/i18n'

const NOTIF_ICON = { emergency: '🚨', reaction: '👍', comment: '💬', share: '🔁', event: '📅', help_request: '🤝', message: '✉️', system: '📣', report: '🛡️' }
const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1 }

const SEVERITY_GUIDE = {
  critical: 'Life-safety hazard or urgent evacuation (fire, major flood, gas leak)',
  high: 'Immediate local danger or active disruption requiring quick caution',
  medium: 'Important neighborhood notice (outage, road block, utility issue)',
  low: 'Preventive advisory or minor safety update for nearby residents',
}

const ALERT_TEMPLATES = [
  {
    id: 'fire',
    label: 'Fire / Smoke',
    severity: 'critical',
    title: 'Fire hazard reported nearby',
    message: 'Smoke or fire spotted in the area. Keep roads clear for Fire Service vehicles and avoid the affected block until declared safe.',
  },
  {
    id: 'gas',
    label: 'Gas Leak',
    severity: 'critical',
    title: 'Gas leak warning — avoid open flames',
    message: 'Strong gas smell reported. Do not light matches, stoves, or switches nearby. Keep windows open and stay clear of the lane.',
  },
  {
    id: 'flood',
    label: 'Waterlogging',
    severity: 'high',
    title: 'Heavy waterlogging on main road',
    message: 'Deep water accumulation reported. Avoid low-lying lanes, watch out for open drains and downed wires, and use alternative routes.',
  },
  {
    id: 'outage',
    label: 'Power / Water',
    severity: 'medium',
    title: 'Utility service disruption',
    message: 'Temporary electricity or water supply disruption affecting nearby blocks. Please conserve backup supplies and check on elderly neighbors.',
  },
  {
    id: 'missing',
    label: 'Missing Person',
    severity: 'high',
    title: 'Urgent: Help locate missing neighbor',
    message: 'Please keep an eye out and contact neighborhood coordinators or call 999 immediately if seen.',
  },
  {
    id: 'road',
    label: 'Road Hazard',
    severity: 'low',
    title: 'Road blockage or traffic hazard',
    message: 'Lane temporarily blocked due to repair work or fallen debris. Drivers and pedestrians are advised to take a detour.',
  },
]

const HELPLINES = [
  { label: 'National Emergency', number: '999' },
  { label: 'Fire Service', number: '16163' },
  { label: 'Health Helpline', number: '16263' },
  { label: 'Women & Children', number: '109' },
]

function mapsUrlForAlert(a) {
  if (a.latitude != null && a.longitude != null) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${a.latitude},${a.longitude}`)}`
  }
  const q = a.location_name || a.neighborhood?.name
  return q ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}` : ''
}

function formatAlertShareText(a) {
  const where = a.location_name || a.neighborhood?.name || 'Local neighborhood'
  return `[${String(a.severity || 'alert').toUpperCase()} ALERT] ${a.title}\nLocation: ${where}\n${a.message}`
}

function getNotifCategory(n) {
  const type = String(n.type || '').toLowerCase()
  if (type === 'emergency' || type === 'alert') return 'emergency'
  if (type === 'message') return 'messages'
  return 'community'
}

function groupNotificationsByDay(items) {
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterdayStart = todayStart - 86400000
  const groups = [
    { key: 'today', label: 'Today', items: [] },
    { key: 'yesterday', label: 'Yesterday', items: [] },
    { key: 'earlier', label: 'Earlier', items: [] },
  ]
  for (const n of items) {
    const ts = new Date(n.created_at).getTime()
    if (ts >= todayStart) groups[0].items.push(n)
    else if (ts >= yesterdayStart) groups[1].items.push(n)
    else groups[2].items.push(n)
  }
  return groups.filter((g) => g.items.length > 0)
}

function AlertsSkeleton() {
  return (
    <div className="al2-skel-list" aria-busy="true" aria-label={t('Loading')}>
      {[0, 1, 2].map((i) => (
        <div key={i} className="card al2-skel-card">
          <div className="al2-skel-bar" />
          <div className="al2-skel-body">
            <div className="al2-skel-line" style={{ width: '34%', height: 18 }} />
            <div className="al2-skel-line" style={{ width: '68%', height: 20 }} />
            <div className="al2-skel-line" style={{ width: '92%', height: 14 }} />
            <div className="al2-skel-line" style={{ width: '48%', height: 13 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function Alerts() {
  const [params, setParams] = useSearchParams()
  const { counts } = useOutletContext() || {}
  const tab = params.get('tab') === 'notifications' ? 'notifications' : 'alerts'

  return (
    <div className="page page-narrow al2-page">
      <div className="page-head">
        <div>
          <h2>{t('Alerts')}</h2>
          <p>{t('Emergency alerts for your area and your personal notifications.')}</p>
        </div>
      </div>

      <div className="tabs">
        <button className={`tab ${tab === 'alerts' ? 'active' : ''}`} onClick={() => setParams({})}>
          <Siren size={16} /> {t('Emergency alerts')}
          {(counts?.alerts ?? 0) > 0 && <span className="nav-badge hot">{counts.alerts}</span>}
        </button>
        <button className={`tab ${tab === 'notifications' ? 'active' : ''}`} onClick={() => setParams({ tab: 'notifications' })}>
          <Bell size={16} /> {t('Notifications')}
          {(counts?.notifications ?? 0) > 0 && <span className="nav-badge">{counts.notifications}</span>}
        </button>
      </div>

      {tab === 'alerts' ? <EmergencyAlerts /> : <Notifications />}
    </div>
  )
}

function EmergencyAlerts() {
  const { profile, isAdmin } = useAuth()
  const { refreshCounts, counts } = useOutletContext() || {}
  const toast = useToast()

  const [allAlerts, setAllAlerts] = useState(null)
  const [status, setStatus] = useState('active') // 'active' | 'resolved' | 'all'
  const [severityFilter, setSeverityFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('severity') // 'severity' | 'newest' | 'oldest'
  const [viewMode, setViewMode] = useState('cards') // 'cards' | 'compact'
  const [expandedIds, setExpandedIds] = useState({})
  const [creating, setCreating] = useState(false)
  const [detailAlert, setDetailAlert] = useState(null)
  const [confirmResolveAlert, setConfirmResolveAlert] = useState(null)
  const [resolvingId, setResolvingId] = useState(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setAllAlerts(null)
    try {
      const data = await getAlerts({ status: '' })
      setAllAlerts(data || [])
    } catch {
      setAllAlerts([])
    }
  }, [])

  useEffect(() => {
    load(true)
  }, [load])

  const handleRefresh = async () => {
    setRefreshing(true)
    await load(false)
    refreshCounts?.()
    setRefreshing(false)
    toast(t('Alerts refreshed'))
  }

  const executeResolve = async (a) => {
    setResolvingId(a.id)
    try {
      await updateAlert(a.id, { status: 'resolved' })
      toast(t('Alert marked resolved'))
      setConfirmResolveAlert(null)
      if (detailAlert?.id === a.id) setDetailAlert(null)
      await load(false)
      refreshCounts?.()
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setResolvingId(null)
    }
  }

  const copyAlert = async (a) => {
    try {
      await navigator.clipboard.writeText(formatAlertShareText(a))
      toast(t('Alert details copied'))
    } catch {
      toast(t('Could not copy to clipboard'), 'error')
    }
  }

  const copyHelpline = async (number, label) => {
    try {
      await navigator.clipboard.writeText(number)
      toast(`${label}: ${number}`)
    } catch {
      toast(`${label}: ${number}`)
    }
  }

  const stats = useMemo(() => {
    const list = allAlerts || []
    const active = list.filter((a) => a.status === 'active')
    const resolved = list.filter((a) => a.status === 'resolved')
    const urgent = active.filter((a) => a.severity === 'critical' || a.severity === 'high')
    const spotlight = [...active].sort((a, b) => {
      const r = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0)
      if (r !== 0) return r
      return new Date(b.created_at) - new Date(a.created_at)
    })[0] || null

    return {
      total: list.length,
      activeCount: active.length,
      resolvedCount: resolved.length,
      urgentCount: urgent.length,
      spotlight,
    }
  }, [allAlerts])

  const severityCounts = useMemo(() => {
    const list = (allAlerts || []).filter((a) => status === 'all' || a.status === status)
    const map = { all: list.length, critical: 0, high: 0, medium: 0, low: 0 }
    for (const a of list) {
      if (a.severity in map) map[a.severity] += 1
    }
    return map
  }, [allAlerts, status])

  const filtered = useMemo(() => {
    if (allAlerts === null) return null
    const q = search.trim().toLowerCase()
    const list = allAlerts.filter((a) => {
      if (status !== 'all' && a.status !== status) return false
      if (severityFilter !== 'all' && a.severity !== severityFilter) return false
      if (!q) return true
      const hay = `${a.title || ''} ${a.message || ''} ${a.location_name || ''} ${a.neighborhood?.name || ''} ${a.author?.full_name || ''}`.toLowerCase()
      return hay.includes(q)
    })
    return [...list].sort((a, b) => {
      if (sortBy === 'severity') {
        const activeDiff = Number(b.status === 'active') - Number(a.status === 'active')
        if (activeDiff !== 0) return activeDiff
        const r = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0)
        if (r !== 0) return r
        return new Date(b.created_at) - new Date(a.created_at)
      }
      if (sortBy === 'oldest') return new Date(a.created_at) - new Date(b.created_at)
      return new Date(b.created_at) - new Date(a.created_at)
    })
  }, [allAlerts, status, severityFilter, search, sortBy])

  const hasFilters = severityFilter !== 'all' || search.trim() !== ''
  const [, setParams] = useSearchParams()

  return (
    <div className="al2-stack">
      {/* KPI summary cards */}
      <div className="al2-stats">
        <button
          type="button"
          className={`card al2-stat ${status === 'active' && severityFilter === 'all' ? 'is-selected' : ''}`}
          onClick={() => {
            setStatus('active')
            setSeverityFilter('all')
          }}
        >
          <span className="small muted">{t('Active')}</span>
          <strong>{stats.activeCount}</strong>
        </button>
        <button
          type="button"
          className={`card al2-stat is-urgent ${severityFilter === 'critical' ? 'is-selected' : ''}`}
          onClick={() => {
            setStatus('active')
            setSeverityFilter((s) => (s === 'critical' ? 'all' : 'critical'))
          }}
        >
          <span className="small muted">{t('Critical & High')}</span>
          <strong>{stats.urgentCount}</strong>
        </button>
        <button
          type="button"
          className={`card al2-stat ${status === 'resolved' ? 'is-selected' : ''}`}
          onClick={() => {
            setStatus('resolved')
            setSeverityFilter('all')
          }}
        >
          <span className="small muted">{t('Resolved')}</span>
          <strong>{stats.resolvedCount}</strong>
        </button>
        <button
          type="button"
          className="card al2-stat"
          onClick={() => setParams({ tab: 'notifications' })}
        >
          <span className="small muted">{t('Unread notifications')}</span>
          <strong>{counts?.notifications ?? 0}</strong>
        </button>
      </div>

      {/* Priority Spotlight */}
      {stats.spotlight && (
        <div className={`card al2-spotlight ${stats.spotlight.severity}`}>
          <div className="al2-spot-top">
            <span className="al2-spot-kicker">
              <span className="al2-live-dot" aria-hidden="true" />
              <ShieldAlert size={14} /> {t('Priority active alert')}
            </span>
            <span className={`pill ${SEVERITY_PILL[stats.spotlight.severity] || 'dark'}`}>
              {labelize(stats.spotlight.severity)}
            </span>
          </div>
          <div className="al2-spot-main">
            <div style={{ flex: 1, minWidth: 220 }}>
              <h3>{stats.spotlight.title}</h3>
              <p className="small" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{stats.spotlight.message}</p>
              <div className="meta-row" style={{ marginTop: 8 }}>
                {stats.spotlight.location_name && <span><MapPin size={13} /> {stats.spotlight.location_name}</span>}
                {stats.spotlight.neighborhood && <span>🏘️ {stats.spotlight.neighborhood.name}</span>}
                <span>{timeAgo(stats.spotlight.created_at)}</span>
              </div>
            </div>
            <div className="al2-spot-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setDetailAlert(stats.spotlight)}>
                {t('Details')}
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyAlert(stats.spotlight)}>
                <Copy size={14} /> {t('Copy')}
              </button>
              {(stats.spotlight.created_by === profile.id || isAdmin) && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirmResolveAlert(stats.spotlight)}>
                  <CheckCircle2 size={14} /> {t('Mark resolved')}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Helplines Bar */}
      <div className="card al2-helplines">
        <div className="al2-helplines-head">
          <Phone size={15} />
          <strong>{t('Emergency helplines')}</strong>
          <span className="small muted">{t('Tap to call or copy')}</span>
        </div>
        <div className="al2-helplines-grid">
          {HELPLINES.map((h) => (
            <div key={h.number} className="al2-helpline-chip">
              <a href={`tel:${h.number}`} className="al2-helpline-link">
                <b>{h.number}</b>
                <span>{h.label}</span>
              </a>
              <button
                type="button"
                className="icon-btn ghost"
                aria-label={`Copy ${h.label}`}
                onClick={() => copyHelpline(h.number, h.label)}
              >
                <Copy size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Controls */}
      <div className="card al2-controls">
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div className="chips">
            <button type="button" className={`chip ${status === 'active' ? 'active' : ''}`} onClick={() => setStatus('active')}>
              {t('Active')} ({stats.activeCount})
            </button>
            <button type="button" className={`chip ${status === 'resolved' ? 'active' : ''}`} onClick={() => setStatus('resolved')}>
              {t('Resolved')} ({stats.resolvedCount})
            </button>
            <button type="button" className={`chip ${status === 'all' ? 'active' : ''}`} onClick={() => setStatus('all')}>
              {t('All')} ({stats.total})
            </button>
          </div>

          <div className="al2-toolbar-right">
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRefresh} disabled={refreshing}>
              <RefreshCw size={14} className={refreshing ? 'spinner' : ''} /> {t('Refresh')}
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setCreating(true)}>
              <Plus size={16} /> {t('Raise an alert')}
            </button>
          </div>
        </div>

        <div className="al2-filter-row">
          <div className="al2-search">
            <Search size={15} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search alerts, locations, or neighbors…')}
              aria-label={t('Search')}
            />
            {search && (
              <button type="button" className="icon-btn ghost" aria-label={t('Clear')} onClick={() => setSearch('')}>
                <X size={14} />
              </button>
            )}
          </div>

          <select className="select" style={{ width: 'auto', minWidth: 150 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label={t('Sort')}>
            <option value="severity">{t('Most severe')}</option>
            <option value="newest">{t('Newest first')}</option>
            <option value="oldest">{t('Oldest first')}</option>
          </select>

          <div className="chips">
            <button
              type="button"
              className={`chip ${viewMode === 'cards' ? 'active' : ''}`}
              onClick={() => setViewMode('cards')}
              title="Card view"
            >
              <LayoutGrid size={14} />
            </button>
            <button
              type="button"
              className={`chip ${viewMode === 'compact' ? 'active' : ''}`}
              onClick={() => setViewMode('compact')}
              title="Compact view"
            >
              <List size={14} />
            </button>
          </div>
        </div>

        <div className="chips">
          {['all', ...SEVERITIES].map((lvl) => (
            <button
              key={lvl}
              type="button"
              className={`chip ${severityFilter === lvl ? 'active' : ''}`}
              onClick={() => setSeverityFilter(lvl)}
            >
              {lvl === 'all' ? t('All severities') : labelize(lvl)} ({severityCounts[lvl] ?? 0})
            </button>
          ))}
          {hasFilters && (
            <button
              type="button"
              className="link small"
              style={{ marginLeft: 'auto' }}
              onClick={() => {
                setSeverityFilter('all')
                setSearch('')
              }}
            >
              {t('Clear filters')}
            </button>
          )}
        </div>
      </div>

      {/* Alert List */}
      {filtered === null ? (
        <AlertsSkeleton />
      ) : filtered.length === 0 ? (
        hasFilters ? (
          <div className="card">
            <Empty
              icon={AlertTriangle}
              title={t('No matching alerts')}
              text={t('Nothing matches your search.')}
              action={
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setSeverityFilter('all')
                    setSearch('')
                  }}
                >
                  {t('Clear filters')}
                </button>
              }
            />
          </div>
        ) : (
          <div className="card">
            <Empty
              icon={CheckCircle2}
              title={status === 'resolved' ? t('No resolved alerts') : t('All clear')}
              text={status === 'resolved' ? '' : t('No active emergencies in your area right now.')}
            />
          </div>
        )
      ) : (
        <div className={`list al2-list is-${viewMode}`}>
          {filtered.map((a) => {
            const isActive = a.status === 'active'
            const isUrgent = isActive && (a.severity === 'critical' || a.severity === 'high')
            const canResolve = isActive && (a.created_by === profile.id || isAdmin)
            const mapHref = mapsUrlForAlert(a)
            const isExpanded = Boolean(expandedIds[a.id])
            const isLong = (a.message?.length || 0) > 190

            return (
              <article
                key={a.id}
                className={`alert-card al2-card ${a.severity} ${!isActive ? 'is-resolved' : ''} ${viewMode === 'compact' ? 'is-compact' : ''}`}
              >
                <div className="al2-card-top">
                  <div className="al2-card-badges">
                    <span className={`pill ${SEVERITY_PILL[a.severity] || 'dark'}`}>{labelize(a.severity)}</span>
                    {isActive ? (
                      <span className="al2-status-pill is-live">
                        {isUrgent && <span className="al2-live-dot" aria-hidden="true" />}
                        {t('Active')}
                      </span>
                    ) : (
                      <span className="pill">{t('Resolved')}</span>
                    )}
                  </div>
                  <span className="small muted">{timeAgo(a.created_at)}</span>
                </div>

                <h4>
                  <button type="button" className="al2-title-btn" onClick={() => setDetailAlert(a)}>
                    <AlertTriangle size={17} /> {a.title}
                  </button>
                </h4>

                {viewMode !== 'compact' && (
                  <div>
                    <p className={`al2-msg ${isLong && !isExpanded ? 'is-clamped' : ''}`}>{a.message}</p>
                    {isLong && (
                      <button
                        type="button"
                        className="link small"
                        onClick={() => setExpandedIds((cur) => ({ ...cur, [a.id]: !cur[a.id] }))}
                      >
                        {isExpanded ? t('See less') : t('See more')}
                      </button>
                    )}
                  </div>
                )}

                <div className="meta-row">
                  {a.location_name && <span><MapPin size={13} /> {a.location_name}</span>}
                  {a.neighborhood && <span>🏘️ {a.neighborhood.name}</span>}
                  <span>{t('Raised by')} {a.author?.full_name || t('Neighbor')}</span>
                </div>

                <div className="al2-card-foot">
                  <div className="al2-card-actions">
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDetailAlert(a)}>
                      {t('Details')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyAlert(a)}>
                      <Copy size={14} /> {t('Copy')}
                    </button>
                    {mapHref && (
                      <a href={mapHref} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
                        <ExternalLink size={14} /> {t('See on map')}
                      </a>
                    )}
                  </div>
                  {canResolve && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={resolvingId === a.id}
                      onClick={() => setConfirmResolveAlert(a)}
                    >
                      <CheckCircle2 size={15} /> {t('Mark resolved')}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {creating && (
        <AlertForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false)
            load(false)
            refreshCounts?.()
          }}
        />
      )}

      {detailAlert && (
        <AlertDetailModal
          alert={detailAlert}
          canResolve={detailAlert.status === 'active' && (detailAlert.created_by === profile.id || isAdmin)}
          onClose={() => setDetailAlert(null)}
          onCopy={copyAlert}
          onResolve={(a) => {
            setDetailAlert(null)
            setConfirmResolveAlert(a)
          }}
        />
      )}

      {confirmResolveAlert && (
        <Modal
          title={t('Mark this alert as resolved?')}
          onClose={() => setConfirmResolveAlert(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmResolveAlert(null)}>
                {t('Cancel')}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={resolvingId === confirmResolveAlert.id}
                onClick={() => executeResolve(confirmResolveAlert)}
              >
                <CheckCircle2 size={15} /> {resolvingId === confirmResolveAlert.id ? t('Saving…') : t('Mark resolved')}
              </button>
            </>
          }
        >
          <p className="small muted" style={{ marginBottom: 12 }}>
            {t('Once resolved, this alert moves out of the active emergencies list for your neighborhood.')}
          </p>
          <div className="card" style={{ padding: 12 }}>
            <strong>{confirmResolveAlert.title}</strong>
            <div className="small muted" style={{ marginTop: 4 }}>
              {confirmResolveAlert.location_name || confirmResolveAlert.neighborhood?.name || ''}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

function AlertDetailModal({ alert: a, canResolve, onClose, onCopy, onResolve }) {
  const mapHref = mapsUrlForAlert(a)
  return (
    <Modal
      title={a.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={() => onCopy(a)}>
            <Copy size={15} /> {t('Copy')}
          </button>
          {canResolve && (
            <button type="button" className="btn btn-primary" onClick={() => onResolve(a)}>
              <CheckCircle2 size={15} /> {t('Mark resolved')}
            </button>
          )}
        </>
      }
    >
      <div className="al2-detail">
        <div className="al2-card-badges">
          <span className={`pill ${SEVERITY_PILL[a.severity] || 'dark'}`}>{labelize(a.severity)}</span>
          <span className={`al2-status-pill ${a.status === 'active' ? 'is-live' : ''}`}>
            {a.status === 'active' ? t('Active') : t('Resolved')}
          </span>
        </div>

        <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{a.message}</p>

        <div className="al2-detail-box">
          {(a.location_name || a.neighborhood?.name) && (
            <div className="al2-detail-row">
              <MapPin size={16} />
              <div>
                <strong>{a.location_name || a.neighborhood?.name}</strong>
                {a.neighborhood?.name && a.location_name && (
                  <div className="small muted">{a.neighborhood.name}</div>
                )}
                {mapHref && (
                  <a href={mapHref} target="_blank" rel="noopener noreferrer" className="link small">
                    {t('See on map')} <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-2px' }} />
                  </a>
                )}
              </div>
            </div>
          )}
          <div className="al2-detail-row">
            <Clock size={16} />
            <div>
              <strong>{formatDateTime(a.created_at)}</strong>
              <div className="small muted">{timeAgo(a.created_at)}</div>
            </div>
          </div>
          {a.author && (
            <div className="al2-detail-row">
              <Avatar src={a.author.avatar_url} name={a.author.full_name} size={32} />
              <div>
                <strong>{a.author.full_name}</strong>
                <div className="small muted">{t('Raised by')}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

export function AlertForm({ onClose, onSaved }) {
  const { profile } = useAuth()
  const toast = useToast()
  const [form, setForm] = useState({ title: '', message: '', severity: 'medium' })
  const [activeTpl, setActiveTpl] = useState(null)
  const [loc, setLoc] = useState({ latitude: null, longitude: null, location_name: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => {
    setActiveTpl(null)
    setForm((f) => ({ ...f, [k]: e.target.value }))
  }

  const applyTemplate = (tpl) => {
    setActiveTpl(tpl.id)
    setError('')
    setForm({ title: tpl.title, message: tpl.message, severity: tpl.severity })
  }

  const save = async () => {
    if (!form.title.trim() || !form.message.trim()) return setError(t('Title and message are required.'))
    setBusy(true)
    setError('')
    try {
      await createAlert({
        ...form,
        title: form.title.trim(),
        message: form.message.trim(),
        location_name: loc.location_name?.trim() || null,
        latitude: loc.latitude,
        longitude: loc.longitude,
        neighborhood_id: profile.neighborhood_id,
      })
      toast(t('Alert sent to your neighborhood'))
      onSaved()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('Raise an emergency alert')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button type="button" className="btn btn-danger" onClick={save} disabled={busy}>
            <Siren size={16} /> {busy ? t('Sending…') : t('Send alert')}
          </button>
        </>
      }
    >
      <ErrorText error={error} />
      <p className="small muted mb-16">
        {t('Alerts notify everyone in your neighborhood. Use them for real safety issues — fire, gas leak, flooding, missing person. For life-threatening emergencies call')} <b>999</b> {t('first.')}
      </p>

      <Field label={t('Quick templates')}>
        <div className="chips">
          {ALERT_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              className={`chip ${activeTpl === tpl.id ? 'active' : ''}`}
              onClick={() => applyTemplate(tpl)}
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </Field>

      <Field label={t('Severity')}>
        <div className="al2-sev-grid">
          {SEVERITIES.map((s) => (
            <button
              key={s}
              type="button"
              className={`al2-sev-opt ${s} ${form.severity === s ? 'is-selected' : ''}`}
              onClick={() => setForm((f) => ({ ...f, severity: s }))}
            >
              <span className={`pill ${SEVERITY_PILL[s] || 'dark'}`}>{labelize(s)}</span>
              <span className="small muted">{SEVERITY_GUIDE[s]}</span>
            </button>
          ))}
        </div>
      </Field>

      <Field label={`${t('Title')} (${form.title.length}/200)`}>
        <input className="input" value={form.title} onChange={set('title')} maxLength={200} placeholder={t('e.g. Gas leak on Road 3')} />
      </Field>
      <Field label={`${t('What\'s happening?')} (${form.message.length}/3000)`}>
        <textarea className="textarea" value={form.message} onChange={set('message')} maxLength={3000} />
      </Field>
      <LocationField value={loc} onChange={setLoc} nameLabel={t('Location')} />
    </Modal>
  )
}

function Notifications() {
  const navigate = useNavigate()
  const { refreshCounts } = useOutletContext() || {}
  const toast = useToast()
  const [items, setItems] = useState(null)
  const [filter, setFilter] = useState('all') // 'all' | 'unread' | 'emergency' | 'community' | 'messages'
  const [search, setSearch] = useState('')

  const load = useCallback(() => {
    getNotifications().then(setItems).catch(() => setItems([]))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const open = async (n) => {
    if (!n.is_read) {
      setItems((cur) => (cur || []).map((x) => (x.id === n.id ? { ...x, is_read: true } : x)))
      await markNotificationRead(n.id).catch(() => {})
      refreshCounts?.()
    }
    if (n.link) navigate(n.link)
  }

  const readAll = async () => {
    await markAllNotificationsRead().catch(() => {})
    setItems((cur) => (cur || []).map((n) => ({ ...n, is_read: true })))
    refreshCounts?.()
    toast(t('All notifications marked as read'))
  }

  const counts = useMemo(() => {
    const list = items || []
    return {
      all: list.length,
      unread: list.filter((n) => !n.is_read).length,
      emergency: list.filter((n) => getNotifCategory(n) === 'emergency').length,
      community: list.filter((n) => getNotifCategory(n) === 'community').length,
      messages: list.filter((n) => getNotifCategory(n) === 'messages').length,
    }
  }, [items])

  const filtered = useMemo(() => {
    if (items === null) return null
    const q = search.trim().toLowerCase()
    return items.filter((n) => {
      if (filter === 'unread' && n.is_read) return false
      if (filter !== 'all' && filter !== 'unread' && getNotifCategory(n) !== filter) return false
      if (!q) return true
      return `${n.message || ''} ${n.actor?.full_name || ''}`.toLowerCase().includes(q)
    })
  }, [items, filter, search])

  const groups = useMemo(() => (filtered ? groupNotificationsByDay(filtered) : []), [filtered])

  if (items === null) return <AlertsSkeleton />

  return (
    <div className="card">
      <div className="al2-notes-head">
        <div className="flex between items-center gap-12 wrap">
          <span className="bold">
            {counts.unread} {t('unread')}
          </span>
          <div className="al2-toolbar-right">
            <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
              <RefreshCw size={14} /> {t('Refresh')}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={readAll} disabled={counts.unread === 0}>
              <CheckCheck size={16} /> {t('Mark all as read')}
            </button>
          </div>
        </div>

        <div className="al2-filter-row">
          <div className="chips">
            {[
              ['all', 'All'],
              ['unread', 'Unread'],
              ['emergency', 'Emergency'],
              ['community', 'Community'],
              ['messages', 'Messages'],
            ].map(([k, label]) => (
              <button key={k} type="button" className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>
                {t(label)} ({counts[k] ?? 0})
              </button>
            ))}
          </div>
          <div className="al2-search" style={{ maxWidth: 260 }}>
            <Search size={14} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Search notifications…')}
              aria-label={t('Search')}
            />
          </div>
        </div>
      </div>

      {filtered.length === 0 ? (
        <Empty
          icon={Bell}
          title={filter === 'unread' ? t('All caught up') : t('No notifications yet')}
          text={filter === 'unread' ? t('No unread notifications.') : t('Likes, comments and alerts will show up here.')}
        />
      ) : (
        <div>
          {groups.map((g) => (
            <div key={g.key}>
              <div className="al2-group-head small muted">{t(g.label)}</div>
              <div className="mini-list" style={{ padding: '4px 8px 8px' }}>
                {g.items.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className="mini-item"
                    style={{
                      border: 0,
                      background: n.is_read ? 'transparent' : 'var(--green-50)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      width: '100%',
                    }}
                    onClick={() => open(n)}
                  >
                    <div style={{ position: 'relative' }}>
                      <Avatar src={n.actor?.avatar_url} name={n.actor?.full_name || 'Neighborly'} size={46} />
                      <span style={{ position: 'absolute', right: -4, bottom: -4, fontSize: 16 }}>
                        {NOTIF_ICON[n.type] || '🔔'}
                      </span>
                    </div>
                    <div style={{ flex: 1 }}>
                      <div className="t" style={{ fontWeight: n.is_read ? 500 : 700 }}>{n.message}</div>
                      <div className="s" style={{ color: n.is_read ? undefined : 'var(--green-700)' }}>
                        {timeAgo(n.created_at)}
                      </div>
                    </div>
                    {!n.is_read && <span className="map-legend-dot" style={{ background: 'var(--green-700)' }} />}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
