'use client';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  ImagePlus,
  LogOut,
  MapPin,
  MessageCircle,
  Pencil,
  Search,
  Send,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { useActivity } from '@/lib/ActivityProvider';
import { ROLE_LABELS } from '@/lib/permissions';
import { timeAgo } from '@/lib/format';
import { Avatar, Button, Field, Spinner, useToast } from '@/components/ui';
import Modal from '@/components/Modal';
import { prepareImage } from '@/lib/images';

const POLL_MS = 4000;

/** Stacked group avatar showing up to 2 members cleanly, or a subtle group badge. */
function GroupAvatar({ members = [], size = 44 }) {
  const pair = members.slice(0, 2);
  if (pair.length < 2) {
    return (
      <span className="group-ava-single" style={{ width: size, height: size }} aria-hidden="true">
        <Users size={Math.round(size * 0.45)} />
      </span>
    );
  }
  const mini = Math.round(size * 0.66);
  return (
    <span className="group-ava" style={{ width: size, height: size }} aria-hidden="true">
      <span className="group-ava-back"><Avatar user={pair[0]} size={mini} /></span>
      <span className="group-ava-front"><Avatar user={pair[1]} size={mini} /></span>
    </span>
  );
}

/** A photo in a chat bubble: holds its space while loading, opens full size on click. */
function MessageImage({ src }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="bubble-img-failed tiny">Photo unavailable</span>;
  return (
    <a href={src} target="_blank" rel="noopener noreferrer" className={`bubble-img ${loaded ? 'is-loaded' : ''}`} aria-label="Open photo">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Photo" loading="lazy" onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
      {!loaded && <span className="bubble-img-loading" aria-hidden="true"><Spinner size={18} /></span>}
    </a>
  );
}

/** Reusable picker for verified neighbours in your area. */
function AreaNeighborPicker({ selectedIds, onToggle, excludeIds = [], areaInfo, onAreaInfo }) {
  const [query, setQuery] = useState('');
  const [neighbors, setNeighbors] = useState(null);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      api
        .get('/conversations/neighbors', { params: query.trim() ? { q: query.trim() } : {} })
        .then(({ data }) => {
          if (!alive) return;
          setNeighbors(data.neighbors || []);
          onAreaInfo?.({ hasLocation: data.hasLocation, areaName: data.areaName, radiusKm: data.radiusKm });
        })
        .catch(() => {
          if (alive) setNeighbors([]);
        });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [query, onAreaInfo]);

  const excludedSet = useMemo(() => new Set(excludeIds.map(String)), [excludeIds]);
  const selectedSet = useMemo(() => new Set(selectedIds.map(String)), [selectedIds]);
  const visible = useMemo(
    () => (neighbors || []).filter((n) => !excludedSet.has(String(n.id))),
    [neighbors, excludedSet],
  );

  return (
    <div className="gc-picker">
      {areaInfo && (
        <div className="gc-area-note">
          <MapPin size={15} />
          {areaInfo.hasLocation ? (
            <span>
              Neighbours within <strong>{areaInfo.radiusKm} km</strong> of{' '}
              <strong>{areaInfo.areaName || 'your home'}</strong>
            </span>
          ) : (
            <span>
              Set your home area first in{' '}
              <Link href="/settings?tab=location" className="link">Settings</Link> to find neighbours.
            </span>
          )}
        </div>
      )}

      <div className="gc-search">
        <Search size={15} className="gc-search-ico" aria-hidden="true" />
        <input
          type="search"
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search neighbours in your area…"
          aria-label="Search neighbours in your area"
        />
        {query && (
          <button type="button" className="icon-btn gc-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
            <X size={14} />
          </button>
        )}
      </div>

      {!neighbors ? (
        <div className="gc-list-empty"><Spinner size={20} /></div>
      ) : visible.length === 0 ? (
        <div className="gc-list-empty small muted">
          {query.trim()
            ? 'No matching neighbours found in your area.'
            : excludeIds.length > 0
              ? 'All nearby neighbours are already in this group.'
              : 'No other verified neighbours found in your area yet.'}
        </div>
      ) : (
        <ul className="gc-neighbor-list" role="listbox" aria-multiselectable="true">
          {visible.map((n) => {
            const checked = selectedSet.has(String(n.id));
            return (
              <li key={n.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={checked}
                  className={`gc-neighbor-row ${checked ? 'is-selected' : ''}`}
                  onClick={() => onToggle(n)}
                >
                  <Avatar user={n} size={38} />
                  <span className="gc-neighbor-info">
                    <strong>{n.name}</strong>
                    <span className="tiny muted">
                      {n.areaName || 'Your area'}
                      {n.distanceKm != null ? ` · ${n.distanceKm < 0.1 ? 'Nearby' : `${n.distanceKm} km away`}` : ''}
                      {n.role && n.role !== 'resident' ? ` · ${ROLE_LABELS[n.role] || n.role}` : ''}
                    </span>
                  </span>
                  <span className={`gc-check ${checked ? 'is-on' : ''}`} aria-hidden="true">
                    {checked && <Check size={14} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CreateGroupModal({ onClose, onCreated }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const [selected, setSelected] = useState([]); // [{ id, name, avatarUrl, ... }]
  const [areaInfo, setAreaInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const selectedIds = useMemo(() => selected.map((u) => u.id), [selected]);

  const toggleMember = useCallback((u) => {
    setError('');
    setSelected((cur) => {
      const exists = cur.some((x) => String(x.id) === String(u.id));
      if (exists) return cur.filter((x) => String(x.id) !== String(u.id));
      if (cur.length >= 49) return cur;
      return [...cur, u];
    });
  }, []);

  async function submit() {
    if (name.trim().length < 2) {
      setError('Enter a group name (at least 2 characters).');
      return;
    }
    if (selected.length === 0) {
      setError('Add at least one neighbour from your area.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/conversations/groups', {
        name: name.trim(),
        memberIds: selected.map((u) => u.id),
      });
      toast(`Group “${data.name}” created`);
      onCreated(data);
    } catch (e) {
      const err = parseError(e);
      setError(err.fields?.name ?? err.fields?.memberIds ?? err.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Create group chat"
      size="md"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <Button
            className="btn btn-primary"
            loading={busy}
            disabled={name.trim().length < 2 || selected.length === 0}
            onClick={submit}
          >
            <Users size={16} /> Create group ({selected.length + 1})
          </Button>
        </>
      }
    >
      <div className="gc-modal">
        <Field
          label="Group name"
          aside={<span className="tiny muted">{name.length}/80</span>}
          value={name}
          onChange={(e) => { setName(e.target.value); setError(''); }}
          maxLength={80}
          placeholder="e.g. Road 4 Neighbours, Clean-up Team"
          error={error}
          data-autofocus
        />

        {selected.length > 0 && (
          <div className="gc-selected-wrap">
            <span className="tiny muted">{selected.length} neighbour{selected.length === 1 ? '' : 's'} selected</span>
            <div className="gc-selected-chips">
              {selected.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  className="gc-sel-chip"
                  onClick={() => toggleMember(u)}
                  title={`Remove ${u.name}`}
                >
                  <Avatar user={u} size={20} />
                  <span>{u.name.split(' ')[0]}</span>
                  <X size={13} />
                </button>
              ))}
            </div>
          </div>
        )}

        <AreaNeighborPicker
          selectedIds={selectedIds}
          onToggle={toggleMember}
          areaInfo={areaInfo}
          onAreaInfo={setAreaInfo}
        />
      </div>
    </Modal>
  );
}

function GroupInfoModal({ groupId, name, members, onClose, onUpdated, onLeft }) {
  const toast = useToast();
  const [groupName, setGroupName] = useState(name || '');
  const [renaming, setRenaming] = useState(false);
  const [addingOpen, setAddingOpen] = useState(false);
  const [toAdd, setToAdd] = useState([]);
  const [areaInfo, setAreaInfo] = useState(null);
  const [addingBusy, setAddingBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const memberIds = useMemo(() => members.map((m) => String(m.id)), [members]);
  const toAddIds = useMemo(() => toAdd.map((m) => m.id), [toAdd]);

  const toggleAdd = useCallback((u) => {
    setToAdd((cur) => (
      cur.some((x) => String(x.id) === String(u.id))
        ? cur.filter((x) => String(x.id) !== String(u.id))
        : [...cur, u]
    ));
  }, []);

  async function saveName() {
    const trimmed = groupName.trim();
    if (trimmed.length < 2 || trimmed === name) return;
    setRenaming(true);
    try {
      const { data } = await api.patch(`/conversations/${groupId}`, { name: trimmed });
      toast('Group name updated');
      onUpdated?.({ name: data.name });
    } catch (e) {
      toast(parseError(e).message, 'error');
    }
    setRenaming(false);
  }

  async function addMembers() {
    if (!toAdd.length) return;
    setAddingBusy(true);
    try {
      const { data } = await api.post(`/conversations/${groupId}/members`, { memberIds: toAddIds });
      toast(`Added ${data.added} neighbour${data.added === 1 ? '' : 's'}`);
      setToAdd([]);
      setAddingOpen(false);
      onUpdated?.({ members: data.members });
    } catch (e) {
      toast(parseError(e).message, 'error');
    }
    setAddingBusy(false);
  }

  async function leaveGroup() {
    setLeaving(true);
    try {
      await api.post(`/conversations/${groupId}/leave`);
      toast('You left the group');
      onLeft?.();
    } catch (e) {
      toast(parseError(e).message, 'error');
      setLeaving(false);
    }
  }

  return (
    <Modal
      title="Group details"
      size="md"
      onClose={onClose}
      footer={
        <div className="gc-info-foot">
          <Button className="btn btn-danger btn-sm" loading={leaving} onClick={leaveGroup}>
            <LogOut size={15} /> Leave group
          </Button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>Close</button>
        </div>
      }
    >
      <div className="gc-info">
        <div className="gc-rename-row">
          <input
            type="text"
            className="input"
            value={groupName}
            maxLength={80}
            onChange={(e) => setGroupName(e.target.value)}
            aria-label="Group name"
          />
          <Button
            className="btn btn-primary btn-sm"
            loading={renaming}
            disabled={groupName.trim().length < 2 || groupName.trim() === name}
            onClick={saveName}
          >
            <Pencil size={14} /> Save
          </Button>
        </div>

        <div className="gc-members-head">
          <strong>{members.length} member{members.length === 1 ? '' : 's'}</strong>
          <button type="button" className="btn btn-sm" onClick={() => setAddingOpen((o) => !o)}>
            <UserPlus size={15} /> {addingOpen ? 'Done adding' : 'Add neighbours'}
          </button>
        </div>

        {addingOpen && (
          <div className="gc-add-box">
            <AreaNeighborPicker
              selectedIds={toAddIds}
              excludeIds={memberIds}
              onToggle={toggleAdd}
              areaInfo={areaInfo}
              onAreaInfo={setAreaInfo}
            />
            {toAdd.length > 0 && (
              <Button className="btn btn-primary btn-sm" loading={addingBusy} onClick={addMembers}>
                <UserPlus size={15} /> Add {toAdd.length} selected
              </Button>
            )}
          </div>
        )}

        <ul className="gc-member-list">
          {members.map((m) => (
            <li key={m.id}>
              <Link href={`/u/${m.id}`} className="gc-member-row" onClick={onClose}>
                <Avatar user={m} size={38} />
                <span className="gc-neighbor-info">
                  <strong>{m.name}</strong>
                  <span className="tiny muted">
                    {m.areaName || 'Your area'}
                    {m.role && m.role !== 'resident' ? ` · ${ROLE_LABELS[m.role] || m.role}` : ''}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

function Thread({ id, onSent, onLeftGroup }) {
  const toast = useToast();
  const { refresh } = useActivity();
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [photo, setPhoto] = useState(null); // { preview, url?, uploading } while attaching
  const [infoOpen, setInfoOpen] = useState(false);
  const fileRef = useRef(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const endRef = useRef(null);
  const lastCursor = useRef(null);
  const lastPing = useRef(0);

  // Tell the other members we're typing, at most every 3 s
  function onType(v) {
    setText(v);
    if (v.trim() && Date.now() - lastPing.current > 3000) {
      lastPing.current = Date.now();
      api.post(`/conversations/${id}/typing`).catch(() => {});
    }
  }

  const markRead = useCallback(() => api.post(`/conversations/${id}/read`).then(refresh).catch(() => {}), [id, refresh]);

  useEffect(() => {
    let alive = true;
    setData(null);
    lastCursor.current = null;
    api.get(`/conversations/${id}/messages`).then(({ data: d }) => {
      if (!alive) return;
      setData(d);
      lastCursor.current = d.messages.at(-1)?.cursor ?? null;
      markRead();
      setTimeout(() => endRef.current?.scrollIntoView(), 0);
    }).catch((e) => toast(parseError(e).message, 'error'));

    // Poll for new messages while the conversation is open
    const t = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const params = lastCursor.current ? { after: lastCursor.current } : {};
        const { data: d } = await api.get(`/conversations/${id}/messages`, { params });
        if (!alive) return;
        setData((cur) => {
          if (!cur) return cur;
          const metaChanged =
            cur.seenAt !== d.seenAt ||
            cur.typing !== d.typing ||
            cur.name !== d.name ||
            (cur.members?.length ?? 0) !== (d.members?.length ?? 0);
          const merged = d.messages.length
            ? [...cur.messages, ...d.messages.filter((m) => !cur.messages.some((x) => x.id === m.id))]
            : cur.messages;
          if (!metaChanged && merged === cur.messages) return cur;
          return {
            ...cur,
            seenAt: d.seenAt,
            typing: d.typing,
            typingUsers: d.typingUsers,
            name: d.name ?? cur.name,
            members: d.members ?? cur.members,
            messages: merged,
          };
        });
        if (d.messages.length) {
          lastCursor.current = d.messages.at(-1).cursor;
          markRead();
          onSent?.();
          setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);
        }
      } catch { /* try again next tick */ }
    }, POLL_MS);

    return () => { alive = false; clearInterval(t); };
  }, [id, toast, markRead, onSent]);

  async function older() {
    setLoadingOlder(true);
    try {
      const { data: d } = await api.get(`/conversations/${id}/messages`, { params: { before: data.messages[0].cursor } });
      setData((cur) => ({ ...cur, hasMore: d.hasMore, messages: [...d.messages, ...cur.messages] }));
    } catch (e) { toast(parseError(e).message, 'error'); }
    setLoadingOlder(false);
  }

  async function attach(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const preview = URL.createObjectURL(file);
    setPhoto({ preview, uploading: true });
    try {
      const form = new FormData();
      form.append('image', await prepareImage(file), 'photo.jpg'); // resized, location data removed
      const { data: up } = await api.post('/uploads', form);
      setPhoto((cur) => (cur?.preview === preview ? { ...cur, url: up.url, uploading: false } : cur));
    } catch (err) {
      setPhoto(null); URL.revokeObjectURL(preview);
      toast(err.response ? parseError(err).message : err.message, 'error');
    }
  }
  function clearPhoto() { if (photo) URL.revokeObjectURL(photo.preview); setPhoto(null); }

  async function send() {
    const body = text.trim();
    if ((!body && !photo?.url) || photo?.uploading || sending) return;
    setSending(true);
    try {
      const { data: d } = await api.post(`/conversations/${id}/messages`, { body, ...(photo?.url && { image: photo.url }) });
      clearPhoto();
      setData((cur) => ({ ...cur, messages: [...cur.messages, d.message] }));
      lastCursor.current = d.message.cursor;
      setText('');
      lastPing.current = 0;
      onSent?.();
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);
    } catch (e) { const err = parseError(e); toast(err.fields?.body ?? err.message, 'error'); }
    setSending(false);
  }

  if (!data) return <div className="page-loader"><Spinner size={24} /></div>;
  // "Seen" goes under my latest message another member has read
  const seenId = data.seenAt && data.messages.findLast((m) => m.mine && new Date(m.createdAt) <= new Date(data.seenAt))?.id;
  const lastMine = data.messages.findLast((m) => m.mine)?.id;
  const isGroup = Boolean(data.isGroup);
  const typingText = isGroup
    ? `${(data.typingUsers || []).slice(0, 2).join(', ') || 'Someone'} ${(data.typingUsers?.length ?? 0) > 1 ? 'are' : 'is'} typing…`
    : `${data.with?.name?.split(' ')[0] ?? 'Member'} is typing…`;

  return (
    <div className="thread">
      <header className="thread-head">
        <Link href="/messages" className="icon-btn thread-back" aria-label="Back to conversations"><ArrowLeft size={18} /></Link>
        {isGroup ? (
          <>
            <GroupAvatar members={data.members} size={38} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <button type="button" className="gc-thread-title" onClick={() => setInfoOpen(true)}>
                {data.name}
              </button>
              <span className="tiny muted" style={{ display: 'block' }}>
                {data.members?.length ?? 0} neighbours in your area
              </span>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setInfoOpen(true)}>
              <Users size={15} /> Members
            </button>
          </>
        ) : (
          <>
            <Avatar user={data.with} size={38} />
            <div>
              <Link href={`/u/${data.with.id}`} className="post-author">{data.with.name}</Link>
              <span className="tiny muted" style={{ display: 'block' }}>{data.with.areaName}</span>
            </div>
          </>
        )}
      </header>

      <div className="thread-body" aria-live="polite">
        {data.hasMore && <button className="link small thread-older" onClick={older} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load earlier messages'}</button>}
        {data.messages.length === 0 && (
          <p className="small muted thread-empty">
            {isGroup
              ? `Welcome to ${data.name}! Say hello to your neighbours.`
              : `Say hello to ${data.with.name.split(' ')[0]}. Messages are private between the two of you.`}
          </p>
        )}
        {data.messages.map((m, i) => {
          const prev = data.messages[i - 1];
          const gap = !prev || new Date(m.createdAt) - new Date(prev.createdAt) > 15 * 60e3;
          const showSender = isGroup && !m.mine && (gap || prev?.mine || String(prev?.sender?.id) !== String(m.sender?.id));
          return (
            <div key={m.id}>
              {gap && <p className="thread-time tiny muted">{new Date(m.createdAt).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</p>}
              {showSender && m.sender && (
                <div className="gc-msg-sender tiny muted">
                  <Avatar user={m.sender} size={20} />
                  <span>{m.sender.name}</span>
                </div>
              )}
              <div className={`bubble ${m.mine ? 'mine' : ''} ${m.image ? 'has-img' : ''}`}>
                {m.image && <MessageImage src={m.image} />}
                {m.body && <span className="bubble-text">{m.body}</span>}
              </div>
              {m.id === lastMine && (
                <p className="bubble-receipt tiny muted">
                  {m.id === seenId ? 'Seen' : 'Sent ✓'}
                </p>
              )}
            </div>
          );
        })}
        {data.typing && <p className="typing tiny muted"><span className="typing-dots" aria-hidden="true"><i /><i /><i /></span> {typingText}</p>}
        <div ref={endRef} />
      </div>

      {photo && (
        <div className="compose-photo">
          <span className="compose-photo-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.preview} alt="Photo to send" />
            {photo.uploading && <span className="compose-photo-busy"><Spinner size={18} /></span>}
          </span>
          <span className="tiny muted">{photo.uploading ? 'Uploading photo…' : 'Photo ready. Add a caption or press send.'}</span>
          <button type="button" className="icon-btn" onClick={clearPhoto} aria-label="Remove photo"><X size={16} /></button>
        </div>
      )}

      <div className="thread-compose">
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden onChange={attach} />
        <button type="button" className="icon-btn compose-attach" onClick={() => fileRef.current?.click()} disabled={Boolean(photo)} aria-label="Add a photo"><ImagePlus size={20} /></button>
        <label htmlFor="msg" className="sr-only">Message</label>
        <textarea id="msg" rows={1} maxLength={2000} value={text} placeholder="Write a message…" onChange={(e) => onType(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="btn btn-primary" onClick={send} disabled={(!text.trim() && !photo?.url) || photo?.uploading || sending} aria-label="Send"><Send size={17} /></button>
      </div>

      {infoOpen && isGroup && (
        <GroupInfoModal
          groupId={id}
          name={data.name}
          members={data.members || []}
          onClose={() => setInfoOpen(false)}
          onUpdated={(patch) => {
            setData((cur) => (cur ? { ...cur, ...patch } : cur));
            onSent?.();
          }}
          onLeft={() => {
            setInfoOpen(false);
            onLeftGroup?.();
          }}
        />
      )}
    </div>
  );
}

function Messages() {
  const params = useSearchParams();
  const router = useRouter();
  const active = params.get('c');
  const [list, setList] = useState(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('all'); // 'all' | 'direct' | 'groups'
  const [creatingGroup, setCreatingGroup] = useState(false);

  const loadList = useCallback(() => {
    api.get('/conversations').then(({ data }) => setList(data.conversations)).catch(() => setList([]));
  }, []);

  useEffect(() => {
    loadList();
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadList(); }, 15000);
    return () => clearInterval(t);
  }, [loadList]);

  const hasGroups = useMemo(() => (list || []).some((c) => c.isGroup), [list]);

  const filtered = useMemo(() => {
    if (!list) return null;
    const q = query.trim().toLowerCase();
    return list.filter((c) => {
      if (tab === 'direct' && c.isGroup) return false;
      if (tab === 'groups' && !c.isGroup) return false;
      if (!q) return true;
      const title = c.isGroup ? c.name : c.with?.name;
      const last = c.lastMessage?.text || '';
      return `${title || ''} ${last}`.toLowerCase().includes(q);
    });
  }, [list, query, tab]);

  return (
    <div className={`messages card ${active ? 'has-thread' : ''}`}>
      <aside className="convs" aria-label="Conversations">
        <div className="convs-head">
          <h1 className="convs-h">Messages</h1>
          <button
            type="button"
            className="btn btn-sm btn-primary convs-new-group"
            onClick={() => setCreatingGroup(true)}
            title="Create a group chat with neighbours in your area"
          >
            <UserPlus size={15} /> New group
          </button>
        </div>

        {list && list.length > 0 && (
          <div className="convs-tools">
            <div className="gc-search">
              <Search size={14} className="gc-search-ico" aria-hidden="true" />
              <input
                type="search"
                className="input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chats…"
                aria-label="Search conversations"
              />
            </div>
            {hasGroups && (
              <div className="seg seg-sm convs-tabs" role="tablist" aria-label="Filter chats">
                {[
                  ['all', 'All'],
                  ['direct', 'Direct'],
                  ['groups', 'Groups'],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    className={tab === k ? 'is-active' : ''}
                    onClick={() => setTab(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!filtered ? (
          <div className="page-loader" style={{ minHeight: 120 }}><Spinner /></div>
        ) : filtered.length === 0 ? (
          <div className="convs-empty">
            <p className="small muted">
              {list.length === 0
                ? 'No conversations yet. Start a group chat with neighbours or message someone from their profile.'
                : 'No chats match your filter.'}
            </p>
            {list.length === 0 && (
              <button type="button" className="btn btn-sm" onClick={() => setCreatingGroup(true)}>
                <Users size={15} /> Create group chat
              </button>
            )}
          </div>
        ) : (
          <ul>
            {filtered.map((c) => {
              const title = c.isGroup ? c.name : c.with?.name;
              const preview = c.lastMessage
                ? c.lastMessage.mine
                  ? `You: ${c.lastMessage.text}`
                  : c.isGroup && c.lastMessage.senderName
                    ? `${c.lastMessage.senderName}: ${c.lastMessage.text}`
                    : c.lastMessage.text
                : c.isGroup
                  ? `${c.memberCount} members · Say hello`
                  : '';
              return (
                <li key={c.id}>
                  <Link href={`/messages?c=${c.id}`} className={`conv ${active === String(c.id) ? 'is-active' : ''} ${c.unread ? 'is-unread' : ''}`}>
                    {c.isGroup ? <GroupAvatar members={c.members} size={44} /> : <Avatar user={c.with} size={44} />}
                    <span className="conv-main">
                      <span className="conv-top">
                        <strong className="conv-title">
                          {title}
                          {c.isGroup && <span className="conv-group-pill tiny">{c.memberCount}</span>}
                        </strong>
                        <span className="tiny muted">{(c.lastMessage?.at || c.updatedAt) && timeAgo(c.lastMessage?.at || c.updatedAt)}</span>
                      </span>
                      <span className="conv-last small">{preview}</span>
                    </span>
                    {c.unread > 0 && <span className="dot-count static">{c.unread}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <section className="thread-pane">
        {active ? (
          <Thread
            key={active}
            id={active}
            onSent={loadList}
            onLeftGroup={() => {
              loadList();
              router.push('/messages');
            }}
          />
        ) : (
          <div className="empty-state">
            <MessageCircle size={34} />
            <h2>Your messages</h2>
            <p className="muted">Pick a conversation, create a group chat with neighbours, or message someone from their profile.</p>
            <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 12 }} onClick={() => setCreatingGroup(true)}>
              <UserPlus size={16} /> New group chat
            </button>
          </div>
        )}
      </section>

      {creatingGroup && (
        <CreateGroupModal
          onClose={() => setCreatingGroup(false)}
          onCreated={(group) => {
            setCreatingGroup(false);
            loadList();
            router.push(`/messages?c=${group.id}`);
          }}
        />
      )}
    </div>
  );
}

export default function MessagesPage() {
  return <Suspense><Messages /></Suspense>;
}
