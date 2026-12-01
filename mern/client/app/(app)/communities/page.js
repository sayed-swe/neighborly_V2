'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Building2, ClipboardCheck, FileText, IdCard, Plus } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { useAuth } from '@/lib/AuthProvider';
import { STATUS, PENDING_MESSAGE, openDocument } from '@/lib/communities';
import { Alert, Button, Spinner, useToast } from '@/components/ui';
import Modal from '@/components/Modal';
import PageHeader from '@/components/PageHeader';
import ApplicationForm from '@/components/communities/ApplicationForm';
import StatusSteps from '@/components/communities/StatusSteps';

const when = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function ApplicationCard({ a, onChanged, onEdit }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [cls, label] = STATUS[a.status] ?? ['', a.statusLabel];
  async function withdraw() {
    if (!window.confirm(a.status === 'verified' ? `Leave ${a.community.name}? You’ll lose access to its private posts.` : 'Withdraw this application?')) return;
    setBusy(true);
    try { await api.delete(`/communities/applications/${a.id}`); toast(a.status === 'verified' ? 'You left the building' : 'Application withdrawn'); onChanged(); }
    catch (e) { toast(parseError(e).message, 'error'); setBusy(false); }
  }
  return (
    <article className="card card-pad bapp">
      <header className="bapp-head">
        <span className="bapp-ico"><Building2 size={20} /></span>
        <div className="bapp-title">
          <h2>{a.community.name}</h2>
          <p className="small muted">Unit {a.unit} · applied {when(a.createdAt)}</p>
        </div>
        <span className={`badge ${cls}`}>{label}</span>
      </header>
      <StatusSteps status={a.status} />

      {a.status === 'verified' && (
        <div className="bapp-id">
          <IdCard size={20} />
          <div><span className="tiny muted">Your resident ID</span><strong>{a.residentId}</strong></div>
          <Link href={`/communities/${a.community.id}`} className="btn btn-primary btn-sm">Open building <ArrowRight size={15} /></Link>
        </div>
      )}
      {a.status === 'pending' && <p className="small muted">{PENDING_MESSAGE}</p>}
      {a.status === 'info_requested' && (
        <Alert kind="info" title="The owner needs more information" actions={<Button className="btn btn-primary btn-sm" onClick={() => onEdit(a)}>Update application</Button>}>
          “{a.infoRequest?.message}”
        </Alert>
      )}
      {a.status === 'rejected' && (
        <Alert kind="error" title="Your registration was not approved" actions={<Link className="btn btn-sm" href={`/join?community=${a.community.id}`}>Correct and apply again</Link>}>
          {a.decisionReason ? `Reason: “${a.decisionReason}”` : 'The owner didn’t give a reason.'}
        </Alert>
      )}
      {a.status === 'revoked' && <Alert kind="warn" title="Your access has ended">{a.decisionReason ? `“${a.decisionReason}”` : null}</Alert>}
      {a.status === 'expired' && <Alert kind="warn" title="Your rental period has ended" actions={<Link className="btn btn-sm" href={`/join?community=${a.community.id}`}>Apply again</Link>}>Access stopped on {when(a.rentalEnd)}. If you still live there, apply again with your new dates.</Alert>}

      <footer className="bapp-foot">
        {a.hasDocument && <button className="link small" onClick={() => openDocument(a.id).catch((e) => toast(parseError(e).message, 'error'))}><FileText size={14} /> Your proof document</button>}
        {['pending', 'info_requested', 'verified'].includes(a.status) && (
          <button className="link small bapp-leave" onClick={withdraw} disabled={busy}>{a.status === 'verified' ? 'Leave building' : 'Withdraw application'}</button>
        )}
      </footer>
    </article>
  );
}

export default function Communities() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const toast = useToast();
  const { user } = useAuth();
  const staffRole = user?.role === 'owner' || user?.role === 'caretaker';
  const load = useCallback(() => api.get('/communities/mine').then(({ data: d }) => setData(d)).catch((e) => setError(parseError(e).message)), []);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="fpage">
      <PageHeader icon={Building2} title="Your buildings" subtitle="Private spaces for the buildings you’ve been verified in."
        action={staffRole ? null : <Link href="/join" className="btn btn-primary"><Plus size={17} /> Join a building</Link>} />
      {error && <Alert kind="error">{error}</Alert>}
      {!data ? <div className="page-loader" style={{ minHeight: 240 }}><Spinner size={24} /></div> : (
        <>
          {data.managing.filter((c) => c.approval !== 'approved').map((c) => (
            <Alert key={c.id} kind={c.approval === 'rejected' ? 'error' : 'info'} title={c.approval === 'rejected' ? `${c.name} was not approved` : `${c.name} is waiting for approval`}>
              {c.approval === 'rejected'
                ? (c.approvalNote ? `Reason: “${c.approvalNote}”` : 'Contact Neighborly support for details.')
                : 'A Neighborly admin checks every new building before it opens. You’ll get a notification when it’s approved, then residents can apply and you can add caretakers.'}
            </Alert>
          ))}
          {user?.role === 'caretaker' && data.managing.length === 0 && (
            <Alert kind="info" title="No buildings yet">Ask the building’s owner to add you as a caretaker using <strong>{user.email}</strong>. The building then appears here.</Alert>
          )}
          {data.managing.some((c) => c.approval === 'approved') && (
            <section className="card card-pad bmanage">
              <div><h2 className="card-title"><ClipboardCheck size={18} /> Buildings you manage</h2>
                <p className="small muted">Review residents’ applications for these buildings.</p></div>
              <ul>
                {data.managing.filter((c) => c.approval === 'approved').map((c) => (
                  <li key={c.id}>
                    <Link href={`/communities/${c.id}`} className="link">{c.name}</Link>
                    <span className="tiny muted">{c.myRole === 'caretaker' ? 'Caretaker' : 'Owner'}</span>
                    {c.pending > 0 && <span className="badge badge-sun">{c.pending} waiting</span>}
                  </li>
                ))}
              </ul>
              <Link href="/communities/manage" className="btn btn-primary btn-sm">Review applications</Link>
            </section>
          )}
          {data.applications.length === 0 ? (staffRole ? null : (
            <div className="card empty-state">
              <Building2 size={30} />
              <h2>You haven’t joined a building yet</h2>
              <p className="muted">Apply to your apartment building. Once the owner verifies you, you’ll see its announcements, posts, events and neighbours.</p>
              <Link href="/join" className="btn btn-primary">{data.residence ? 'Apply to your building' : 'Join your building'}</Link>
            </div>
          )) : (
            <div className="bapp-list">{data.applications.map((a) => <ApplicationCard key={a.id} a={a} onChanged={load} onEdit={setEditing} />)}</div>
          )}
        </>
      )}
      {editing && (
        <Modal title={`Update your application to ${editing.community.name}`} size="lg" onClose={() => setEditing(null)}>
          <ApplicationForm mode="update" applicationId={editing.id} initial={editing}
            onDone={() => { setEditing(null); toast('Application sent back for verification'); load(); }} />
        </Modal>
      )}
    </div>
  );
}
