'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Ban, BadgeCheck, CalendarDays, MapPin, Pencil, UserCheck, UserPlus, UserX } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { ROLE_LABELS } from '@/lib/permissions';
import { label } from '@/lib/categories';
import { SERVICE_CATEGORIES } from '@/lib/schemas';
import { usePaged } from '@/lib/usePaged';
import { Alert, Avatar, Button, Spinner, useToast } from '@/components/ui';
import Modal from '@/components/Modal';
import PostCard from '@/components/feed/PostCard';
import { MessageButton } from '@/components/feed/ItemDetails';
import { ServiceCard } from '@/components/services';

function Posts({ id }) {
  const { items, setItems, next, loadMore, loadingMore } = usePaged('/posts', { author: id, limit: 10 });
  if (!items) return <Spinner />;
  if (!items.length) return <div className="card empty-state"><p className="muted">No posts yet.</p></div>;
  return (
    <div className="post-col">
      {items.map((p) => <PostCard key={p.id} initial={p} onDeleted={(pid) => setItems((c) => c.filter((x) => x.id !== pid))} onShared={() => {}} />)}
      {next && <div className="fb-more"><button className="btn btn-sm" onClick={loadMore} disabled={loadingMore}>Load more</button></div>}
    </div>
  );
}

function Services({ isMe }) {
  const [list, setList] = useState(null);
  const { id } = useParams();
  useEffect(() => {
    // The directory lists services near the viewer; a profile shows this provider's services
    api.get('/services', { params: isMe ? { mine: '1' } : {} }).then(({ data }) => setList(isMe ? data.services : data.services.filter((s) => String(s.provider?.id) === String(id)))).catch(() => setList([]));
  }, [id, isMe]);
  if (!list) return <Spinner />;
  if (!list.length) return <div className="card empty-state"><p className="muted">No services listed nearby.</p></div>;
  return <div className="svc-grid">{list.map((s) => <ServiceCard key={s.id} s={s} />)}</div>;
}

function FollowButton({ p, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    setBusy(true);
    try {
      const { data } = p.isFollowing ? await api.delete(`/users/${p.id}/follow`) : await api.put(`/users/${p.id}/follow`);
      onChange({ isFollowing: data.following, followers: data.followers });
    } catch (e) { toast(parseError(e).message, 'error'); }
    setBusy(false);
  }
  return (
    <Button className={p.isFollowing ? 'btn btn-sm' : 'btn btn-primary btn-sm'} loading={busy} onClick={toggle} aria-pressed={p.isFollowing}>
      {p.isFollowing ? <><UserCheck size={15} /> Following</> : <><UserPlus size={15} /> Follow</>}
    </Button>
  );
}

/** Followers or following, in a dialog. */
function People({ id, kind, onClose }) {
  const [list, setList] = useState(null);
  useEffect(() => { api.get(`/users/${id}/${kind}`).then(({ data }) => setList(data.members)).catch(() => setList([])); }, [id, kind]);
  return (
    <Modal title={kind === 'followers' ? 'Followers' : 'Following'} size="sm" onClose={onClose}>
      {!list ? <Spinner /> : list.length === 0 ? <p className="small muted">{kind === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}</p> : (
        <ul className="people-list">
          {list.map((m) => (
            <li key={m.id}><Link href={`/u/${m.id}`} onClick={onClose}><Avatar user={m} size={36} /><span><strong>{m.name}</strong><span className="tiny muted">{m.areaName}</span></span></Link></li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function BlockButton({ p, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (!p.blockedByMe && !window.confirm(`Block ${p.name}? You won’t see each other’s posts or comments, they can’t message you, and you won’t get notifications from them. They aren’t told.`)) return;
    setBusy(true);
    try {
      const { data } = p.blockedByMe ? await api.delete(`/users/${p.id}/block`) : await api.put(`/users/${p.id}/block`);
      onChange(data.blocked);
      toast(data.blocked ? `${p.name} is blocked` : `${p.name} is unblocked`);
    } catch (e) { toast(parseError(e).message, 'error'); }
    setBusy(false);
  }
  return <Button className="btn btn-ghost btn-sm" loading={busy} onClick={toggle}><Ban size={15} /> {p.blockedByMe ? 'Unblock' : 'Block'}</Button>;
}

export default function Profile() {
  const { id } = useParams();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('posts');
  const [people, setPeople] = useState(null); // 'followers' | 'following'
  useEffect(() => { setP(null); api.get(`/users/${id}/profile`).then(({ data }) => setP(data.profile)).catch((e) => setError(parseError(e).message)); }, [id]);

  if (error) return <div className="fpage"><Alert kind="error">{error}</Alert></div>;
  if (!p) return <div className="page-loader"><Spinner size={26} /></div>;
  const tabs = [['posts', `Posts · ${p.stats.posts}`], ...(p.role === 'provider' ? [['services', `Services · ${p.stats.services}`]] : []), ['about', 'About']];

  return (
    <div className="fpage profile">
      <section className="card profile-card">
        <div className="profile-cover" aria-hidden="true" />
        <div className="profile-main">
          <Avatar user={p} size={112} />
          <div className="profile-id">
            <h1>{p.name} {p.role !== 'resident' && <span className="badge badge-green"><BadgeCheck size={13} /> {p.provider?.businessName ?? ROLE_LABELS[p.role]}</span>}</h1>
            <p className="muted small">
              {p.areaName && <><MapPin size={13} style={{ verticalAlign: '-2px' }} /> {p.areaName} · </>}
              <CalendarDays size={13} style={{ verticalAlign: '-2px' }} /> Joined {new Date(p.joinedAt).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
            </p>
            {p.bio && <p className="profile-bio">{p.bio}</p>}
            <p className="profile-follows small">
              <button className="link-plain" onClick={() => setPeople('followers')}><strong>{p.stats.followers}</strong> follower{p.stats.followers === 1 ? '' : 's'}</button>
              <button className="link-plain" onClick={() => setPeople('following')}><strong>{p.stats.following}</strong> following</button>
            </p>
          </div>
          <div className="profile-actions">
            {p.isMe ? <Link href="/settings?tab=profile" className="btn btn-sm"><Pencil size={15} /> Edit profile</Link> : (
              <>
                {!p.suspended && !p.blockedByMe && <FollowButton p={p} onChange={({ isFollowing, followers }) => setP((cur) => ({ ...cur, isFollowing, stats: { ...cur.stats, followers } }))} />}
                {!p.suspended && !p.blockedByMe && <MessageButton userId={p.id} />}
                {p.canBlock && <BlockButton p={p} onChange={(blocked) => setP((cur) => ({ ...cur, blockedByMe: blocked, ...(blocked && cur.isFollowing && { isFollowing: false, stats: { ...cur.stats, followers: cur.stats.followers - 1 } }) }))} />}
              </>
            )}
          </div>
        </div>
        {p.suspended && <div style={{ padding: '0 20px 16px' }}><Alert kind="warn"><UserX size={14} /> This account is suspended.</Alert></div>}
        <nav className="admin-tabs profile-tabs" aria-label="Profile sections">
          {tabs.map(([k, l]) => <button key={k} className={`tab-btn ${tab === k ? 'is-active' : ''}`} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{l}</button>)}
        </nav>
      </section>
      {people && <People id={p.id} kind={people} onClose={() => setPeople(null)} />}
      {p.blockedByMe && <Alert kind="info">You blocked {p.name}. You won’t see their posts or comments, and they can’t message you.</Alert>}
      {tab === 'posts' && !p.blockedByMe && <Posts id={p.id} />}
      {tab === 'services' && <Services isMe={p.isMe} />}
      {tab === 'about' && (
        <section className="card card-pad">
          <dl className="about">
            <dt>Role</dt><dd>{ROLE_LABELS[p.role]}</dd>
            {p.areaName && <><dt>Area</dt><dd>{p.areaName} (approximate)</dd></>}
            {p.provider && <><dt>Business</dt><dd>{p.provider.businessName} · {label(SERVICE_CATEGORIES, p.provider.category)}</dd>{p.provider.description && <><dt>Offers</dt><dd>{p.provider.description}</dd></>}</>}
            <dt>Bio</dt><dd>{p.bio || <span className="muted">No bio yet.</span>}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
