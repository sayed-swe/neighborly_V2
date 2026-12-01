'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Building2, CalendarDays, ClipboardCheck, IdCard, Lock, Megaphone, MapPin, MessageSquare, Pin, Trash2, UserPlus, Users, X } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { timeAgo } from '@/lib/format';
import { Alert, Avatar, Button, Field, Spinner, useToast } from '@/components/ui';

const TABS = [
  ['announcement', 'Announcements', Megaphone],
  ['post', 'Posts', MessageSquare],
  ['event', 'Events', CalendarDays],
  ['residents', 'Residents', Users],
];
const fmtEvent = (d) => new Date(d).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function Composer({ id, kind, isManager, onPosted }) {
  const toast = useToast();
  const [v, setV] = useState({ title: '', text: '', startsAt: '', place: '', pinned: false });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((c) => ({ ...c, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  if (kind === 'announcement' && !isManager) return null;
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/communities/${id}/posts`, {
        kind, text: v.text.trim(), ...(v.title.trim() && { title: v.title.trim() }),
        ...(kind === 'event' && { event: { startsAt: v.startsAt ? new Date(v.startsAt).toISOString() : '', place: v.place.trim() } }),
        ...(isManager && v.pinned && { pinned: true }),
      });
      setV({ title: '', text: '', startsAt: '', place: '', pinned: false });
      toast(kind === 'announcement' ? 'Announcement sent to all residents' : 'Posted');
      onPosted();
    } catch (err) { const p = parseError(err); toast(Object.values(p.fields ?? {})[0] ?? p.message, 'error'); }
    setBusy(false);
  }
  return (
    <form className="card card-pad bcompose" onSubmit={submit}>
      {kind !== 'post' && <Field label={kind === 'event' ? 'Event name' : 'Title'} value={v.title} onChange={set('title')} maxLength={150} placeholder={kind === 'event' ? 'e.g. Rooftop iftar' : 'e.g. Water off on Friday'} />}
      <Field as="textarea" label={kind === 'post' ? 'Share something with your building' : 'Details'} value={v.text} onChange={set('text')} maxLength={3000}
        placeholder={kind === 'post' ? 'e.g. Has anyone else noticed the lift making a noise?' : ''} />
      {kind === 'event' && (
        <div className="field-row">
          <Field label="When" type="datetime-local" value={v.startsAt} onChange={set('startsAt')} />
          <Field label="Where" value={v.place} onChange={set('place')} placeholder="e.g. Rooftop" maxLength={200} />
        </div>
      )}
      <div className="bcompose-foot">
        {isManager && kind !== 'post' && <label className="check"><input type="checkbox" checked={v.pinned} onChange={set('pinned')} /> <span>Pin to the top</span></label>}
        <Button type="submit" className="btn btn-primary" loading={busy} disabled={!v.text.trim() && !v.title.trim()}>{kind === 'announcement' ? 'Send announcement' : 'Post'}</Button>
      </div>
    </form>
  );
}

function Posts({ id, kind, isManager }) {
  const toast = useToast();
  const [posts, setPosts] = useState(null);
  const load = useCallback(() => api.get(`/communities/${id}/posts`, { params: { kind } }).then(({ data }) => setPosts(data.posts)).catch(() => setPosts([])), [id, kind]);
  useEffect(() => { setPosts(null); load(); }, [load]);
  async function remove(p) {
    if (!window.confirm('Delete this post?')) return;
    try { await api.delete(`/communities/${id}/posts/${p.id}`); setPosts((cur) => cur.filter((x) => x.id !== p.id)); }
    catch (e) { toast(parseError(e).message, 'error'); }
  }
  const empty = { announcement: 'No announcements yet. Notices from the building’s management will appear here.', post: 'No posts yet. Start the conversation with your neighbours.', event: 'No events yet.' }[kind];
  return (
    <>
      <Composer id={id} kind={kind} isManager={isManager} onPosted={load} />
      {!posts ? <div className="page-loader" style={{ minHeight: 160 }}><Spinner /></div> : posts.length === 0 ? <p className="card card-pad muted">{empty}</p> : (
        <div className="bposts">
          {posts.map((p) => (
            <article key={p.id} className={`card card-pad bpost ${p.kind === 'announcement' ? 'is-announcement' : ''}`}>
              <header className="bpost-head">
                <Avatar user={p.author} size={36} />
                <div><strong>{p.author.name}</strong><span className="tiny muted">{timeAgo(p.createdAt)}</span></div>
                {p.pinned && <span className="badge badge-green"><Pin size={12} /> Pinned</span>}
                {p.canDelete && <button className="icon-btn" aria-label="Delete post" onClick={() => remove(p)}><Trash2 size={16} /></button>}
              </header>
              {p.title && <h3 className="bpost-title">{p.title}</h3>}
              {p.event && <p className="item-line"><CalendarDays size={14} /> {fmtEvent(p.event.startsAt)}{p.event.place && <> · <MapPin size={14} /> {p.event.place}</>}</p>}
              {p.text && <p className="bpost-text">{p.text}</p>}
            </article>
          ))}
        </div>
      )}
    </>
  );
}

/** Owner only: add caretakers by the email of their caretaker account, remove them, and building settings. */
function Team({ id, caretakers, requireProof, onChange }) {
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function add(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api.post(`/communities/${id}/caretakers`, { email: email.trim() });
      toast('Caretaker added'); setEmail(''); onChange();
    } catch (err) { const p = parseError(err); setError(p.fields?.email ?? p.message); }
    setBusy(false);
  }
  async function remove(c) {
    if (!window.confirm(`Remove ${c.name} as a caretaker? They lose access to this building straight away.`)) return;
    try { await api.delete(`/communities/${id}/caretakers/${c.id}`); toast('Caretaker removed'); onChange(); } catch (err) { toast(parseError(err).message, 'error'); }
  }
  async function toggleProof(e) {
    try { await api.patch(`/communities/${id}/settings`, { requireProof: e.target.checked }); toast('Settings saved'); onChange(); } catch (err) { toast(parseError(err).message, 'error'); }
  }
  return (
    <section className="card card-pad" style={{ marginBottom: 16 }}>
      <h2 className="card-title">Caretakers</h2>
      <p className="small muted">Caretakers can verify residents and post announcements for this building only. They can’t add staff or change settings.</p>
      {caretakers.length > 0 && (
        <ul className="people-list bres">{caretakers.map((c) => (
          <li key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Link href={`/u/${c.id}`} style={{ flex: 1 }}><Avatar user={c} size={36} /><span><strong>{c.name}</strong><span className="tiny muted">{c.email}</span></span></Link>
            <button className="icon-btn" aria-label={`Remove ${c.name}`} onClick={() => remove(c)}><X size={16} /></button>
          </li>
        ))}</ul>
      )}
      <form onSubmit={add} noValidate style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap', marginTop: 8 }}>
        <div style={{ flex: '1 1 220px' }}><Field label="Caretaker’s email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} error={error}
          hint="They must have a confirmed Caretaker account." placeholder="caretaker@example.com" /></div>
        <Button type="submit" className="btn btn-sm" style={{ marginTop: 28 }} loading={busy} disabled={!email.trim()}><UserPlus size={15} /> Add</Button>
      </form>
      <label className="check" style={{ marginTop: 14 }}><input type="checkbox" checked={requireProof} onChange={toggleProof} /> <span>Applicants must upload proof of residence</span></label>
    </section>
  );
}

function Residents({ id, requireProof, onSettings }) {
  const [data, setData] = useState(null);
  const load = useCallback(() => api.get(`/communities/${id}/residents`).then(({ data: d }) => setData(d)).catch(() => setData({ residents: [], managers: [], caretakers: [] })), [id]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <div className="page-loader" style={{ minHeight: 160 }}><Spinner /></div>;
  return (
    <>
    {data.canManageTeam && <Team id={id} caretakers={data.caretakers ?? []} requireProof={requireProof} onChange={() => { load(); onSettings(); }} />}
    <section className="card card-pad">
      <h2 className="card-title">Managed by</h2>
      <ul className="people-list bres">
        {data.managers.map((m) => <li key={m.id}><Link href={`/u/${m.id}`}><Avatar user={m} size={36} /><span><strong>{m.name}</strong><span className="tiny muted">Building owner</span></span></Link></li>)}
        {!data.canManageTeam && (data.caretakers ?? []).map((m) => <li key={m.id}><Link href={`/u/${m.id}`}><Avatar user={m} size={36} /><span><strong>{m.name}</strong><span className="tiny muted">Caretaker</span></span></Link></li>)}
      </ul>
      <h2 className="card-title" style={{ marginTop: 18 }}>{data.residents.length} verified resident{data.residents.length === 1 ? '' : 's'}</h2>
      {data.residents.length === 0 ? <p className="small muted">No verified residents yet.</p> : (
        <ul className="people-list bres">
          {data.residents.map((r) => (
            <li key={r.id}><Link href={`/u/${r.id}`}><Avatar user={r} size={36} /><span><strong>{r.name}</strong>
              <span className="tiny muted">{r.unit ? `Unit ${r.unit} · ${r.residentId}` : `Since ${new Date(r.since).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}`}</span></span></Link></li>
          ))}
        </ul>
      )}
    </section>
    </>
  );
}

export default function CommunitySpace() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('announcement');
  const load = useCallback(() => api.get(`/communities/${id}`).then(({ data: d }) => setData(d)).catch((e) => setError(parseError(e))), [id]);
  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <div className="fpage">
        <div className="card empty-state">
          <Lock size={30} />
          <h2>This building is private</h2>
          <p className="muted">Only residents its owner has verified can see it. If you live there, apply to join; you’ll get access once you’re approved.</p>
          <div style={{ display: 'flex', gap: 8 }}><Link href="/communities" className="btn">Your buildings</Link><Link href="/join" className="btn btn-primary">Join a building</Link></div>
        </div>
      </div>
    );
  }
  if (!data) return <div className="page-loader"><Spinner size={26} /></div>;
  const { community: c, me } = data;
  const isManager = me.role === 'manager' || me.role === 'caretaker'; // building staff; owner-only actions are checked by the API

  return (
    <div className="fpage">
      <section className="card bspace-head">
        <span className="bapp-ico"><Building2 size={22} /></span>
        <div className="bspace-title">
          <h1>{c.name}</h1>
          <p className="small muted"><MapPin size={13} /> {c.address} · {c.residents} verified resident{c.residents === 1 ? '' : 's'}</p>
        </div>
        {isManager ? (
          <Link href={`/communities/manage?community=${c.id}`} className="btn btn-sm"><ClipboardCheck size={15} /> Review applications</Link>
        ) : (
          <div className="bspace-id"><IdCard size={18} /><span><span className="tiny muted">Resident ID · unit {me.unit}</span><strong>{me.residentId}</strong></span></div>
        )}
      </section>
      {me.rentalEnd && !isManager && <Alert kind="info">Your access runs until {new Date(me.rentalEnd).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}, the end of your rental.</Alert>}

      <nav className="admin-tabs" aria-label="Building sections">
        {TABS.map(([k, label, Icon]) => <button key={k} className={`tab-btn ${tab === k ? 'is-active' : ''}`} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}><Icon size={16} /> {label}</button>)}
      </nav>
      {tab === 'residents' ? <Residents id={c.id} requireProof={c.requireProof ?? true} onSettings={load} /> : <Posts key={tab} id={c.id} kind={tab} isManager={isManager} />}
    </div>
  );
}
