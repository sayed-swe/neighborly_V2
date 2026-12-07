import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { createEvent, deleteEvent, getEvent, getEvents, setRsvp, updateEvent, uploadImage } from '../lib/api'
import { formatDateTime, toLocalInput } from '../lib/format'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../context/ToastContext'
import { Avatar, Empty, ErrorText, Field, Modal, Spinner, StatusPill } from '../components/ui'
import { ImagePicker, LocationField } from '../components/FormBits'
import CommentSection from '../components/CommentSection'
import { t } from '../lib/i18n'

const THREE_HOURS_MS = 3 * 3600 * 1000
const DAY_MS = 24 * 3600 * 1000

/* ------------------------------ pure helpers ------------------------------ */
function dayKeyOf(dateInput) {
  const d = new Date(dateInput)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function getEventTiming(ev, nowMs = Date.now()) {
  const startMs = new Date(ev.starts_at).getTime()
  const endMs = ev.ends_at ? new Date(ev.ends_at).getTime() : startMs + THREE_HOURS_MS
  const isCancelled = ev.status === 'cancelled'
  const isOver = isCancelled || endMs < nowMs
  const isLive = !isCancelled && startMs <= nowMs && nowMs <= endMs
  const diffMs = startMs - nowMs
  const isStartingSoon = !isOver && !isLive && diffMs > 0 && diffMs <= DAY_MS

  const todayKey = dayKeyOf(nowMs)
  const tomorrowKey = dayKeyOf(nowMs + DAY_MS)
  const evKey = dayKeyOf(startMs)
  const isToday = evKey === todayKey
  const isTomorrow = evKey === tomorrowKey
  const isThisWeek = !isOver && diffMs >= -THREE_HOURS_MS && diffMs <= 7 * DAY_MS

  let countdown = ''
  if (isCancelled) countdown = t('Cancelled')
  else if (isLive) countdown = t('Happening now')
  else if (isOver) countdown = t('Ended')
  else {
    const mins = Math.max(1, Math.round(diffMs / 60000))
    if (mins < 60) countdown = t('Starts in {n}m', { n: mins })
    else if (mins < 24 * 60) countdown = t('Starts in {n}h', { n: Math.round(mins / 60) })
    else {
      const days = Math.round(mins / (60 * 24))
      countdown = days === 1 ? t('Tomorrow') : t('In {n} days', { n: days })
    }
  }

  let badgeLabel = ''
  let badgeTone = ''
  if (isCancelled) {
    badgeLabel = t('Cancelled')
    badgeTone = 'ev2-pill-cancel'
  } else if (isLive) {
    badgeLabel = t('Live now')
    badgeTone = 'ev2-pill-live'
  } else if (isOver) {
    badgeLabel = t('Ended')
    badgeTone = 'ev2-pill-ended'
  } else if (isToday) {
    badgeLabel = t('Today')
    badgeTone = 'ev2-pill-today'
  } else if (isTomorrow) {
    badgeLabel = t('Tomorrow')
    badgeTone = 'ev2-pill-soon'
  } else if (isStartingSoon) {
    badgeLabel = t('Soon')
    badgeTone = 'ev2-pill-soon'
  }

  return { startMs, endMs, isCancelled, isOver, isLive, isToday, isTomorrow, isThisWeek, countdown, badgeLabel, badgeTone }
}

function formatDuration(startsAt, endsAt) {
  if (!endsAt) return ''
  const diffMin = Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60000)
  if (diffMin <= 0) return ''
  const h = Math.floor(diffMin / 60)
  const m = diffMin % 60
  if (h && m) return `${h}h ${m}m`
  if (h) return `${h}h`
  return `${m}m`
}

function getParticipantStats(ev, myUserId) {
  const parts = ev.event_participants || []
  const going = parts.filter((p) => p.rsvp === 'going').length
  const interested = parts.filter((p) => p.rsvp === 'interested').length
  const myRsvp = parts.find((p) => p.user_id === myUserId)?.rsvp || null
  const cap = ev.max_participants || null
  if (!cap) return { going, interested, myRsvp, hasCap: false, capacity: null, pct: 0, remaining: null, isFull: false, isAlmostFull: false }
  const remaining = Math.max(0, cap - going)
  const pct = Math.min(100, Math.round((going / cap) * 100))
  const isFull = going >= cap && myRsvp !== 'going'
  const isAlmostFull = !isFull && remaining > 0 && (remaining <= 3 || pct >= 80)
  return { going, interested, myRsvp, hasCap: true, capacity: cap, pct, remaining, isFull, isAlmostFull }
}

function toIcsUtc(dateInput) {
  return new Date(dateInput).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function escapeIcsText(val = '') {
  return String(val).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
}

function downloadEventIcs(ev) {
  if (!ev?.starts_at) return
  const start = new Date(ev.starts_at)
  const end = ev.ends_at ? new Date(ev.ends_at) : new Date(start.getTime() + THREE_HOURS_MS)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Neighborly//Community Events//EN',
    'BEGIN:VEVENT',
    `UID:event-${ev.id}@neighborly`,
    `DTSTAMP:${toIcsUtc(new Date())}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(ev.title || 'Community Event')}`,
    `LOCATION:${escapeIcsText(ev.location || ev.neighborhood?.name || '')}`,
    `DESCRIPTION:${escapeIcsText(ev.description || '')}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${(ev.title || 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function mapsUrlFor(ev) {
  if (ev.latitude != null && ev.longitude != null) {
    return `https://www.google.com/maps/search/?api=1&query=${ev.latitude},${ev.longitude}`
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.location || '')}`
}

/* ------------------------------ subcomponents ------------------------------ */
function EventsSummaryHero({ events, when, myUserId, onOpenDetail, onPickFilter }) {
  const summary = useMemo(() => {
    const list = events || []
    const now = Date.now()
    let thisWeek = 0
    let rsvpd = 0
    let hosting = 0
    let spotlight = null

    for (const ev of list) {
      const timing = getEventTiming(ev, now)
      const pStats = getParticipantStats(ev, myUserId)
      if (timing.isThisWeek) thisWeek += 1
      if (pStats.myRsvp) rsvpd += 1
      if (ev.created_by === myUserId) hosting += 1
      if (!timing.isOver && !spotlight) spotlight = ev
      if (!timing.isOver && pStats.myRsvp === 'going' && (!spotlight || getParticipantStats(spotlight, myUserId).myRsvp !== 'going')) {
        spotlight = ev
      }
    }
    return { total: list.length, thisWeek, rsvpd, hosting, spotlight }
  }, [events, myUserId])

  if (!events || events.length === 0) return null
  const spot = summary.spotlight
  const spotTiming = spot ? getEventTiming(spot) : null
  const spotMine = spot ? getParticipantStats(spot, myUserId).myRsvp === 'going' : false

  return (
    <div className="ev2-hero">
      <div className="ev2-stats">
        <button type="button" className="card ev2-stat" onClick={() => onPickFilter('all')}>
          <span className="small muted">{when === 'upcoming' ? t('Upcoming nearby') : t('Past events')}</span>
          <strong>{summary.total}</strong>
        </button>
        {when === 'upcoming' && (
          <button type="button" className="card ev2-stat" onClick={() => onPickFilter('week')}>
            <span className="small muted">{t('This week')}</span>
            <strong>{summary.thisWeek}</strong>
          </button>
        )}
        <button type="button" className="card ev2-stat" onClick={() => onPickFilter('rsvp')}>
          <span className="small muted">{t('Your RSVPs')}</span>
          <strong>{summary.rsvpd}</strong>
        </button>
        <button type="button" className="card ev2-stat" onClick={() => onPickFilter('mine')}>
          <span className="small muted">{t('Hosting')}</span>
          <strong>{summary.hosting}</strong>
        </button>
      </div>

      {spot && when === 'upcoming' && (
        <div className="card ev2-spotlight">
          <div className="ev2-spot-top">
            <span className="ev2-spot-kicker">
              <Sparkles size={14} /> {spotMine ? t('Your next event') : t('Happening soon nearby')}
            </span>
            <span className="pill green">{spotTiming.countdown}</span>
          </div>
          <div className="ev2-spot-main">
            <div>
              <h3>{spot.title}</h3>
              <div className="meta-row">
                <span><Clock size={13} /> {formatDateTime(spot.starts_at)}</span>
                <span><MapPin size={13} /> {spot.location}</span>
              </div>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenDetail(spot.id)}>
              {t('View details')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function EventsDateStrip({ events, selectedDay, onSelectDay }) {
  const stripRef = useRef(null)
  const days = useMemo(() => {
    const map = new Map()
    for (const ev of events || []) {
      const key = dayKeyOf(ev.starts_at)
      if (!key) continue
      const cur = map.get(key)
      if (cur) cur.count += 1
      else map.set(key, { key, date: new Date(ev.starts_at), count: 1 })
    }
    return [...map.values()].sort((a, b) => a.date - b.date)
  }, [events])

  if (days.length < 2) return null
  const scrollStrip = (dx) => stripRef.current?.scrollBy({ left: dx, behavior: 'smooth' })

  return (
    <div className="card ev2-cal-wrap" aria-label={t('Filter by date')}>
      <button type="button" className="icon-btn" aria-label={t('Scroll left')} onClick={() => scrollStrip(-220)}>
        <ChevronLeft size={18} />
      </button>
      <div className="ev2-cal-strip" ref={stripRef} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={!selectedDay}
          className={`ev2-cal-pill ${!selectedDay ? 'active' : ''}`}
          onClick={() => onSelectDay('')}
        >
          <span>{t('All')}</span>
          <strong>{events.length}</strong>
        </button>
        {days.map((d) => {
          const active = selectedDay === d.key
          return (
            <button
              key={d.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ev2-cal-pill ${active ? 'active' : ''}`}
              onClick={() => onSelectDay(active ? '' : d.key)}
            >
              <span>{d.date.toLocaleDateString(undefined, { weekday: 'short' })}</span>
              <strong>{d.date.getDate()}</strong>
              <small>{d.date.toLocaleDateString(undefined, { month: 'short' })} · {d.count}</small>
            </button>
          )
        })}
      </div>
      <button type="button" className="icon-btn" aria-label={t('Scroll right')} onClick={() => scrollStrip(220)}>
        <ChevronRight size={18} />
      </button>
    </div>
  )
}

function CapacityMeter({ stats }) {
  if (!stats.hasCap) return null
  const cls = stats.remaining === 0 ? 'is-full' : stats.isAlmostFull ? 'is-warn' : ''
  return (
    <div className={`ev2-cap ${cls}`}>
      <div className="ev2-cap-head">
        <span><b>{stats.going}</b> / {stats.capacity} {t('spots filled')}</span>
        <span className="ev2-cap-left">
          {stats.remaining === 0 ? t('Full') : stats.isAlmostFull ? t('Only {n} left!', { n: stats.remaining }) : t('{n} spots left', { n: stats.remaining })}
        </span>
      </div>
      <div className="ev2-cap-track" role="progressbar" aria-valuenow={stats.going} aria-valuemin={0} aria-valuemax={stats.capacity}>
        <span style={{ width: `${stats.pct}%` }} />
      </div>
    </div>
  )
}

function EventCard({ ev, myUserId, view, busy, onOpen, onRsvp, onCalendar, onCopyLink }) {
  const d = new Date(ev.starts_at)
  const timing = getEventTiming(ev)
  const pStats = getParticipantStats(ev, myUserId)
  const duration = formatDuration(ev.starts_at, ev.ends_at)

  return (
    <article className={`card ev2-card is-${view} ${timing.isOver ? 'is-over' : ''}`}>
      {view === 'grid' && ev.image_url && (
        <div className="ev2-card-cover" onClick={() => onOpen(ev.id)}>
          <img src={ev.image_url} alt={ev.title} loading="lazy" />
          {timing.badgeLabel && <span className={`ev2-pill ${timing.badgeTone}`}>{timing.badgeLabel}</span>}
        </div>
      )}

      <div className="ev2-card-top">
        <div className="date-badge" aria-hidden="true">
          <div className="m">{d.toLocaleString(undefined, { month: 'short' })}</div>
          <div className="d">{d.getDate()}</div>
        </div>

        <div className="ev2-card-main">
          <div className="ev2-card-pills">
            {timing.badgeLabel && (
              <span className={`ev2-pill ${timing.badgeTone}`}>
                {timing.isLive && <i className="ev2-live-dot" aria-hidden="true" />}
                {timing.badgeLabel}
              </span>
            )}
            {ev.status !== 'upcoming' && <StatusPill value={ev.status} />}
            <span className="small muted">{timing.countdown}</span>
            {pStats.myRsvp && (
              <span className={`pill ${pStats.myRsvp === 'going' ? 'green' : 'blue'}`}>
                {pStats.myRsvp === 'going' ? t('Going') : t('Interested')}
              </span>
            )}
          </div>

          <h4 className="ev2-card-title" onClick={() => onOpen(ev.id)}>
            {ev.title}
          </h4>

          <div className="meta-row">
            <span>
              <Clock size={13} /> {formatDateTime(ev.starts_at)}
              {duration ? ` (${duration})` : ''}
            </span>
            <span><MapPin size={13} /> {ev.location}</span>
            {ev.neighborhood && <span>🏘️ {ev.neighborhood.name}</span>}
          </div>
        </div>

        {view !== 'grid' && ev.image_url && view !== 'compact' && (
          <img src={ev.image_url} alt="" className="thumb-sq ev2-card-thumb" onClick={() => onOpen(ev.id)} />
        )}

        {!timing.isOver && (
          <div className="ev2-rsvp-col">
            <button
              type="button"
              className={`btn btn-sm ${pStats.myRsvp === 'going' ? 'btn-primary' : 'btn-secondary'}`}
              disabled={busy || pStats.isFull}
              onClick={() => onRsvp(ev, 'going')}
            >
              <Check size={15} /> {pStats.isFull ? t('Full') : t('Going')}
            </button>
            <button
              type="button"
              className={`btn btn-sm ${pStats.myRsvp === 'interested' ? 'btn-primary' : 'btn-secondary'}`}
              disabled={busy}
              onClick={() => onRsvp(ev, 'interested')}
            >
              <Star size={15} /> {t('Interested')}
            </button>
          </div>
        )}
      </div>

      {view !== 'compact' && ev.description && (
        <p className="muted small clamp-2 ev2-card-desc" onClick={() => onOpen(ev.id)}>
          {ev.description}
        </p>
      )}

      {view !== 'compact' && <CapacityMeter stats={pStats} />}

      <div className="ev2-card-foot">
        <button type="button" className="ev2-foot-link" onClick={() => onOpen(ev.id)}>
          <Users size={14} />
          <span>{pStats.going} {t('going')} · {pStats.interested} {t('interested')}</span>
        </button>

        <div className="ev2-foot-actions">
          <button type="button" className="btn btn-ghost btn-sm" title={t('Add to calendar')} onClick={() => onCalendar(ev)}>
            <CalendarPlus size={15} /> <span className="hide-sm">{t('Calendar')}</span>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" title={t('Copy link')} onClick={() => onCopyLink(ev)}>
            <Copy size={15} />
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpen(ev.id)}>
            {t('Details')}
          </button>
        </div>
      </div>
    </article>
  )
}

/* ------------------------------ main page ------------------------------ */
export default function Events() {
  const { profile } = useAuth()
  const toast = useToast()
  const [params, setParams] = useSearchParams()

  const [when, setWhen] = useState('upcoming')
  const [events, setEvents] = useState(null)
  const [query, setQuery] = useState('')
  const [quickFilter, setQuickFilter] = useState('all') // all | today | week | open | rsvp | mine
  const [selectedDay, setSelectedDay] = useState('')
  const [sortBy, setSortBy] = useState('soonest') // soonest | popular
  const [view, setView] = useState('timeline') // timeline | grid | compact
  const [creating, setCreating] = useState(false)
  const [busyRsvpIds, setBusyRsvpIds] = useState(() => new Set())
  const openId = params.get('item')

  const load = useCallback(() => {
    getEvents({ when }).then(setEvents).catch(() => setEvents([]))
  }, [when])

  useEffect(() => {
    setEvents(null)
    setSelectedDay('')
    setQuickFilter('all')
    load()
  }, [load])

  const rsvp = async (ev, value) => {
    const prevParts = ev.event_participants || []
    const mineNow = prevParts.find((p) => p.user_id === profile.id)?.rsvp
    const next = mineNow === value ? null : value

    // Optimistic update
    const nextParts = next
      ? [...prevParts.filter((p) => p.user_id !== profile.id), { user_id: profile.id, rsvp: next }]
      : prevParts.filter((p) => p.user_id !== profile.id)
    setEvents((list) => (list ? list.map((x) => (x.id === ev.id ? { ...x, event_participants: nextParts } : x)) : list))
    setBusyRsvpIds((s) => new Set(s).add(ev.id))

    try {
      await setRsvp(ev.id, next)
      if (next === 'going') toast(t('You are marked as going!'))
      else if (next === 'interested') toast(t('Marked as interested'))
      else toast(t('RSVP removed'))
      load()
    } catch (e) {
      setEvents((list) => (list ? list.map((x) => (x.id === ev.id ? { ...x, event_participants: prevParts } : x)) : list))
      toast(e.message, 'error')
    } finally {
      setBusyRsvpIds((s) => {
        const s2 = new Set(s)
        s2.delete(ev.id)
        return s2
      })
    }
  }

  const handleCalendar = (ev) => {
    downloadEventIcs(ev)
    toast(t('Calendar invite (.ics) downloaded'))
  }

  const handleCopyLink = async (ev) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/events?item=${ev.id}`)
      toast(t('Event link copied'))
    } catch {
      toast(t('Could not copy link'), 'error')
    }
  }

  const filterCounts = useMemo(() => {
    const list = events || []
    const now = Date.now()
    const counts = { all: list.length, today: 0, week: 0, open: 0, rsvp: 0, mine: 0 }
    for (const ev of list) {
      const timing = getEventTiming(ev, now)
      const pStats = getParticipantStats(ev, profile.id)
      if (timing.isToday) counts.today += 1
      if (timing.isThisWeek) counts.week += 1
      if (!timing.isOver && !pStats.isFull) counts.open += 1
      if (pStats.myRsvp) counts.rsvp += 1
      if (ev.created_by === profile.id) counts.mine += 1
    }
    return counts
  }, [events, profile.id])

  const filtered = useMemo(() => {
    const list = events || []
    const q = query.trim().toLowerCase()
    const now = Date.now()

    const matching = list.filter((ev) => {
      const timing = getEventTiming(ev, now)
      const pStats = getParticipantStats(ev, profile.id)
      if (selectedDay && dayKeyOf(ev.starts_at) !== selectedDay) return false
      if (quickFilter === 'today' && !timing.isToday) return false
      if (quickFilter === 'week' && !timing.isThisWeek) return false
      if (quickFilter === 'open' && (timing.isOver || pStats.isFull)) return false
      if (quickFilter === 'rsvp' && !pStats.myRsvp) return false
      if (quickFilter === 'mine' && ev.created_by !== profile.id) return false

      if (q) {
        const hay = `${ev.title || ''} ${ev.description || ''} ${ev.location || ''} ${ev.neighborhood?.name || ''} ${ev.creator?.full_name || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    const sorted = [...matching]
    if (sortBy === 'popular') {
      sorted.sort((a, b) => {
        const pa = getParticipantStats(a, profile.id)
        const pb = getParticipantStats(b, profile.id)
        return (pb.going * 2 + pb.interested) - (pa.going * 2 + pa.interested)
      })
    } else {
      sorted.sort((a, b) => (when === 'upcoming' ? 1 : -1) * (new Date(a.starts_at) - new Date(b.starts_at)))
    }
    return sorted
  }, [events, profile.id, query, quickFilter, selectedDay, sortBy, when])

  const groupedByDay = useMemo(() => {
    const map = new Map()
    for (const ev of filtered) {
      const label = new Date(ev.starts_at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
      map.set(label, [...(map.get(label) || []), ev])
    }
    return [...map.entries()]
  }, [filtered])

  const hasFilters = Boolean(query.trim() || selectedDay || quickFilter !== 'all')
  const resetFilters = () => {
    setQuery('')
    setSelectedDay('')
    setQuickFilter('all')
  }

  return (
    <div className="page ev2-page">
      <div className="page-head">
        <div>
          <h2>{t('Events')}</h2>
          <p>{t('Clean-ups, meetups, prayers, games — what\'s on around you.')}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={18} /> {t('Create event')}
        </button>
      </div>

      <EventsSummaryHero
        events={events}
        when={when}
        myUserId={profile.id}
        onOpenDetail={(id) => setParams({ item: id })}
        onPickFilter={(f) => {
          setQuickFilter(f)
          setSelectedDay('')
        }}
      />

      <div className="card ev2-controls">
        <div className="tabs" style={{ marginBottom: 0 }}>
          <button type="button" className={`tab ${when === 'upcoming' ? 'active' : ''}`} onClick={() => setWhen('upcoming')}>
            {t('Upcoming')}
          </button>
          <button type="button" className={`tab ${when === 'past' ? 'active' : ''}`} onClick={() => setWhen('past')}>
            {t('Past')}
          </button>
        </div>

        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div className="search" style={{ flex: 1, minWidth: 220 }}>
            <Search size={17} color="var(--muted)" />
            <input
              placeholder={t('Search events, places or hosts…')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="icon-btn" aria-label={t('Clear')} onClick={() => setQuery('')}>
                <X size={15} />
              </button>
            )}
          </div>

          <select className="select" style={{ width: 'auto', minWidth: 155 }} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="soonest">{when === 'upcoming' ? t('Soonest first') : t('Most recent')}</option>
            <option value="popular">{t('Most popular')}</option>
          </select>

          <div className="ev2-view-switch">
            {[
              ['timeline', List, t('Timeline')],
              ['grid', LayoutGrid, t('Grid')],
              ['compact', CalendarDays, t('Compact')],
            ].map(([k, Icon, lbl]) => (
              <button
                key={k}
                type="button"
                className={`btn btn-sm ${view === k ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setView(k)}
                title={lbl}
                aria-label={lbl}
              >
                <Icon size={15} />
              </button>
            ))}
          </div>
        </div>

        <div className="chips">
          {[
            ['all', t('All'), filterCounts.all],
            ...(when === 'upcoming'
              ? [
                  ['today', t('Today'), filterCounts.today],
                  ['week', t('This week'), filterCounts.week],
                  ['open', t('Spots open'), filterCounts.open],
                ]
              : []),
            ['rsvp', t('My RSVPs'), filterCounts.rsvp],
            ['mine', t('Hosting'), filterCounts.mine],
          ].map(([k, lbl, count]) => (
            <button key={k} type="button" className={`chip ${quickFilter === k ? 'active' : ''}`} onClick={() => setQuickFilter(k)}>
              {lbl} ({count})
            </button>
          ))}
          {hasFilters && (
            <button type="button" className="link small" style={{ marginLeft: 'auto' }} onClick={resetFilters}>
              {t('Reset filters')}
            </button>
          )}
        </div>
      </div>

      {events && events.length > 0 && <EventsDateStrip events={events} selectedDay={selectedDay} onSelectDay={setSelectedDay} />}

      {events === null ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <Empty
            icon={CalendarDays}
            title={hasFilters ? t('No events match your filters') : when === 'upcoming' ? t('No upcoming events') : t('No past events')}
            text={hasFilters ? t('Try clearing your search or choosing another day.') : t('Organise something for your neighbors.')}
            action={
              <div className="flex gap-8 justify-center wrap">
                {hasFilters && (
                  <button type="button" className="btn btn-secondary" onClick={resetFilters}>
                    {t('Reset filters')}
                  </button>
                )}
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                  <Plus size={16} /> {t('Create event')}
                </button>
              </div>
            }
          />
        </div>
      ) : view === 'grid' ? (
        <div className="ev2-grid">
          {filtered.map((ev) => (
            <EventCard
              key={ev.id}
              ev={ev}
              myUserId={profile.id}
              view="grid"
              busy={busyRsvpIds.has(ev.id)}
              onOpen={(id) => setParams({ item: id })}
              onRsvp={rsvp}
              onCalendar={handleCalendar}
              onCopyLink={handleCopyLink}
            />
          ))}
        </div>
      ) : (
        <div className="ev2-timeline">
          {groupedByDay.map(([day, list]) => (
            <section key={day} className="ev2-day">
              <div className="ev2-day-head">
                <h3>{day}</h3>
                <span className="small muted">{list.length} {list.length === 1 ? t('event') : t('events')}</span>
              </div>
              <div className="list">
                {list.map((ev) => (
                  <EventCard
                    key={ev.id}
                    ev={ev}
                    myUserId={profile.id}
                    view={view}
                    busy={busyRsvpIds.has(ev.id)}
                    onOpen={(id) => setParams({ item: id })}
                    onRsvp={rsvp}
                    onCalendar={handleCalendar}
                    onCopyLink={handleCopyLink}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {creating && (
        <EventForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false)
            load()
          }}
        />
      )}
      {openId && (
        <EventDetail
          id={Number(openId)}
          onClose={() => setParams({})}
          onChanged={load}
          onCalendar={handleCalendar}
          onCopyLink={handleCopyLink}
        />
      )}
    </div>
  )
}

function EventDetail({ id, onClose, onChanged, onCalendar, onCopyLink }) {
  const { profile, isAdmin } = useAuth()
  const toast = useToast()
  const [ev, setEv] = useState(undefined)
  const [editing, setEditing] = useState(false)
  const [attFilter, setAttFilter] = useState('all')
  const [attSearch, setAttSearch] = useState('')

  const load = useCallback(() => {
    getEvent(id).then(setEv).catch(() => setEv(null))
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (editing) {
    return (
      <EventForm
        event={ev}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false)
          load()
          onChanged()
        }}
      />
    )
  }

  const mine = ev && ev.created_by === profile.id
  const pStats = ev ? getParticipantStats(ev, profile.id) : null
  const timing = ev ? getEventTiming(ev) : null
  const duration = ev ? formatDuration(ev.starts_at, ev.ends_at) : ''

  const rsvp = async (value) => {
    try {
      await setRsvp(id, pStats.myRsvp === value ? null : value)
      load()
      onChanged()
    } catch (e) {
      toast(e.message, 'error')
    }
  }
  const cancel = async () => {
    if (!confirm(t('Cancel this event? Attendees will still see it as cancelled.'))) return
    try {
      await updateEvent(id, { status: 'cancelled' })
      toast(t('Event cancelled'))
      load()
      onChanged()
    } catch (e) {
      toast(e.message, 'error')
    }
  }
  const remove = async () => {
    if (!confirm(t('Delete this event?'))) return
    try {
      await deleteEvent(id)
      toast(t('Event deleted'))
      onChanged()
      onClose()
    } catch (e) {
      toast(e.message, 'error')
    }
  }

  const filteredAttendees = (ev?.event_participants || []).filter((p) => {
    if (attFilter !== 'all' && p.rsvp !== attFilter) return false
    if (attSearch.trim() && !(p.user?.full_name || '').toLowerCase().includes(attSearch.trim().toLowerCase())) return false
    return true
  })

  return (
    <Modal title={t('Event')} onClose={onClose} wide>
      {ev === undefined ? (
        <Spinner />
      ) : ev === null ? (
        <Empty icon={CalendarDays} title={t('Event not found')} />
      ) : (
        <div className="ev2-detail">
          {ev.image_url && <img src={ev.image_url} alt={ev.title} className="ev2-detail-img" />}

          <div className="ev2-card-pills">
            {timing.badgeLabel && <span className={`ev2-pill ${timing.badgeTone}`}>{timing.badgeLabel}</span>}
            <StatusPill value={ev.status} />
            <span className="pill">{timing.countdown}</span>
          </div>

          <h3 className="ev2-detail-title">{ev.title}</h3>

          <div className="ev2-detail-box">
            <div className="ev2-detail-row">
              <Clock size={17} />
              <div>
                <b>{formatDateTime(ev.starts_at)}{ev.ends_at ? ` – ${formatDateTime(ev.ends_at)}` : ''}</b>
                {duration && <span className="small muted"> · {t('Duration')}: {duration}</span>}
              </div>
            </div>
            <div className="ev2-detail-row">
              <MapPin size={17} />
              <div className="flex gap-8 items-center wrap">
                <b>{ev.location}</b>
                {ev.neighborhood && <span className="small muted">· 🏘️ {ev.neighborhood.name}</span>}
                <a href={mapsUrlFor(ev)} target="_blank" rel="noopener noreferrer" className="link small">
                  {t('Open in Maps')} <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-1px' }} />
                </a>
              </div>
            </div>
          </div>

          <CapacityMeter stats={pStats} />

          <div className="flex gap-8 wrap">
            {!timing.isOver && (
              <>
                <button
                  type="button"
                  className={`btn ${pStats.myRsvp === 'going' ? 'btn-primary' : 'btn-secondary'}`}
                  disabled={pStats.isFull}
                  onClick={() => rsvp('going')}
                >
                  <Check size={17} /> {pStats.isFull ? t('Full') : t('Going')}
                </button>
                <button
                  type="button"
                  className={`btn ${pStats.myRsvp === 'interested' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => rsvp('interested')}
                >
                  <Star size={17} /> {t('Interested')}
                </button>
              </>
            )}
            <button type="button" className="btn btn-outline" onClick={() => onCalendar(ev)}>
              <CalendarPlus size={16} /> {t('Add to calendar')}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => onCopyLink(ev)}>
              <Copy size={16} /> {t('Copy link')}
            </button>
            {mine && <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}>{t('Edit')}</button>}
            {mine && ev.status === 'upcoming' && <button type="button" className="btn btn-outline" onClick={cancel}>{t('Cancel event')}</button>}
            {(mine || isAdmin) && (
              <button type="button" className="btn btn-ghost" style={{ color: 'var(--red)' }} onClick={remove}>
                <Trash2 size={16} /> {t('Delete')}
              </button>
            )}
          </div>

          <p style={{ whiteSpace: 'pre-wrap' }}>{ev.description}</p>

          <div className="ev2-host-card">
            <span className="bold small muted">{t('Hosted by')}</span>
            <Link to={`/profile/${ev.creator?.username}`} className="flex items-center gap-8" onClick={onClose}>
              <Avatar src={ev.creator?.avatar_url} name={ev.creator?.full_name} size={32} />
              <b>{ev.creator?.full_name}</b>
            </Link>
          </div>

          {ev.event_participants?.length > 0 && (
            <div className="ev2-att-box">
              <div className="flex between items-center gap-8 wrap mb-8">
                <div className="bold">
                  {pStats.going} {t('going')} · {pStats.interested} {t('interested')}
                  {ev.max_participants ? ` (max ${ev.max_participants})` : ''}
                </div>
                <div className="chips">
                  {[
                    ['all', t('All')],
                    ['going', t('Going')],
                    ['interested', t('Interested')],
                  ].map(([k, lbl]) => (
                    <button key={k} type="button" className={`chip ${attFilter === k ? 'active' : ''}`} onClick={() => setAttFilter(k)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              {ev.event_participants.length > 5 && (
                <div className="search mb-8">
                  <Search size={15} color="var(--muted)" />
                  <input placeholder={t('Find an attendee…')} value={attSearch} onChange={(e) => setAttSearch(e.target.value)} />
                </div>
              )}
              <div className="ev2-att-list">
                {filteredAttendees.map((p) => (
                  <div key={p.user_id} className="ev2-att-chip" title={`${p.user?.full_name} · ${p.rsvp}`}>
                    <Avatar src={p.user?.avatar_url} name={p.user?.full_name} size={28} />
                    <span className="small">{p.user?.full_name}</span>
                    <span className={`pill ${p.rsvp === 'going' ? 'green' : 'blue'}`}>{p.rsvp === 'going' ? t('Going') : t('Interested')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="divider" />
          <div className="bold">{t('Discussion')}</div>
          <CommentSection target={{ event_id: ev.id }} placeholder={t('Ask the host or say you\'re coming…')} />
        </div>
      )}
    </Modal>
  )
}

function EventForm({ event, onClose, onSaved }) {
  const { profile } = useAuth()
  const toast = useToast()
  const [form, setForm] = useState({
    title: event?.title || '',
    description: event?.description || '',
    starts_at: toLocalInput(event?.starts_at || Date.now() + DAY_MS),
    ends_at: event?.ends_at ? toLocalInput(event.ends_at) : '',
    max_participants: event?.max_participants || '',
  })
  const [loc, setLoc] = useState({
    latitude: event?.latitude ?? null,
    longitude: event?.longitude ?? null,
    location_name: event?.location || '',
  })
  const [file, setFile] = useState(null)
  const [keep, setKeep] = useState(event?.image_url || null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const setQuickDuration = (hours) => {
    if (!form.starts_at) return
    const endMs = new Date(form.starts_at).getTime() + hours * 3600 * 1000
    if (!Number.isNaN(endMs)) setForm((f) => ({ ...f, ends_at: toLocalInput(endMs) }))
  }

  const save = async () => {
    if (!form.title.trim() || !form.description.trim() || !loc.location_name?.trim()) {
      return setError(t('Title, description and location are required.'))
    }
    if (form.ends_at && new Date(form.ends_at) <= new Date(form.starts_at)) {
      return setError(t('End time must be after start time.'))
    }
    setBusy(true)
    setError('')
    try {
      const image_url = file ? await uploadImage(file, 'event') : keep
      const values = {
        title: form.title.trim(),
        description: form.description.trim(),
        starts_at: new Date(form.starts_at).toISOString(),
        ends_at: form.ends_at ? new Date(form.ends_at).toISOString() : null,
        max_participants: form.max_participants ? Number(form.max_participants) : null,
        location: loc.location_name.trim(),
        latitude: loc.latitude,
        longitude: loc.longitude,
        image_url,
        neighborhood_id: event?.neighborhood_id ?? profile.neighborhood_id,
      }
      if (event) await updateEvent(event.id, values)
      else await createEvent(values)
      toast(event ? t('Event updated') : t('Event created'))
      onSaved()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={event ? t('Edit event') : t('Create event')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
            {busy ? t('Saving…') : t('Save')}
          </button>
        </>
      }
    >
      <ErrorText error={error} />
      <Field label={t('Cover photo')}>
        <ImagePicker file={file} existingUrl={keep} onChange={(f) => { setFile(f); if (!f) setKeep(null) }} />
      </Field>
      <Field label={t('Event name')} hint={`${form.title.length}/200`}>
        <input className="input" value={form.title} onChange={set('title')} maxLength={200} placeholder={t('e.g. Weekend park cleanup')} />
      </Field>
      <div className="row">
        <Field label={t('Starts')}>
          <input className="input" type="datetime-local" value={form.starts_at} onChange={set('starts_at')} />
        </Field>
        <Field label={t('Ends (optional)')}>
          <input className="input" type="datetime-local" min={form.starts_at} value={form.ends_at} onChange={set('ends_at')} />
        </Field>
      </div>
      <div className="flex gap-6 items-center wrap mb-12">
        <span className="small muted">{t('Quick duration')}:</span>
        {[1, 2, 3, 4].map((h) => (
          <button key={h} type="button" className="chip" onClick={() => setQuickDuration(h)}>+{h}h</button>
        ))}
        {form.ends_at && (
          <button type="button" className="link small" onClick={() => setForm((f) => ({ ...f, ends_at: '' }))}>{t('Clear')}</button>
        )}
      </div>
      <LocationField value={loc} onChange={setLoc} nameLabel={t('Location')} placeholder={t('e.g. Community hall')} />
      <Field label={t('Details')} hint={`${form.description.length}/5000`}>
        <textarea className="textarea" value={form.description} onChange={set('description')} maxLength={5000} placeholder={t('Share agenda, what to bring, or contact notes…')} />
      </Field>
      <Field label={t('Max participants (optional)')}>
        <input className="input" type="number" min="1" value={form.max_participants} onChange={set('max_participants')} placeholder={t('Leave empty for unlimited')} />
      </Field>
    </Modal>
  )
}
