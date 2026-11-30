'use client';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ImagePlus, MessageCircle, Send, X } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { useActivity } from '@/lib/ActivityProvider';
import { timeAgo } from '@/lib/format';
import { Avatar, Spinner, useToast } from '@/components/ui';
import { prepareImage } from '@/lib/images';

const POLL_MS = 4000;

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

function Thread({ id, onSent }) {
  const toast = useToast();
  const { refresh } = useActivity();
  const [data, setData] = useState(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [photo, setPhoto] = useState(null); // { preview, url?, uploading } while attaching
  const fileRef = useRef(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const endRef = useRef(null);
  const lastCursor = useRef(null);
  const lastPing = useRef(0);

  // Tell the other person we're typing, at most every 3 s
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
    setData(null); lastCursor.current = null;
    api.get(`/conversations/${id}/messages`).then(({ data: d }) => {
      if (!alive) return;
      setData(d); lastCursor.current = d.messages.at(-1)?.cursor ?? null; markRead();
      setTimeout(() => endRef.current?.scrollIntoView(), 0);
    }).catch((e) => toast(parseError(e).message, 'error'));
    // Poll for new messages while the conversation is open
    const t = setInterval(async () => {
      if (document.visibilityState !== 'visible' || !lastCursor.current) return;
      try {
        const { data: d } = await api.get(`/conversations/${id}/messages`, { params: { after: lastCursor.current } });
        if (alive) setData((cur) => (cur && (cur.seenAt !== d.seenAt || cur.typing !== d.typing) ? { ...cur, seenAt: d.seenAt, typing: d.typing } : cur));
        if (alive && d.messages.length) {
          setData((cur) => ({ ...cur, messages: [...cur.messages, ...d.messages.filter((m) => !cur.messages.some((x) => x.id === m.id))] }));
          lastCursor.current = d.messages.at(-1).cursor;
          markRead(); onSent?.();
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
      lastCursor.current = d.message.cursor; setText(''); lastPing.current = 0; onSent?.();
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 0);
    } catch (e) { const err = parseError(e); toast(err.fields?.body ?? err.message, 'error'); }
    setSending(false);
  }

  if (!data) return <div className="page-loader"><Spinner size={24} /></div>;
  // "Seen" goes under my latest message the other member has read
  const seenId = data.seenAt && data.messages.findLast((m) => m.mine && new Date(m.createdAt) <= new Date(data.seenAt))?.id;
  const lastMine = data.messages.findLast((m) => m.mine)?.id;
  return (
    <div className="thread">
      <header className="thread-head">
        <Link href="/messages" className="icon-btn thread-back" aria-label="Back to conversations"><ArrowLeft size={18} /></Link>
        <Avatar user={data.with} size={38} />
        <div><Link href={`/u/${data.with.id}`} className="post-author">{data.with.name}</Link><span className="tiny muted" style={{ display: 'block' }}>{data.with.areaName}</span></div>
      </header>
      <div className="thread-body" aria-live="polite">
        {data.hasMore && <button className="link small thread-older" onClick={older} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load earlier messages'}</button>}
        {data.messages.length === 0 && <p className="small muted thread-empty">Say hello to {data.with.name.split(' ')[0]}. Messages are private between the two of you.</p>}
        {data.messages.map((m, i) => {
          const prev = data.messages[i - 1];
          const gap = !prev || new Date(m.createdAt) - new Date(prev.createdAt) > 15 * 60e3;
          return (
            <div key={m.id}>
              {gap && <p className="thread-time tiny muted">{new Date(m.createdAt).toLocaleString('en-GB', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</p>}
              <div className={`bubble ${m.mine ? 'mine' : ''} ${m.image ? 'has-img' : ''}`}>
                {m.image && <MessageImage src={m.image} />}
                {m.body && <span className="bubble-text">{m.body}</span>}
              </div>
              {m.id === seenId && <p className="bubble-receipt tiny muted">{m.id === lastMine ? 'Seen' : `Seen ${timeAgo(data.seenAt)}`}</p>}
            </div>
          );
        })}
        {data.typing && <p className="typing tiny muted"><span className="typing-dots" aria-hidden="true"><i /><i /><i /></span> {data.with.name.split(' ')[0]} is typing…</p>}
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
    </div>
  );
}

function Messages() {
  const params = useSearchParams();
  const active = params.get('c');
  const [list, setList] = useState(null);
  const loadList = useCallback(() => {
    api.get('/conversations').then(({ data }) => setList(data.conversations)).catch(() => setList([]));
  }, []);
  useEffect(() => {
    loadList();
    const t = setInterval(() => { if (document.visibilityState === 'visible') loadList(); }, 15000);
    return () => clearInterval(t);
  }, [loadList]);

  return (
    <div className={`messages card ${active ? 'has-thread' : ''}`}>
      <aside className="convs" aria-label="Conversations">
        <h1 className="convs-h">Messages</h1>
        {!list ? <div className="page-loader" style={{ minHeight: 120 }}><Spinner /></div> : list.length === 0 ? (
          <p className="small muted" style={{ padding: '0 16px' }}>No conversations yet. Use “Message” on a listing, a service or someone’s profile to start one.</p>
        ) : (
          <ul>
            {list.map((c) => (
              <li key={c.id}>
                <Link href={`/messages?c=${c.id}`} className={`conv ${active === String(c.id) ? 'is-active' : ''} ${c.unread ? 'is-unread' : ''}`}>
                  <Avatar user={c.with} size={44} />
                  <span className="conv-main">
                    <span className="conv-top"><strong>{c.with.name}</strong><span className="tiny muted">{c.lastMessage && timeAgo(c.lastMessage.at)}</span></span>
                    <span className="conv-last small">{c.lastMessage?.mine && 'You: '}{c.lastMessage?.text}</span>
                  </span>
                  {c.unread > 0 && <span className="dot-count static">{c.unread}</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>
      <section className="thread-pane">
        {active ? <Thread key={active} id={active} onSent={loadList} /> : (
          <div className="empty-state"><MessageCircle size={34} /><h2>Your messages</h2><p className="muted">Pick a conversation, or message a seller, a provider or a neighbour from their profile.</p></div>
        )}
      </section>
    </div>
  );
}

export default function MessagesPage() {
  return <Suspense><Messages /></Suspense>;
}
