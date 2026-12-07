'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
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
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { usePaged } from '@/lib/usePaged';
import { useAuth } from '@/lib/AuthProvider';
import { fmtWhen } from '@/lib/categories';
import { timeAgo } from '@/lib/format';
import { applyReaction, topReactions } from '@/lib/reactions';
import { bnDigits, useLang } from '@/lib/i18n';
import { Alert, Avatar, Button, Field, useToast } from '@/components/ui';
import Modal from '@/components/Modal';
import PageHeader from '@/components/PageHeader';
import ComposerModal from '@/components/feed/Composer';
import ImageGrid from '@/components/feed/ImageGrid';
import ReactionButton from '@/components/feed/ReactionButton';

const THREE_HOURS_MS = 3 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/* ------------------------------ pure helpers ------------------------------ */
function dayKeyOf(dateInput) {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getEventTiming(ev, nowMs = Date.now()) {
  const startMs = new Date(ev.startsAt).getTime();
  const endMs = ev.endsAt ? new Date(ev.endsAt).getTime() : startMs + THREE_HOURS_MS;
  const isOver = endMs < nowMs;
  const isLive = startMs <= nowMs && nowMs <= endMs;
  const diffMs = startMs - nowMs;
  const isStartingSoon = !isOver && !isLive && diffMs > 0 && diffMs <= DAY_MS;

  const todayKey = dayKeyOf(nowMs);
  const tomorrowKey = dayKeyOf(nowMs + DAY_MS);
  const evKey = dayKeyOf(startMs);
  const isToday = evKey === todayKey;
  const isTomorrow = evKey === tomorrowKey;
  const isThisWeek = !isOver && diffMs >= -THREE_HOURS_MS && diffMs <= 7 * DAY_MS;

  let countdown = '';
  if (isLive) {
    countdown = 'Happening now';
  } else if (isOver) {
    countdown = 'Ended';
  } else {
    const mins = Math.max(1, Math.round(diffMs / 60000));
    if (mins < 60) countdown = `Starts in ${mins}m`;
    else if (mins < 24 * 60) {
      const hrs = Math.round(mins / 60);
      countdown = `Starts in ${hrs}h`;
    } else {
      const days = Math.round(mins / (60 * 24));
      countdown = days === 1 ? 'Tomorrow' : `In ${days} days`;
    }
  }

  let badgeLabel = '';
  let badgeTone = '';
  if (isLive) {
    badgeLabel = 'Live now';
    badgeTone = 'ev-pill-live';
  } else if (isOver) {
    badgeLabel = 'Ended';
    badgeTone = 'ev-pill-ended';
  } else if (isToday) {
    badgeLabel = 'Today';
    badgeTone = 'ev-pill-today';
  } else if (isTomorrow) {
    badgeLabel = 'Tomorrow';
    badgeTone = 'ev-pill-soon';
  } else if (isStartingSoon) {
    badgeLabel = 'Soon';
    badgeTone = 'ev-pill-soon';
  }

  return {
    startMs,
    endMs,
    isOver,
    isLive,
    isStartingSoon,
    isToday,
    isTomorrow,
    isThisWeek,
    countdown,
    badgeLabel,
    badgeTone,
  };
}

function formatDuration(startsAt, endsAt) {
  if (!endsAt) return '';
  const diffMin = Math.round((new Date(endsAt).getTime() - new Date(startsAt).getTime()) / 60000);
  if (diffMin <= 0) return '';
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
}

function getCapacityInfo(ev, myRsvp) {
  const going = ev.going ?? 0;
  const interested = ev.interested ?? 0;
  const capacity = ev.capacity ?? null;
  if (!capacity) {
    return { hasCap: false, going, interested, capacity: null, pct: 0, remaining: null, isFull: false, isAlmostFull: false };
  }
  const remaining = Math.max(0, capacity - going);
  const pct = Math.min(100, Math.round((going / capacity) * 100));
  const isFull = going >= capacity && myRsvp !== 'going';
  const isAlmostFull = !isFull && remaining > 0 && (remaining <= 3 || pct >= 80);
  return { hasCap: true, going, interested, capacity, pct, remaining, isFull, isAlmostFull };
}

function toIcsUtc(dateInput) {
  return new Date(dateInput).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcsText(val = '') {
  return String(val).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function downloadEventIcs(post) {
  const ev = post.event;
  if (!ev?.startsAt) return;
  const start = new Date(ev.startsAt);
  const end = ev.endsAt ? new Date(ev.endsAt) : new Date(start.getTime() + THREE_HOURS_MS);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Neighborly//Community Events//EN',
    'BEGIN:VEVENT',
    `UID:${post.id}@neighborly`,
    `DTSTAMP:${toIcsUtc(new Date())}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(post.title || 'Community Event')}`,
    `LOCATION:${escapeIcsText(ev.place || post.areaName || '')}`,
    `DESCRIPTION:${escapeIcsText(post.text || `Hosted by ${post.author?.name || 'Neighbour'}`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(post.title || 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const mapsSearchUrl = (place) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;

/* ------------------------------ subcomponents ------------------------------ */
function EventsSkeleton() {
  return (
    <div className="ev-skel-list" aria-busy="true" aria-label="Loading events">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card ev-skel-card">
          <div className="sk ev-skel-chip" />
          <div className="ev-skel-body">
            <div className="sk" style={{ width: '55%', height: 20, borderRadius: 6 }} />
            <div className="sk" style={{ width: '80%', height: 14, borderRadius: 6 }} />
            <div className="sk" style={{ width: '40%', height: 14, borderRadius: 6 }} />
          </div>
          <div className="sk ev-skel-btns" />
        </div>
      ))}
    </div>
  );
}

function CapacityBar({ ev, myRsvp }) {
  const cap = getCapacityInfo(ev, myRsvp);
  if (!cap.hasCap) return null;
  const tone = cap.remaining === 0 ? 'is-full' : cap.isAlmostFull ? 'is-warn' : '';
  return (
    <div className={`ev-cap ${tone}`}>
      <div className="ev-cap-head tiny">
        <span>
          <strong>{cap.going}</strong> / {cap.capacity} spots filled
        </span>
        <span className="ev-cap-left">
          {cap.remaining === 0 ? 'Full' : cap.isAlmostFull ? `Only ${cap.remaining} left!` : `${cap.remaining} spots left`}
        </span>
      </div>
      <div className="ev-cap-track" role="progressbar" aria-valuenow={cap.going} aria-valuemin={0} aria-valuemax={cap.capacity}>
        <span style={{ width: `${cap.pct}%` }} />
      </div>
    </div>
  );
}

function EventsStatsHero({ items, when, userId, onOpenPreview, onFilterPick }) {
  const stats = useMemo(() => {
    const list = items ?? [];
    const now = Date.now();
    let thisWeek = 0;
    let rsvpd = 0;
    let hosting = 0;
    let nextSpotlight = null;
    for (const p of list) {
      if (!p.event) continue;
      const t = getEventTiming(p.event, now);
      if (t.isThisWeek) thisWeek += 1;
      if (p.myRsvp) rsvpd += 1;
      if (p.author?.id === userId) hosting += 1;
      if (!t.isOver && !nextSpotlight) nextSpotlight = p;
      if (!t.isOver && p.myRsvp === 'going' && (!nextSpotlight || nextSpotlight.myRsvp !== 'going')) {
        nextSpotlight = p;
      }
    }
    return { total: list.length, thisWeek, rsvpd, hosting, nextSpotlight };
  }, [items, userId]);

  if (!items || items.length === 0) return null;
  const spot = stats.nextSpotlight;
  const spotTiming = spot ? getEventTiming(spot.event) : null;

  return (
    <section className="ev-hero-grid" aria-label="Events summary">
      <div className="ev-stats">
        <button type="button" className="card ev-stat" onClick={() => onFilterPick('all')}>
          <span className="tiny muted">{when === 'upcoming' ? 'Upcoming nearby' : 'Past events'}</span>
          <strong>{stats.total}</strong>
        </button>
        {when === 'upcoming' && (
          <button type="button" className="card ev-stat" onClick={() => onFilterPick('week')}>
            <span className="tiny muted">This week</span>
            <strong>{stats.thisWeek}</strong>
          </button>
        )}
        <button type="button" className="card ev-stat" onClick={() => onFilterPick('rsvp')}>
          <span className="tiny muted">Your RSVPs</span>
          <strong>{stats.rsvpd}</strong>
        </button>
        <button type="button" className="card ev-stat" onClick={() => onFilterPick('mine')}>
          <span className="tiny muted">Hosting</span>
          <strong>{stats.hosting}</strong>
        </button>
      </div>

      {spot && when === 'upcoming' && (
        <div className="card ev-spotlight">
          <div className="ev-spotlight-kicker">
            <Sparkles size={14} />
            <span>{spot.myRsvp === 'going' ? 'Your next event' : 'Happening soon nearby'}</span>
            {spotTiming?.countdown && <span className="ev-spot-time">{spotTiming.countdown}</span>}
          </div>
          <div className="ev-spotlight-main">
            <div>
              <h3>{spot.title}</h3>
              <p className="small muted">
                <CalendarDays size={13} /> {fmtWhen(spot.event.startsAt, spot.event.endsAt)} · <MapPin size={13} /> {spot.event.place}
              </p>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => onOpenPreview(spot)}>
              View details
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function EventsCalendarStrip({ items, selectedDay, onSelectDay }) {
  const stripRef = useRef(null);
  const days = useMemo(() => {
    const map = new Map();
    for (const p of items ?? []) {
      if (!p.event?.startsAt) continue;
      const key = dayKeyOf(p.event.startsAt);
      if (!key) continue;
      const existing = map.get(key);
      if (existing) existing.count += 1;
      else map.set(key, { key, date: new Date(p.event.startsAt), count: 1 });
    }
    return [...map.values()].sort((a, b) => a.date - b.date);
  }, [items]);

  if (days.length < 2) return null;

  const scrollBy = (dx) => stripRef.current?.scrollBy({ left: dx, behavior: 'smooth' });

  return (
    <div className="ev-cal-strip-wrap card" aria-label="Jump to date">
      <button type="button" className="icon-btn ev-cal-arrow" aria-label="Scroll dates left" onClick={() => scrollBy(-220)}>
        <ChevronLeft size={18} />
      </button>
      <div className="ev-cal-strip" ref={stripRef} role="tablist" aria-label="Event dates">
        <button
          type="button"
          role="tab"
          aria-selected={!selectedDay}
          className={`ev-cal-pill ${!selectedDay ? 'is-active' : ''}`}
          onClick={() => onSelectDay('')}
        >
          <span className="tiny">All</span>
          <strong>{items.length}</strong>
        </button>
        {days.map((d) => {
          const active = selectedDay === d.key;
          const weekday = d.date.toLocaleDateString('en-GB', { weekday: 'short' });
          const mon = d.date.toLocaleDateString('en-GB', { month: 'short' });
          return (
            <button
              key={d.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`ev-cal-pill ${active ? 'is-active' : ''}`}
              onClick={() => onSelectDay(active ? '' : d.key)}
            >
              <span className="tiny">{weekday}</span>
              <strong>{d.date.getDate()}</strong>
              <span className="ev-cal-sub tiny">
                {mon} · {d.count}
              </span>
            </button>
          );
        })}
      </div>
      <button type="button" className="icon-btn ev-cal-arrow" aria-label="Scroll dates right" onClick={() => scrollBy(220)}>
        <ChevronRight size={18} />
      </button>
    </div>
  );
}

function AttendeesModal({ post, onClose }) {
  const toast = useToast();
  const [people, setPeople] = useState(null);
  const [tab, setTab] = useState('all');
  const [q, setQ] = useState('');

  useEffect(() => {
    let alive = true;
    api
      .get(`/posts/${post.id}/rsvps`)
      .then(({ data }) => alive && setPeople(data.people ?? []))
      .catch((err) => {
        if (alive) {
          toast(parseError(err).message, 'error');
          setPeople([]);
        }
      });
    return () => {
      alive = false;
    };
  }, [post.id, toast]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (people ?? []).filter((p) => {
      if (tab !== 'all' && p.status !== tab) return false;
      if (term && !p.name.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [people, tab, q]);

  const goingCount = (people ?? []).filter((p) => p.status === 'going').length;
  const interestedCount = (people ?? []).filter((p) => p.status === 'interested').length;

  return (
    <Modal title={`Who’s coming · ${post.title}`} size="sm" onClose={onClose}>
      <div className="ev-att-head">
        <div className="seg seg-sm" role="tablist" aria-label="Filter attendees">
          {[
            ['all', `All (${people ? people.length : '…'})`],
            ['going', `Going (${people ? goingCount : '…'})`],
            ['interested', `Interested (${people ? interestedCount : '…'})`],
          ].map(([k, lbl]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-active' : ''} onClick={() => setTab(k)}>
              {lbl}
            </button>
          ))}
        </div>
        {(people?.length ?? 0) > 4 && (
          <div className="table-search">
            <Search size={15} aria-hidden="true" />
            <input className="input" placeholder="Find a neighbour…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        )}
      </div>

      {!people ? (
        <div className="ev-att-empty muted small">Loading neighbour list…</div>
      ) : filtered.length === 0 ? (
        <div className="ev-att-empty muted small">No neighbours match this filter yet.</div>
      ) : (
        <ul className="people" style={{ marginTop: 12, maxHeight: 340, overflowY: 'auto' }}>
          {filtered.map((person) => (
            <li key={person.id}>
              <Avatar user={person} size={36} />
              <span>
                <Link href={`/u/${person.id}`} className="link" onClick={onClose}>
                  {person.name}
                </Link>
              </span>
              <span className={`badge ${person.status === 'going' ? 'badge-green' : 'badge-sky'}`}>
                {person.status === 'going' ? 'Going' : 'Interested'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function EditEventModal({ post, onClose, onSaved }) {
  const toast = useToast();
  const [title, setTitle] = useState(post.title ?? '');
  const [text, setText] = useState(post.text ?? '');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  async function save() {
    if (title.trim().length < 2) {
      setErrors({ title: 'Add a short title (at least 2 characters)' });
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      const { data } = await api.patch(`/posts/${post.id}`, {
        title: title.trim(),
        text: text.trim(),
      });
      toast('Event updated');
      onSaved(data.post);
      onClose();
    } catch (err) {
      const parsed = parseError(err);
      setErrors(parsed.fields ?? {});
      if (!Object.keys(parsed.fields ?? {}).length) toast(parsed.message, 'error');
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Edit event details"
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <Button loading={busy} disabled={title.trim().length < 2} onClick={save}>
            Save changes
          </Button>
        </>
      }
    >
      <Alert kind="info">You can update the event title and description. Schedule and location stay fixed so RSVPs aren’t surprised.</Alert>
      <div style={{ marginTop: 14 }}>
        <Field label="Event name" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} error={errors.title} data-autofocus />
        <Field as="textarea" label="Details" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="What should neighbours bring or know?" error={errors.text} />
      </div>
    </Modal>
  );
}

function EventPreviewModal({ post, onClose, onRsvp, rsvpBusy, onOpenAttendees, onCalendar, onCopyLink }) {
  const ev = post.event;
  const timing = getEventTiming(ev);
  const cap = getCapacityInfo(ev, post.myRsvp);
  const duration = formatDuration(ev.startsAt, ev.endsAt);

  return (
    <Modal title={post.title || 'Event'} size="md" onClose={onClose}>
      <div className="ev-modal">
        <div className="ev-modal-badges">
          {timing.badgeLabel && <span className={`ev-pill ${timing.badgeTone}`}>{timing.badgeLabel}</span>}
          <span className="badge badge-sky">{timing.countdown}</span>
          {post.areaName && <span className="badge">{post.areaName}</span>}
          {post.distanceKm != null && <span className="badge">{post.distanceKm < 0.1 ? 'Nearby' : `${post.distanceKm} km away`}</span>}
        </div>

        <div className="ev-modal-meta card">
          <div className="ev-modal-row">
            <CalendarDays size={18} />
            <div>
              <strong>{fmtWhen(ev.startsAt, ev.endsAt)}</strong>
              {duration && <span className="tiny muted"> · Duration {duration}</span>}
            </div>
          </div>
          <div className="ev-modal-row">
            <MapPin size={18} />
            <div className="ev-modal-place">
              <strong>{ev.place}</strong>
              <a href={mapsSearchUrl(ev.place)} target="_blank" rel="noopener noreferrer" className="link tiny">
                Open in Maps <ExternalLink size={12} style={{ display: 'inline', verticalAlign: '-2px' }} />
              </a>
            </div>
          </div>
          <div className="ev-modal-row">
            <Users size={18} />
            <div>
              <button type="button" className="link-plain" onClick={() => onOpenAttendees(post)}>
                <strong>{cap.going}</strong> going · <strong>{cap.interested}</strong> interested
              </button>
              <span className="tiny muted"> · Click to see who’s coming</span>
            </div>
          </div>
        </div>

        <CapacityBar ev={ev} myRsvp={post.myRsvp} />

        {post.images?.length > 0 && (
          <div className="ev-modal-imgs">
            <ImageGrid images={post.images} />
          </div>
        )}

        {post.text ? <p className="ev-modal-desc">{post.text}</p> : <p className="muted small">No additional description provided by the host.</p>}

        <div className="ev-modal-host">
          <Avatar user={post.author} size={38} />
          <div>
            <Link href={`/u/${post.author.id}`} className="post-author" onClick={onClose}>
              {post.author.name}
            </Link>
            <span className="tiny muted" style={{ display: 'block' }}>
              Event host · posted {timeAgo(post.createdAt)}
            </span>
          </div>
          <Link href={`/post/${post.id}`} className="btn btn-sm" style={{ marginLeft: 'auto' }} onClick={onClose}>
            <MessageCircle size={15} /> Discussion ({post.commentCount ?? 0})
          </Link>
        </div>

        <div className="ev-modal-actions">
          {!timing.isOver && (
            <div className="rsvp" role="group" aria-label="RSVP">
              <button
                type="button"
                className={`btn ${post.myRsvp === 'going' ? 'btn-primary' : ''}`}
                disabled={rsvpBusy || cap.isFull}
                onClick={() => onRsvp(post, 'going')}
              >
                <Check size={16} /> {cap.isFull ? 'Full' : post.myRsvp === 'going' ? 'Going' : 'I’m going'}
              </button>
              <button
                type="button"
                className={`btn ${post.myRsvp === 'interested' ? 'btn-primary' : ''}`}
                disabled={rsvpBusy}
                onClick={() => onRsvp(post, 'interested')}
              >
                <Star size={16} /> Interested
              </button>
            </div>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCalendar(post)}>
            <CalendarPlus size={16} /> Add to calendar
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onCopyLink(post)}>
            <Copy size={16} /> Copy link
          </button>
        </div>
      </div>
    </Modal>
  );
}

function EventCard({
  post,
  view,
  rsvpBusy,
  onRsvp,
  onReact,
  onOpenPreview,
  onOpenAttendees,
  onEdit,
  onDelete,
  onCalendar,
  onCopyLink,
}) {
  const { lang } = useLang();
  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const menuRef = useRef(null);

  const ev = post.event;
  const start = new Date(ev.startsAt);
  const timing = getEventTiming(ev);
  const cap = getCapacityInfo(ev, post.myRsvp);
  const duration = formatDuration(ev.startsAt, ev.endsAt);
  const longText = (post.text?.length ?? 0) > 190;

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => {
      if (!menuRef.current?.contains(e.target)) setMenuOpen(false);
    };
    const onEsc = (e) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen]);

  const tops = topReactions(post.reactions);
  const reactLabel = lang === 'bn' ? bnDigits(post.reactionTotal ?? 0) : post.reactionTotal ?? 0;

  return (
    <article className={`card ev-card-pro ${timing.isOver ? 'is-over' : ''} is-${view}`}>
      <div className="ev-card-top">
        <div className="date-chip" aria-hidden="true">
          <span>{start.toLocaleDateString('en-GB', { month: 'short' })}</span>
          <strong>{start.getDate()}</strong>
        </div>

        <div className="ev-card-head">
          <div className="ev-card-pills">
            {timing.badgeLabel && (
              <span className={`ev-pill ${timing.badgeTone}`}>
                {timing.isLive && <i className="ev-live-dot" aria-hidden="true" />}
                {timing.badgeLabel}
              </span>
            )}
            <span className="tiny muted">{timing.countdown}</span>
            {post.myRsvp && (
              <span className={`badge ${post.myRsvp === 'going' ? 'badge-green' : 'badge-sky'}`}>
                {post.myRsvp === 'going' ? 'You’re going' : 'Interested'}
              </span>
            )}
          </div>

          <h3 className="ev-card-title">
            <button type="button" className="link-plain" onClick={() => onOpenPreview(post)}>
              {post.title}
            </button>
          </h3>

          <div className="ev-card-meta">
            <span>
              <Clock size={14} /> {fmtWhen(ev.startsAt, ev.endsAt)}
              {duration ? ` (${duration})` : ''}
            </span>
            <span>
              <MapPin size={14} /> {ev.place}
              {post.distanceKm != null ? ` · ${post.distanceKm < 0.1 ? 'Nearby' : `${post.distanceKm} km`}` : ''}
            </span>
          </div>
        </div>

        <div className="ev-card-side">
          {!timing.isOver && (
            <div className="rsvp" role="group" aria-label="RSVP">
              <button
                type="button"
                className={`btn btn-sm ${post.myRsvp === 'going' ? 'btn-primary' : ''}`}
                disabled={rsvpBusy || cap.isFull}
                aria-pressed={post.myRsvp === 'going'}
                onClick={() => onRsvp(post, 'going')}
              >
                {cap.isFull ? 'Full' : post.myRsvp === 'going' ? <><Check size={14} /> Going</> : 'Going'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${post.myRsvp === 'interested' ? 'btn-primary' : ''}`}
                disabled={rsvpBusy}
                aria-pressed={post.myRsvp === 'interested'}
                onClick={() => onRsvp(post, 'interested')}
              >
                <Star size={14} /> {view === 'grid' ? '' : 'Interested'}
              </button>
            </div>
          )}

          <div className="post-menu" ref={menuRef}>
            <button
              type="button"
              className="icon-btn"
              aria-label="Event options"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
            >
              <MoreHorizontal size={18} />
            </button>
            {menuOpen && (
              <div className="menu card" role="menu">
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onCalendar(post); }}>
                  <CalendarPlus size={16} />
                  <span><strong>Add to calendar</strong><small>Download .ics file</small></span>
                </button>
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onCopyLink(post); }}>
                  <Copy size={16} />
                  <span><strong>Copy invite link</strong><small>Share with neighbours</small></span>
                </button>
                {post.canEdit && (
                  <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onEdit(post); }}>
                    <Pencil size={16} />
                    <span><strong>Edit details</strong><small>Update title or notes</small></span>
                  </button>
                )}
                {post.canDelete && (
                  <button type="button" role="menuitem" className="danger" onClick={() => { setMenuOpen(false); onDelete(post); }}>
                    <Trash2 size={16} />
                    <span><strong>Delete event</strong><small>Remove permanently</small></span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {view !== 'compact' && post.images?.length > 0 && (
        <div className="ev-card-media">
          <ImageGrid images={post.images} />
        </div>
      )}

      {view !== 'compact' && post.text && (
        <div className="ev-card-desc-wrap">
          <p className={`ev-text ${longText && !expanded ? 'is-clamped' : ''}`}>{post.text}</p>
          {longText && (
            <button type="button" className="link small" onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Show less' : 'Read more'}
            </button>
          )}
        </div>
      )}

      {view !== 'compact' && <CapacityBar ev={ev} myRsvp={post.myRsvp} />}

      <footer className="ev-card-foot">
        <div className="ev-card-host">
          <Avatar user={post.author} size={24} />
          <Link href={`/u/${post.author.id}`} className="link-plain small">
            <strong>{post.author.name}</strong>
          </Link>
          {post.areaName && <span className="tiny muted">· {post.areaName}</span>}
        </div>

        <div className="ev-card-bar">
          <button type="button" className="act ev-att-btn" onClick={() => onOpenAttendees(post)}>
            <Users size={15} />
            <span>
              {cap.going} going · {cap.interested} interested
            </span>
          </button>

          <ReactionButton
            value={post.myReaction}
            onChange={(type) => onReact(post, type)}
            count={post.reactionTotal ?? 0}
            countLabel={reactLabel}
            tops={tops}
          />

          <Link href={`/post/${post.id}`} className="act" style={{ textDecoration: 'none' }}>
            <MessageCircle size={15} />
            <span>Discussion</span>
            {(post.commentCount ?? 0) > 0 && <span className="act-count">{post.commentCount}</span>}
          </Link>
        </div>
      </footer>
    </article>
  );
}

/* ------------------------------ main page ------------------------------ */
export default function Events() {
  const { user } = useAuth();
  const toast = useToast();

  const [when, setWhen] = useState('upcoming');
  const [query, setQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState('all'); // all | today | week | rsvp | mine | open
  const [selectedDay, setSelectedDay] = useState('');
  const [sortBy, setSortBy] = useState('soonest'); // soonest | popular | nearest
  const [view, setView] = useState('timeline'); // timeline | grid | compact

  const [composing, setComposing] = useState(false);
  const [previewPost, setPreviewPost] = useState(null);
  const [attendeesPost, setAttendeesPost] = useState(null);
  const [editingPost, setEditingPost] = useState(null);
  const [busyRsvpIds, setBusyRsvpIds] = useState(() => new Set());

  const { items, setItems, error } = usePaged('/posts', { category: 'event', when });

  const switchWhen = (nextWhen) => {
    setWhen(nextWhen);
    setSelectedDay('');
    setQuickFilter('all');
  };

  const replacePost = useCallback((updated) => {
    setItems((cur) => (cur ? cur.map((x) => (x.id === updated.id ? updated : x)) : cur));
    setPreviewPost((cur) => (cur?.id === updated.id ? updated : cur));
  }, [setItems]);

  const handleRsvp = useCallback(async (post, nextStatus) => {
    const targetStatus = post.myRsvp === nextStatus ? null : nextStatus;
    const prev = post;

    // Optimistic update for snappy feel
    const deltaGoing = (targetStatus === 'going' ? 1 : 0) - (post.myRsvp === 'going' ? 1 : 0);
    const deltaInterested = (targetStatus === 'interested' ? 1 : 0) - (post.myRsvp === 'interested' ? 1 : 0);
    const optimistic = {
      ...post,
      myRsvp: targetStatus,
      event: {
        ...post.event,
        going: Math.max(0, (post.event.going ?? 0) + deltaGoing),
        interested: Math.max(0, (post.event.interested ?? 0) + deltaInterested),
      },
    };
    replacePost(optimistic);
    setBusyRsvpIds((s) => new Set(s).add(post.id));

    try {
      const { data } = targetStatus
        ? await api.put(`/posts/${post.id}/rsvp`, { status: targetStatus })
        : await api.delete(`/posts/${post.id}/rsvp`);
      replacePost({
        ...post,
        myRsvp: data.myRsvp,
        event: { ...post.event, going: data.going, interested: data.interested },
      });
      if (targetStatus === 'going') toast('You’re marked as going!');
      else if (targetStatus === 'interested') toast('Marked as interested');
      else toast('RSVP removed');
    } catch (err) {
      replacePost(prev);
      toast(parseError(err).message, 'error');
    } finally {
      setBusyRsvpIds((s) => {
        const next = new Set(s);
        next.delete(post.id);
        return next;
      });
    }
  }, [replacePost, toast]);

  const handleReact = useCallback(async (post, type) => {
    const prev = post;
    replacePost(applyReaction(post, type));
    try {
      const { data } = type
        ? await api.put(`/posts/${post.id}/reaction`, { type })
        : await api.delete(`/posts/${post.id}/reaction`);
      replacePost({ ...post, ...data });
    } catch (err) {
      replacePost(prev);
      toast(parseError(err).message, 'error');
    }
  }, [replacePost, toast]);

  const handleDelete = useCallback(async (post) => {
    if (!window.confirm(`Delete "${post.title}"? This cannot be undone.`)) return;
    try {
      await api.delete(`/posts/${post.id}`);
      setItems((cur) => (cur ? cur.filter((x) => x.id !== post.id) : cur));
      if (previewPost?.id === post.id) setPreviewPost(null);
      toast('Event deleted');
    } catch (err) {
      toast(parseError(err).message, 'error');
    }
  }, [previewPost?.id, setItems, toast]);

  const handleCalendar = useCallback((post) => {
    downloadEventIcs(post);
    toast('Calendar invite (.ics) downloaded');
  }, [toast]);

  const handleCopyLink = useCallback(async (post) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/post/${post.id}`);
      toast('Event link copied');
    } catch {
      toast('Couldn’t copy the link', 'error');
    }
  }, [toast]);

  const filterCounts = useMemo(() => {
    const list = items ?? [];
    const now = Date.now();
    const counts = { all: list.length, today: 0, week: 0, rsvp: 0, mine: 0, open: 0 };
    for (const p of list) {
      if (!p.event) continue;
      const t = getEventTiming(p.event, now);
      const cap = getCapacityInfo(p.event, p.myRsvp);
      if (t.isToday) counts.today += 1;
      if (t.isThisWeek) counts.week += 1;
      if (p.myRsvp) counts.rsvp += 1;
      if (p.author?.id === user.id) counts.mine += 1;
      if (!t.isOver && !cap.isFull) counts.open += 1;
    }
    return counts;
  }, [items, user.id]);

  const filtered = useMemo(() => {
    const list = (items ?? []).filter((p) => Boolean(p.event));
    const q = query.trim().toLowerCase();
    const now = Date.now();

    const matches = list.filter((p) => {
      const t = getEventTiming(p.event, now);
      const cap = getCapacityInfo(p.event, p.myRsvp);
      if (selectedDay && dayKeyOf(p.event.startsAt) !== selectedDay) return false;
      if (quickFilter === 'today' && !t.isToday) return false;
      if (quickFilter === 'week' && !t.isThisWeek) return false;
      if (quickFilter === 'rsvp' && !p.myRsvp) return false;
      if (quickFilter === 'mine' && p.author?.id !== user.id) return false;
      if (quickFilter === 'open' && (t.isOver || cap.isFull)) return false;

      if (q) {
        const hay = `${p.title || ''} ${p.text || ''} ${p.event.place || ''} ${p.areaName || ''} ${p.author?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...matches];
    if (sortBy === 'popular') {
      sorted.sort((a, b) => ((b.event.going ?? 0) * 2 + (b.event.interested ?? 0)) - ((a.event.going ?? 0) * 2 + (a.event.interested ?? 0)));
    } else if (sortBy === 'nearest') {
      sorted.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
    } else {
      sorted.sort((a, b) => (when === 'upcoming' ? 1 : -1) * (new Date(a.event.startsAt) - new Date(b.event.startsAt)));
    }
    return sorted;
  }, [items, query, quickFilter, selectedDay, sortBy, user.id, when]);

  const timelineGroups = useMemo(() => {
    const out = new Map();
    for (const p of filtered) {
      const label = new Date(p.event.startsAt).toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      });
      out.set(label, [...(out.get(label) ?? []), p]);
    }
    return [...out];
  }, [filtered]);

  const hasActiveFilters = Boolean(query.trim() || selectedDay || quickFilter !== 'all');
  const resetFilters = () => {
    setQuery('');
    setSelectedDay('');
    setQuickFilter('all');
  };

  return (
    <div className="fpage ev-page">
      <PageHeader
        icon={CalendarDays}
        title="Events"
        subtitle="Discover cleanups, meetups, workshops and local gatherings around your neighbourhood."
        action={
          <button type="button" className="btn btn-primary" onClick={() => setComposing(true)}>
            <Plus size={17} /> Create event
          </button>
        }
      />

      <EventsStatsHero
        items={items}
        when={when}
        userId={user.id}
        onOpenPreview={setPreviewPost}
        onFilterPick={(f) => {
          setQuickFilter(f);
          setSelectedDay('');
        }}
      />

      <div className="ev-controls card">
        <div className="toolbar">
          <div className="seg" role="tablist" aria-label="Event timeframe">
            {[
              ['upcoming', 'Upcoming'],
              ['past', 'Past'],
            ].map(([v, l]) => (
              <button key={v} type="button" role="tab" aria-selected={when === v} className={when === v ? 'is-active' : ''} onClick={() => switchWhen(v)}>
                {l}
              </button>
            ))}
          </div>

          <div className="table-search ev-search">
            <Search size={17} aria-hidden="true" />
            <label className="sr-only" htmlFor="ev-search">
              Search events
            </label>
            <input
              id="ev-search"
              className="input"
              placeholder="Search events, places or hosts…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" className="icon-btn ev-search-clear" aria-label="Clear search" onClick={() => setQuery('')}>
                <X size={15} />
              </button>
            )}
          </div>

          <label className="sr-only" htmlFor="ev-sort">
            Sort events
          </label>
          <select id="ev-sort" className="select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="soonest">{when === 'upcoming' ? 'Soonest first' : 'Most recent'}</option>
            <option value="popular">Most popular</option>
            <option value="nearest">Nearest to you</option>
          </select>

          <div className="seg seg-sm" role="group" aria-label="Layout view">
            {[
              ['timeline', List, 'Timeline'],
              ['grid', LayoutGrid, 'Grid'],
              ['compact', CalendarDays, 'Compact'],
            ].map(([k, Icon, lbl]) => (
              <button
                key={k}
                type="button"
                className={view === k ? 'is-active' : ''}
                onClick={() => setView(k)}
                title={lbl}
                aria-label={`${lbl} view`}
                aria-pressed={view === k}
              >
                <Icon size={15} />
              </button>
            ))}
          </div>
        </div>

        <div className="ev-chips" role="group" aria-label="Quick event filters">
          {[
            ['all', 'All', filterCounts.all],
            ...(when === 'upcoming'
              ? [
                  ['today', 'Today', filterCounts.today],
                  ['week', 'This week', filterCounts.week],
                  ['open', 'Spots open', filterCounts.open],
                ]
              : []),
            ['rsvp', 'My RSVPs', filterCounts.rsvp],
            ['mine', 'Hosting', filterCounts.mine],
          ].map(([k, lbl, count]) => (
            <button
              key={k}
              type="button"
              className={`ev-chip ${quickFilter === k ? 'is-active' : ''}`}
              onClick={() => setQuickFilter(k)}
            >
              <span>{lbl}</span>
              <span className="ev-chip-count">{count}</span>
            </button>
          ))}
          {hasActiveFilters && (
            <button type="button" className="link small ev-clear-all" onClick={resetFilters}>
              Reset filters
            </button>
          )}
        </div>
      </div>

      {items && items.length > 0 && <EventsCalendarStrip items={items} selectedDay={selectedDay} onSelectDay={setSelectedDay} />}

      {error && <Alert kind="error">{error}</Alert>}

      {!items ? (
        <EventsSkeleton />
      ) : filtered.length === 0 ? (
        <div className="card empty-state">
          <CalendarDays size={32} />
          <h2>{hasActiveFilters ? 'No events match your filters' : when === 'upcoming' ? 'No upcoming events yet' : 'No past events'}</h2>
          <p className="muted">
            {hasActiveFilters
              ? 'Try clearing your search or switching to another day.'
              : 'Organise something for your street — a cleanup, book swap, tea meetup or weekend game.'}
          </p>
          <div className="ev-empty-actions">
            {hasActiveFilters && (
              <button type="button" className="btn" onClick={resetFilters}>
                Reset filters
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => setComposing(true)}>
              <Plus size={16} /> Create an event
            </button>
          </div>
        </div>
      ) : view === 'grid' ? (
        <div className="ev-grid">
          {filtered.map((p) => (
            <EventCard
              key={p.id}
              post={p}
              view="grid"
              rsvpBusy={busyRsvpIds.has(p.id)}
              onRsvp={handleRsvp}
              onReact={handleReact}
              onOpenPreview={setPreviewPost}
              onOpenAttendees={setAttendeesPost}
              onEdit={setEditingPost}
              onDelete={handleDelete}
              onCalendar={handleCalendar}
              onCopyLink={handleCopyLink}
            />
          ))}
        </div>
      ) : (
        <div className="ev-timeline">
          {timelineGroups.map(([day, list]) => (
            <section key={day} className="ev-day">
              <div className="ev-day-head">
                <h2 className="ev-day-h">{day}</h2>
                <span className="tiny muted">
                  {list.length} {list.length === 1 ? 'event' : 'events'}
                </span>
              </div>
              {list.map((p) => (
                <EventCard
                  key={p.id}
                  post={p}
                  view={view}
                  rsvpBusy={busyRsvpIds.has(p.id)}
                  onRsvp={handleRsvp}
                  onReact={handleReact}
                  onOpenPreview={setPreviewPost}
                  onOpenAttendees={setAttendeesPost}
                  onEdit={setEditingPost}
                  onDelete={handleDelete}
                  onCalendar={handleCalendar}
                  onCopyLink={handleCopyLink}
                />
              ))}
            </section>
          ))}
        </div>
      )}

      {composing && (
        <ComposerModal
          preset={{ category: 'event' }}
          onClose={() => setComposing(false)}
          onPosted={(p) =>
            setItems((cur) => [...(cur ?? []), p].sort((a, b) => new Date(a.event?.startsAt) - new Date(b.event?.startsAt)))
          }
        />
      )}

      {previewPost && (
        <EventPreviewModal
          post={previewPost}
          onClose={() => setPreviewPost(null)}
          onRsvp={handleRsvp}
          rsvpBusy={busyRsvpIds.has(previewPost.id)}
          onOpenAttendees={(p) => setAttendeesPost(p)}
          onCalendar={handleCalendar}
          onCopyLink={handleCopyLink}
        />
      )}

      {attendeesPost && <AttendeesModal post={attendeesPost} onClose={() => setAttendeesPost(null)} />}

      {editingPost && <EditEventModal post={editingPost} onClose={() => setEditingPost(null)} onSaved={replacePost} />}
    </div>
  );
}
