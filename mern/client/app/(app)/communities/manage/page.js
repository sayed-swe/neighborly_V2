'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, ClipboardCheck, FileText, HelpCircle, UserX, X } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { STATUS, openDocument } from '@/lib/communities';
import { timeAgo } from '@/lib/format';
import { Alert, Avatar, Button, Spinner, useToast } from '@/components/ui';
import Modal from '@/components/Modal';
import PageHeader from '@/components/PageHeader';

const FILTERS = [['pending', 'Waiting'], ['info_requested', 'Info requested'], ['verified', 'Verified'], ['rejected', 'Not approved'], ['all', 'All']];
const d = (x) => (x ? new Date(x).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–');
const ACTIONS = {
  approve: { label: 'Approve', icon: Check, cls: 'btn btn-primary', ask: null },
  request_info: { label: 'Request more information', icon: HelpCircle, cls: 'btn', ask: 'What do you need from them?' },
  reject: { label: 'Reject', icon: X, cls: 'btn btn-danger', ask: 'Why isn’t this application approved? They’ll see your reason.' },
  revoke: { label: 'End access (moved out)', icon: UserX, cls: 'btn btn-danger', ask: 'Why is their access ending? They’ll see your reason.' },
};

function Detail({ id, onClose, onDecided }) {
  const toast = useToast();
  const [a, setA] = useState(null);
  const [action, setAction] = useState(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get(`/communities/manage/applications/${id}`).then(({ data }) => setA(data.application)).catch((e) => setError(parseError(e).message)); }, [id]);

  async function decide(act) {
    if (ACTIONS[act].ask && action !== act) { setAction(act); setMessage(''); return; }
    setBusy(true); setError('');
    try {
      const { data } = await api.post(`/communities/manage/applications/${id}/decision`, { action: act, message: message.trim() });
      setA(data.application); setAction(null);
      toast({ approve: `Approved · resident ID ${data.application.residentId}`, reject: 'Application rejected', request_info: 'Request sent to the applicant', revoke: 'Access ended' }[act]);
      onDecided();
    } catch (err) { const p = parseError(err); setError(p.fields?.message ?? p.message); }
    setBusy(false);
  }

  const available = a ? ({ pending: ['approve', 'request_info', 'reject'], info_requested: ['approve', 'reject'], verified: ['revoke'] }[a.status] ?? []) : [];
  const [cls, label] = a ? STATUS[a.status] ?? ['', a.statusLabel] : [];
  return (
    <Modal title="Registration details" size="lg" onClose={onClose}>
      {!a ? (error ? <Alert kind="error">{error}</Alert> : <Spinner />) : (
        <div className="breview">
          <header className="breview-head">
            <Avatar user={a.applicant} size={52} />
            <div><h3>{a.applicant?.name}</h3><p className="small muted">{a.applicant?.email} · member since {d(a.applicant?.joinedAt)}</p></div>
            <span className={`badge ${cls}`}>{label}</span>
          </header>
          <dl className="about breview-grid">
            <dt>Building</dt><dd>{a.community.name}</dd>
            <dt>Unit</dt><dd>{a.unit}</dd>
            <dt>Address</dt><dd>{a.address}</dd>
            <dt>Phone</dt><dd><a href={`tel:${a.phone}`} className="link">{a.phone}</a></dd>
            <dt>ID number</dt><dd>{a.nid} <span className="tiny muted">(only the last 4 digits are ever shown)</span></dd>
            <dt>Owner</dt><dd>{a.ownerName} · {a.ownerContact}</dd>
            <dt>Rental</dt><dd>From {d(a.rentalStart)}{a.rentalEnd ? ` to ${d(a.rentalEnd)}` : ', no end date'}</dd>
            {a.notes && <><dt>Notes</dt><dd>“{a.notes}”</dd></>}
            <dt>Proof</dt><dd>{a.hasDocument
              ? <button className="link" onClick={() => openDocument(a.id).catch((e) => toast(parseError(e).message, 'error'))}><FileText size={14} /> Open proof of residence</button>
              : <span className="muted">None uploaded{a.status !== 'pending' ? ' (or removed after the decision)' : ''}</span>}</dd>
            {a.residentId && <><dt>Resident ID</dt><dd><strong>{a.residentId}</strong></dd></>}
          </dl>
          {a.history?.length > 0 && (
            <details className="breview-history"><summary className="small">History</summary>
              <ol>{a.history.map((h, i) => <li key={i} className="small"><span className="muted">{d(h.at)}</span> · {STATUS[h.status]?.[1] ?? h.status}{h.note && ` · “${h.note}”`}</li>)}</ol>
            </details>
          )}
          {error && <Alert kind="error">{error}</Alert>}
          {action && (
            <div className="field">
              <label className="label" htmlFor="decision-msg">{ACTIONS[action].ask}</label>
              <textarea id="decision-msg" className="textarea" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} autoFocus
                placeholder={action === 'request_info' ? 'e.g. Please upload the page of the agreement with both signatures.' : 'e.g. Unit 4B is rented to another family.'} />
            </div>
          )}
          {available.length > 0 && (
            <div className="breview-actions">
              {(action ? [action] : available).map((k) => {
                const { label: l, icon: Icon, cls: c } = ACTIONS[k];
                return <Button key={k} className={c} loading={busy} disabled={Boolean(action) && message.trim().length < 5} onClick={() => decide(k)}><Icon size={16} /> {action ? `${l}: send` : l}</Button>;
              })}
              {action && <button className="btn btn-ghost" onClick={() => setAction(null)}>Cancel</button>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Manage() {
  const params = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState('pending');
  const [list, setList] = useState(null);
  const [managing, setManaging] = useState(null);
  const [error, setError] = useState('');
  const community = params.get('community') ?? '';
  const open = params.get('app');
  const setParam = (k, v) => { const sp = new URLSearchParams(params.toString()); if (v) sp.set(k, v); else sp.delete(k); router.replace(`/communities/manage${sp.toString() ? `?${sp}` : ''}`, { scroll: false }); };

  useEffect(() => { api.get('/communities/mine').then(({ data }) => setManaging(data.managing)).catch(() => setManaging([])); }, []);
  const load = useCallback(() => {
    setList(null);
    api.get('/communities/manage/applications', { params: { status, ...(community && { community }) } })
      .then(({ data }) => setList(data.applications)).catch((e) => { setError(parseError(e).message); setList([]); });
  }, [status, community]);
  useEffect(() => { load(); }, [load]);

  if (managing && managing.length === 0) {
    return <div className="fpage"><div className="card empty-state"><ClipboardCheck size={30} /><h2>You don’t manage any buildings</h2><p className="muted">An admin assigns building owners and managers.</p><Link href="/communities" className="btn">Back</Link></div></div>;
  }
  return (
    <div className="fpage">
      <PageHeader icon={ClipboardCheck} title="Resident applications" subtitle="Check each applicant really lives in the unit, then approve, ask for more, or reject." />
      <div className="toolbar">
        <div className="seg" role="tablist" aria-label="Status">
          {FILTERS.map(([v, l]) => <button key={v} role="tab" aria-selected={status === v} className={status === v ? 'is-active' : ''} onClick={() => setStatus(v)}>{l}</button>)}
        </div>
        {managing?.length > 1 && (
          <select className="select select-sm" value={community} onChange={(e) => setParam('community', e.target.value)} aria-label="Building">
            <option value="">All my buildings</option>
            {managing.map((c) => <option key={c.id} value={c.id}>{c.name}{c.pending ? ` (${c.pending})` : ''}</option>)}
          </select>
        )}
      </div>
      {error && <Alert kind="error">{error}</Alert>}
      {!list ? <div className="page-loader" style={{ minHeight: 200 }}><Spinner size={24} /></div> : list.length === 0 ? (
        <p className="card card-pad muted">{status === 'pending' ? 'No applications waiting. New ones appear here once the applicant has confirmed their email.' : 'Nothing here.'}</p>
      ) : (
        <ul className="card bqueue">
          {list.map((a) => {
            const [cls, label] = STATUS[a.status] ?? ['', a.statusLabel];
            return (
              <li key={a.id}>
                <button onClick={() => setParam('app', a.id)}>
                  <Avatar user={a.applicant} size={40} />
                  <span className="bqueue-main"><strong>{a.applicant?.name}</strong><span className="small muted">Unit {a.unit} · {a.community.name} · {timeAgo(a.updatedAt)}</span></span>
                  <span className={`badge ${cls}`}>{label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && <Detail id={open} onClose={() => setParam('app', '')} onDecided={load} />}
    </div>
  );
}

export default function ManagePage() {
  return <Suspense><Manage /></Suspense>;
}
